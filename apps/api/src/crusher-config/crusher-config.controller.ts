import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
} from "class-validator";
import { Request, Response } from "express";
import fs from "node:fs";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequireOwner, RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { CrusherConfigService } from "./crusher-config.service";

class CreatePlantDto {
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsBoolean()
  hasWeighbridge?: boolean;

  @IsOptional()
  @IsIn(["NONE", "MANUAL", "DIGITAL"])
  weighbridgeMode?: string;

  @IsOptional()
  @IsIn(["AT_DISPATCH", "AFTER_DELIVERY", "CONSOLIDATED"])
  invoiceTiming?: string;

  @IsOptional()
  @IsIn(["DAILY", "SHIFT", "BATCH"])
  productionCadence?: string;
}

class UpdatePlantDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  location?: string | null;

  @IsOptional()
  @IsString()
  address?: string | null;

  @IsOptional()
  @IsBoolean()
  hasWeighbridge?: boolean;

  @IsOptional()
  @IsIn(["NONE", "MANUAL", "DIGITAL"])
  weighbridgeMode?: string;

  @IsOptional()
  @IsIn(["AT_DISPATCH", "AFTER_DELIVERY", "CONSOLIDATED"])
  invoiceTiming?: string;

  @IsOptional()
  @IsIn(["DAILY", "SHIFT", "BATCH"])
  productionCadence?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class CreateCategoryDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;
}

class CreateCrusherMaterialDto {
  @IsUUID()
  unitId!: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsUUID()
  taxConfigId?: string;

  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  localName?: string;

  @IsIn(["RAW_MATERIAL", "FINISHED_GOOD", "CONSUMABLE", "ACCESSORY"])
  classification!: string;

  @IsOptional()
  @IsBoolean()
  canPurchase?: boolean;

  @IsOptional()
  @IsBoolean()
  canSell?: boolean;

  @IsOptional()
  @IsBoolean()
  canConsumeInProd?: boolean;

  @IsOptional()
  @IsBoolean()
  canProduceInProd?: boolean;

  @IsOptional()
  @IsNumberString()
  defaultPurchaseRate?: string;

  @IsOptional()
  @IsNumberString()
  defaultSellingRate?: string;

  @IsOptional()
  @IsNumberString()
  tripPurchaseRate?: string;

  @IsOptional()
  @IsNumberString()
  tripSellingRate?: string;

  @IsOptional()
  @IsNumberString()
  reorderLevel?: string;

  @IsOptional()
  @IsString()
  hsnCode?: string;

  @IsOptional()
  @IsString()
  description?: string;
}

class ResolveCrusherMaterialDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  unitCode?: string;

  @IsOptional()
  @IsIn(["RAW_MATERIAL", "FINISHED_GOOD", "CONSUMABLE", "ACCESSORY"])
  classification?: "RAW_MATERIAL" | "FINISHED_GOOD";

  @IsOptional()
  @IsNumberString()
  defaultPurchaseRate?: string;

  @IsOptional()
  @IsNumberString()
  defaultSellingRate?: string;

  @IsOptional()
  @IsNumberString()
  tripPurchaseRate?: string;

  @IsOptional()
  @IsNumberString()
  tripSellingRate?: string;
}

class UpdateCrusherMaterialDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  localName?: string | null;

  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @IsOptional()
  @IsUUID()
  taxConfigId?: string | null;

  @IsOptional()
  @IsIn(["RAW_MATERIAL", "FINISHED_GOOD", "CONSUMABLE", "ACCESSORY"])
  classification?: string;

  @IsOptional()
  @IsBoolean()
  canPurchase?: boolean;

  @IsOptional()
  @IsBoolean()
  canSell?: boolean;

  @IsOptional()
  @IsBoolean()
  canConsumeInProd?: boolean;

  @IsOptional()
  @IsBoolean()
  canProduceInProd?: boolean;

  @IsOptional()
  @IsNumberString()
  defaultPurchaseRate?: string;

  @IsOptional()
  @IsNumberString()
  defaultSellingRate?: string;

  @IsOptional()
  @IsNumberString()
  tripPurchaseRate?: string;

  @IsOptional()
  @IsNumberString()
  tripSellingRate?: string;

  @IsOptional()
  @IsNumberString()
  reorderLevel?: string;

  @IsOptional()
  @IsString()
  hsnCode?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class SaveConversionDto {
  @IsUUID()
  fromUnitId!: string;

  @IsUUID()
  toUnitId!: string;

  @IsNumberString()
  conversionFactor!: string;

  @IsOptional()
  @IsString()
  densityNote?: string;
}

class CreateSourceDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsIn(["OWNED", "LEASED", "GOVT_PERMIT"])
  ownershipType!: string;

  @IsOptional()
  @IsString()
  landownerName?: string;

  @IsOptional()
  @IsString()
  landownerContact?: string;

  @IsOptional()
  @IsString()
  miningPermitNo?: string;

  @IsOptional()
  @IsString()
  leaseAgreementRef?: string;

  @IsOptional()
  @IsNumberString()
  approvedLimitQty?: string;

  @IsOptional()
  @IsDateString()
  permitValidFrom?: string;

  @IsOptional()
  @IsDateString()
  permitValidUntil?: string;

  @IsOptional()
  @IsNumberString()
  royaltyRatePerUnit?: string;

  @IsOptional()
  @IsString()
  royaltyUnitCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  materialIds?: string[];
}

class UpdateSourceDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  location?: string | null;

  @IsOptional()
  @IsString()
  address?: string | null;

  @IsOptional()
  @IsIn(["OWNED", "LEASED", "GOVT_PERMIT"])
  ownershipType?: string;

  @IsOptional()
  @IsString()
  landownerName?: string | null;

  @IsOptional()
  @IsString()
  landownerContact?: string | null;

  @IsOptional()
  @IsString()
  miningPermitNo?: string | null;

  @IsOptional()
  @IsString()
  leaseAgreementRef?: string | null;

  @IsOptional()
  @IsNumberString()
  approvedLimitQty?: string | null;

  @IsOptional()
  @IsDateString()
  permitValidFrom?: string | null;

  @IsOptional()
  @IsDateString()
  permitValidUntil?: string | null;

  @IsOptional()
  @IsNumberString()
  royaltyRatePerUnit?: string;

  @IsOptional()
  @IsString()
  royaltyUnitCode?: string | null;

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  materialIds?: string[];
}

@Controller("api/v1/crusher-master")
@UseGuards(AuthGuard, PermissionsGuard)
export class CrusherConfigController {
  constructor(private readonly crusherConfig: CrusherConfigService) {}

  @Get("overview")
  @RequirePermission("crusher", "read")
  @Header("Cache-Control", "private, no-store")
  overview(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.crusherConfig.getMasterOverview(req.user.organizationId);
  }

  @Get("plants")
  @RequirePermission("crusher", "read")
  @Header("Cache-Control", "private, no-store")
  listPlants(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.crusherConfig.listPlants(req.user.organizationId);
  }

  @Post("plants")
  @UseGuards(CsrfGuard)
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  createPlant(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreatePlantDto
  ) {
    return this.crusherConfig.createPlant(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Patch("plants/:id")
  @UseGuards(CsrfGuard)
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  updatePlant(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdatePlantDto
  ) {
    return this.crusherConfig.updatePlant(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Get("categories")
  @RequirePermission("materials", "read")
  @Header("Cache-Control", "private, no-store")
  listCategories(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.crusherConfig.listCategories(req.user.organizationId);
  }

  @Post("categories")
  @UseGuards(CsrfGuard)
  @RequirePermission("materials", "manage")
  @Header("Cache-Control", "private, no-store")
  createCategory(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateCategoryDto
  ) {
    return this.crusherConfig.createCategory(req.user.organizationId, dto);
  }

  @Get("materials")
  @RequirePermission("materials", "read")
  @Header("Cache-Control", "private, no-store")
  listMaterials(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("classification") classification?: string
  ) {
    return this.crusherConfig.listMaterials(
      req.user.organizationId,
      classification
    );
  }

  @Post("materials")
  @UseGuards(CsrfGuard)
  @RequirePermission("materials", "manage")
  @Header("Cache-Control", "private, no-store")
  createMaterial(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateCrusherMaterialDto
  ) {
    return this.crusherConfig.createMaterial(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("materials/resolve")
  @UseGuards(CsrfGuard)
  @RequirePermission("sources", "manage")
  @Header("Cache-Control", "private, no-store")
  resolveMaterial(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: ResolveCrusherMaterialDto
  ) {
    return this.crusherConfig.resolveOrCreateMaterial(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Patch("materials/:id")
  @UseGuards(CsrfGuard)
  @RequirePermission("materials", "manage")
  @Header("Cache-Control", "private, no-store")
  updateMaterial(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateCrusherMaterialDto
  ) {
    return this.crusherConfig.updateMaterial(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Delete("materials/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteMaterial(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.crusherConfig.deleteMaterial(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }

  @Post("materials/:id/conversions")
  @UseGuards(CsrfGuard)
  @RequirePermission("materials", "manage")
  @Header("Cache-Control", "private, no-store")
  saveConversion(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") materialId: string,
    @Body() dto: SaveConversionDto
  ) {
    return this.crusherConfig.addUnitConversion(
      req.user.organizationId,
      req.user.userId,
      materialId,
      dto
    );
  }

  @Get("sources")
  @RequirePermission("sources", "read")
  @Header("Cache-Control", "private, no-store")
  listSources(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.crusherConfig.listSources(req.user.organizationId);
  }

  @Post("sources")
  @UseGuards(CsrfGuard)
  @RequirePermission("sources", "manage")
  @Header("Cache-Control", "private, no-store")
  createSource(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateSourceDto
  ) {
    return this.crusherConfig.createSource(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Patch("sources/:id")
  @UseGuards(CsrfGuard)
  @RequirePermission("sources", "manage")
  @Header("Cache-Control", "private, no-store")
  updateSource(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateSourceDto
  ) {
    return this.crusherConfig.updateSource(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Delete("sources/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteSource(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.crusherConfig.deleteSource(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }

  @Get("roles")
  @RequirePermission("crusher", "read")
  @Header("Cache-Control", "private, no-store")
  listRoles(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.crusherConfig.listRoles(req.user.organizationId);
  }

  @Get("backups")
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  listBackups() {
    return this.crusherConfig.listDatabaseBackups();
  }

  @Post("backups/run")
  @UseGuards(CsrfGuard)
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  runBackupNow(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.crusherConfig.runManualSqlBackup(
      req.user.organizationId,
      req.user.userId
    );
  }

  @Get("backups/export-json")
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  async exportJsonBackup(
    @Req() req: Request & { user: AuthenticatedUser },
    @Res() res: Response
  ) {
    const payload = await this.crusherConfig.exportTenantJsonBackup(
      req.user.organizationId,
      req.user.userId
    );
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="jadumoni_erp_snapshot_${stamp}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  }

  @Get("backups/:fileName/download")
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  downloadBackupFile(
    @Param("fileName") fileName: string,
    @Res() res: Response
  ) {
    const resolved = this.crusherConfig.resolveSafeBackupFilePath(fileName);
    res.setHeader("Content-Type", "application/gzip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${resolved.fileName}"`
    );
    res.setHeader("Content-Length", String(resolved.sizeBytes));
    fs.createReadStream(resolved.fullPath).pipe(res);
  }
}
