import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsNumberString, IsOptional, IsString, IsUUID } from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { InventoryService, MovementType } from "./inventory.service";

class CreateUnitDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;
}

class CreateWarehouseDto {
  @IsUUID()
  branchId!: string;

  @IsString()
  code!: string;

  @IsString()
  name!: string;
}

class CreateMaterialDto {
  @IsUUID()
  unitId!: string;

  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsNumberString()
  reorderLevel!: string;
}

class PostMovementDto {
  @IsUUID()
  warehouseId!: string;

  @IsUUID()
  materialId!: string;

  @IsIn(["IN", "OUT", "ADJUSTMENT"])
  movementType!: MovementType;

  @IsNumberString()
  quantityDelta!: string;

  @IsString()
  referenceType!: string;

  @IsString()
  referenceId!: string;
}

@Controller("api/v1/inventory")
@UseGuards(AuthGuard, PermissionsGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get("balances")
  @RequirePermission("inventory", "read")
  @Header("Cache-Control", "private, no-store")
  balances(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("warehouseId") warehouseId?: string
  ) {
    return this.inventoryService.listBalances(
      req.user.organizationId,
      warehouseId
    );
  }

  @Get("movements")
  @RequirePermission("inventory", "read")
  @Header("Cache-Control", "private, no-store")
  movements(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.inventoryService.listMovements(req.user.organizationId);
  }

  @Get("units")
  @RequirePermission("inventory", "read")
  @Header("Cache-Control", "private, no-store")
  units(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.inventoryService.listMasterUnits(req.user.organizationId);
  }

  @Get("warehouses")
  @RequirePermission("inventory", "read")
  @Header("Cache-Control", "private, no-store")
  warehouses(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.inventoryService.listWarehouses(req.user.organizationId);
  }

  @Get("materials")
  @RequirePermission("inventory", "read")
  @Header("Cache-Control", "private, no-store")
  materials(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.inventoryService.listMaterials(req.user.organizationId);
  }

  @Post("units")
  @UseGuards(CsrfGuard)
  @RequirePermission("inventory", "manage")
  @Header("Cache-Control", "private, no-store")
  createUnit(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateUnitDto
  ) {
    return this.inventoryService.createUnit(
      req.user.organizationId,
      dto.code,
      dto.name
    );
  }

  @Post("warehouses")
  @UseGuards(CsrfGuard)
  @RequirePermission("inventory", "manage")
  @Header("Cache-Control", "private, no-store")
  createWarehouse(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateWarehouseDto
  ) {
    return this.inventoryService.createWarehouse(
      req.user.organizationId,
      dto.branchId,
      dto.code,
      dto.name
    );
  }

  @Post("materials")
  @UseGuards(CsrfGuard)
  @RequirePermission("inventory", "manage")
  @Header("Cache-Control", "private, no-store")
  createMaterial(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateMaterialDto
  ) {
    return this.inventoryService.createMaterial(
      req.user.organizationId,
      dto.unitId,
      dto.code,
      dto.name,
      dto.reorderLevel
    );
  }

  @Post("movements")
  @UseGuards(CsrfGuard)
  @RequirePermission("inventory", "manage")
  @Header("Cache-Control", "private, no-store")
  postMovement(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: PostMovementDto
  ) {
    return this.inventoryService.postStandaloneMovement({
      organizationId: req.user.organizationId,
      warehouseId: dto.warehouseId,
      materialId: dto.materialId,
      movementType: dto.movementType,
      quantityDelta: dto.quantityDelta,
      referenceType: dto.referenceType,
      referenceId: dto.referenceId,
      createdById: req.user.userId,
    });
  }
}
