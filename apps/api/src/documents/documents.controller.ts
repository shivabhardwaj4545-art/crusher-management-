import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsInt, IsString, Max, Min } from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { DocumentsService, MAX_UPLOAD_BYTES } from "./documents.service";

export class RequestUploadDto {
  @IsString()
  fileName!: string;

  @IsString()
  mimeType!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_UPLOAD_BYTES)
  sizeBytes!: number;

  @IsString()
  headerHex!: string;
}

@Controller("api/v1/documents")
@UseGuards(AuthGuard, PermissionsGuard)
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Post("upload-url")
  @UseGuards(CsrfGuard)
  @RequirePermission("documents", "create")
  @Header("Cache-Control", "private, no-store")
  requestUpload(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RequestUploadDto
  ) {
    return this.documentsService.createSignedUpload(
      req.user.organizationId,
      req.user.userId,
      dto.fileName,
      dto.mimeType,
      dto.sizeBytes,
      dto.headerHex
    );
  }

  @Get(":id/signed-url")
  @RequirePermission("documents", "read")
  @Header("Cache-Control", "private, no-store")
  getSignedDownload(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.documentsService.createSignedDownload(
      req.user.organizationId,
      id
    );
  }
}
