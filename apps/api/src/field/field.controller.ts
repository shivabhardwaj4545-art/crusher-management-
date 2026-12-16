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
import { Type } from "class-transformer";
import {
  IsArray,
  IsDateString,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { FieldService } from "./field.service";

class FieldMaterialUsageDto {
  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsString()
  materialName?: string;

  @IsOptional()
  @IsString()
  unitLabel?: string;

  @IsNumberString()
  quantityUsed!: string;
}

class SubmitFieldUpdateDto {
  @IsDateString()
  reportDate!: string;

  @IsInt()
  @Min(0)
  labourCount!: number;

  @IsString()
  @MinLength(2)
  workSummary!: string;

  @IsOptional()
  @IsString()
  tomorrowPlan?: string;

  @IsOptional()
  @IsString()
  otherDetails?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FieldMaterialUsageDto)
  materialsUsed!: FieldMaterialUsageDto[];
}

@Controller("api/v1/field")
@UseGuards(AuthGuard, PermissionsGuard)
export class FieldController {
  constructor(private readonly fieldService: FieldService) {}

  @Get("projects")
  @RequirePermission("site_updates", "read")
  @Header("Cache-Control", "private, no-store")
  myProjects(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.fieldService.listAssignedProjects(
      req.user.organizationId,
      req.user.userId
    );
  }

  @Get("materials")
  @RequirePermission("site_updates", "read")
  @Header("Cache-Control", "private, no-store")
  materials(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.fieldService.listRawMaterials(req.user.organizationId);
  }

  @Get("projects/:projectId/updates")
  @RequirePermission("site_updates", "read")
  @Header("Cache-Control", "private, no-store")
  listUpdates(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("projectId") projectId: string
  ) {
    return this.fieldService.listProjectUpdates(
      req.user.organizationId,
      req.user.userId,
      projectId
    );
  }

  @Post("projects/:projectId/updates")
  @UseGuards(CsrfGuard)
  @RequirePermission("site_updates", "create")
  @Header("Cache-Control", "private, no-store")
  submitUpdate(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("projectId") projectId: string,
    @Body() dto: SubmitFieldUpdateDto
  ) {
    return this.fieldService.submitProjectUpdate(
      req.user.organizationId,
      req.user.userId,
      projectId,
      dto
    );
  }
}
