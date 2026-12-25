import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";
import { extname } from "path";
import { PrismaService } from "../prisma/prisma.service";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_UPLOAD_TYPES: Record<
  string,
  { extensions: string[]; magicPrefixes: number[][] }
> = {
  "image/jpeg": {
    extensions: [".jpg", ".jpeg"],
    magicPrefixes: [[0xff, 0xd8, 0xff]],
  },
  "image/png": {
    extensions: [".png"],
    magicPrefixes: [[0x89, 0x50, 0x4e, 0x47]],
  },
  "image/webp": {
    extensions: [".webp"],
    magicPrefixes: [[0x52, 0x49, 0x46, 0x46]], // RIFF
  },
  "application/pdf": {
    extensions: [".pdf"],
    magicPrefixes: [[0x25, 0x50, 0x44, 0x46]], // %PDF
  },
};

export function validateMagicBytes(mimeType: string, headerHex: string): boolean {
  const rule = ALLOWED_UPLOAD_TYPES[mimeType];
  if (!rule) return false;
  const clean = headerHex.replace(/\s+/g, "").toLowerCase();
  if (clean.length < 8) return false;

  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    bytes.push(parseInt(clean.slice(i, i + 2), 16));
  }

  return rule.magicPrefixes.some((prefix) =>
    prefix.every((b, idx) => bytes[idx] === b)
  );
}

@Injectable()
export class DocumentsService {
  private s3: S3Client | null = null;

  constructor(private readonly prisma: PrismaService) {
    if (
      process.env.R2_ENDPOINT &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY
    ) {
      this.s3 = new S3Client({
        region: "auto",
        endpoint: process.env.R2_ENDPOINT,
        credentials: {
          accessKeyId: process.env.R2_ACCESS_KEY_ID,
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
        },
      });
    }
  }

  validateUploadRequest(
    fileName: string,
    mimeType: string,
    sizeBytes: number,
    headerHex: string
  ) {
    if (sizeBytes <= 0 || sizeBytes > MAX_UPLOAD_BYTES) {
      throw new BadRequestException(
        `File size must be between 1 byte and ${MAX_UPLOAD_BYTES} bytes`
      );
    }

    const rule = ALLOWED_UPLOAD_TYPES[mimeType];
    if (!rule) {
      throw new BadRequestException("Unsupported MIME type");
    }

    const ext = extname(fileName).toLowerCase();
    if (!rule.extensions.includes(ext)) {
      throw new BadRequestException("File extension does not match MIME type");
    }

    if (!validateMagicBytes(mimeType, headerHex)) {
      throw new BadRequestException(
        "File magic bytes do not match declared MIME type"
      );
    }

    return ext;
  }

  async createSignedUpload(
    organizationId: string,
    userId: string,
    fileName: string,
    mimeType: string,
    sizeBytes: number,
    headerHex: string
  ) {
    const ext = this.validateUploadRequest(
      fileName,
      mimeType,
      sizeBytes,
      headerHex
    );

    if (!this.s3 || !process.env.R2_BUCKET) {
      throw new ServiceUnavailableException(
        "Object storage (R2/S3) is not configured"
      );
    }

    const objectKey = `org/${organizationId}/docs/${randomUUID()}${ext}`;

    const doc = await this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.document.create({
        data: {
          organizationId,
          uploadedById: userId,
          objectKey,
          originalName: fileName.slice(0, 255),
          mimeType,
          sizeBytes,
          scanStatus: "PENDING",
        },
      })
    );

    const uploadUrl = await getSignedUrl(
      this.s3,
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET,
        Key: objectKey,
        ContentType: mimeType,
        ContentLength: sizeBytes,
      }),
      { expiresIn: 120 }
    );

    return { documentId: doc.id, objectKey, uploadUrl, expiresInSeconds: 120 };
  }

  async createSignedDownload(organizationId: string, documentId: string) {
    const doc = await this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.document.findFirst({
        where: { id: documentId, organizationId },
      })
    );

    if (!doc) {
      throw new NotFoundException("Document not found");
    }

    if (!this.s3 || !process.env.R2_BUCKET) {
      throw new ServiceUnavailableException(
        "Object storage (R2/S3) is not configured"
      );
    }

    const downloadUrl = await getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: process.env.R2_BUCKET,
        Key: doc.objectKey,
      }),
      { expiresIn: 120 }
    );

    return { documentId: doc.id, downloadUrl, expiresInSeconds: 120 };
  }
}

export function parseUploadedBinaryFile(
  input: {
    fileName?: string;
    fileMimeType?: string;
    fileDataBase64?: string;
  },
  maxBytes = MAX_UPLOAD_BYTES
): {
  fileName: string;
  fileMimeType: string;
  fileSizeBytes: number;
  fileData: Uint8Array<ArrayBuffer>;
} {
  if (!input.fileDataBase64 || !input.fileName || !input.fileMimeType) {
    throw new BadRequestException(
      "File upload requires fileName, fileMimeType, and fileDataBase64"
    );
  }
  const rule = ALLOWED_UPLOAD_TYPES[input.fileMimeType];
  if (!rule) {
    throw new BadRequestException(
      "Only PDF, JPG, PNG, or WEBP files are supported"
    );
  }
  const ext = extname(input.fileName).toLowerCase();
  if (!rule.extensions.includes(ext)) {
    throw new BadRequestException(
      "File extension does not match declared file type"
    );
  }
  const cleanBase64 = input.fileDataBase64.replace(/^data:[^;]+;base64,/, "");
  const decoded = Buffer.from(cleanBase64, "base64");
  if (decoded.length === 0 || decoded.length > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(0);
    throw new BadRequestException(
      `Uploaded file must be between 1 byte and ${mb} MB`
    );
  }
  const headerHex = decoded.subarray(0, 8).toString("hex");
  if (!validateMagicBytes(input.fileMimeType, headerHex)) {
    throw new BadRequestException(
      "File content does not match declared file type"
    );
  }
  return {
    fileName: input.fileName.trim().slice(0, 255),
    fileMimeType: input.fileMimeType,
    fileSizeBytes: decoded.length,
    fileData: new Uint8Array(decoded),
  };
}
