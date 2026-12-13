import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { DocumentsService, MAX_UPLOAD_BYTES } from "./documents.service";

describe("Phase 2 Document Upload Validation", () => {
  const service = new DocumentsService({} as never);

  it("accepts valid PDF magic bytes and extension", () => {
    expect(
      service.validateUploadRequest(
        "invoice.pdf",
        "application/pdf",
        1024,
        "255044462d312e34" // %PDF-1.4
      )
    ).toBe(".pdf");
  });

  it("rejects mismatched magic bytes (spoofed MIME)", () => {
    expect(() =>
      service.validateUploadRequest(
        "fake.png",
        "image/png",
        1024,
        "3c7363726970743e" // <script>
      )
    ).toThrow(BadRequestException);
  });

  it("rejects oversized files", () => {
    expect(() =>
      service.validateUploadRequest(
        "huge.jpg",
        "image/jpeg",
        MAX_UPLOAD_BYTES + 1,
        "ffd8ffe000104a46"
      )
    ).toThrow(BadRequestException);
  });
});
