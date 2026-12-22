import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { ProductionService } from "./production.service";

class ProductionInputLineDto {
  @IsUUID()
  warehouseId!: string;

  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsString()
  materialName?: string;

  @IsString()
  unitCode!: string;

  @IsNumberString()
  quantityConsumed!: string;

  @IsOptional()
  @IsNumberString()
  unitCost?: string;
}

class ProductionOutputLineDto {
  @IsUUID()
  warehouseId!: string;

  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsString()
  materialName?: string;

  @IsString()
  unitCode!: string;

  @IsNumberString()
  quantityProduced!: string;

  @IsOptional()
  @IsBoolean()
  isByProduct?: boolean;

  @IsOptional()
  @IsNumberString()
  allocationSharePct?: string;
}

class CreateProductionBatchDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsOptional()
  @IsUUID()
  machineryId?: string;

  @IsOptional()
  @IsIn(["DAILY", "SHIFT", "BATCH"])
  cadence?: string;

  @IsString()
  productionDate!: string;

  @IsOptional()
  @IsIn(["DAY", "NIGHT", "GENERAL"])
  shift?: string;

  @IsOptional()
  @IsString()
  supervisorName?: string;

  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;

  @IsOptional()
  @IsNumberString()
  crusherRunningHours?: string;

  @IsOptional()
  @IsNumberString()
  electricityKwh?: string;

  @IsOptional()
  @IsNumberString()
  dgRunningHours?: string;

  @IsOptional()
  @IsNumberString()
  dieselConsumedLitres?: string;

  @IsOptional()
  @IsInt()
  labourCount?: number;

  @IsOptional()
  @IsNumberString()
  labourCost?: string;

  @IsOptional()
  @IsNumberString()
  utilityFuelCost?: string;

  @IsOptional()
  @IsNumberString()
  machineryMaintCost?: string;

  @IsOptional()
  @IsIn(["PROPORTIONAL_OUTPUT_QTY", "MARKET_VALUE", "MANUAL_WEIGHTS"])
  costAllocationMethod?: string;

  @IsOptional()
  @IsInt()
  downtimeMinutes?: number;

  @IsOptional()
  @IsString()
  breakdownReason?: string;

  @IsOptional()
  @IsString()
  qualityRemarks?: string;

  @IsOptional()
  @IsBoolean()
  submitImmediately?: boolean;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ProductionInputLineDto)
  inputs!: ProductionInputLineDto[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ProductionOutputLineDto)
  outputs!: ProductionOutputLineDto[];
}

class TransitionBatchDto {
  @IsIn(["REVIEWED", "APPROVED"])
  status!: "REVIEWED" | "APPROVED";
}

class ReverseBatchDto {
  @IsString()
  reason!: string;
}

class CreateReservationDto {
  @IsUUID()
  warehouseId!: string;

  @IsUUID()
  materialId!: string;

  @IsOptional()
  @IsIn(["CUSTOMER_ORDER", "INTER_DEPT_TRANSFER", "MANUAL"])
  referenceType?: string;

  @IsString()
  referenceId!: string;

  @IsNumberString()
  reservedQty!: string;

  @IsOptional()
  @IsString()
  expiresAt?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

class ReleaseReservationDto {
  @IsIn(["RELEASED", "FULFILLED", "CANCELLED"])
  status!: "RELEASED" | "FULFILLED" | "CANCELLED";
}

class CreateStockAdjustmentDto {
  @IsUUID()
  warehouseId!: string;

  @IsUUID()
  materialId!: string;

  @IsIn(["RECONCILIATION", "WASTAGE", "DAMAGE", "OPENING_CORRECTION"])
  adjustmentType!: string;

  @IsNumberString()
  physicalQty!: string;

  @IsString()
  reason!: string;
}

class DecideAdjustmentDto {
  @IsIn(["APPROVED", "REJECTED"])
  decision!: "APPROVED" | "REJECTED";

  @IsOptional()
  @IsString()
  rejectionReason?: string;
}

@Controller("api/v1/crusher/production")
@UseGuards(AuthGuard, PermissionsGuard)
export class ProductionController {
  constructor(private readonly svc: ProductionService) {}

  @Get("inventory")
  @RequirePermission("inventory", "read")
  @Header("Cache-Control", "private, no-store")
  getInventory(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("classification") classification?: "RAW_MATERIAL" | "FINISHED_GOOD",
    @Query("warehouseId") warehouseId?: string
  ) {
    return this.svc.getInventoryOverview(
      req.user.organizationId,
      classification,
      warehouseId
    );
  }

  @Get("reservations")
  @RequirePermission("inventory", "read")
  @Header("Cache-Control", "private, no-store")
  listReservations(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.listReservations(req.user.organizationId);
  }

  @Post("reservations")
  @UseGuards(CsrfGuard)
  @RequirePermission("inventory", "create")
  @Header("Cache-Control", "private, no-store")
  createReservation(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateReservationDto
  ) {
    return this.svc.createReservation(req.user.organizationId, req.user.userId, dto);
  }

  @Post("reservations/:id/release")
  @UseGuards(CsrfGuard)
  @RequirePermission("inventory", "create")
  @Header("Cache-Control", "private, no-store")
  releaseReservation(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: ReleaseReservationDto
  ) {
    return this.svc.releaseReservation(req.user.organizationId, id, dto.status);
  }

  @Get("adjustments")
  @RequirePermission("inventory", "read")
  @Header("Cache-Control", "private, no-store")
  listAdjustments(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.listStockAdjustments(req.user.organizationId);
  }

  @Post("adjustments")
  @UseGuards(CsrfGuard)
  @RequirePermission("inventory", "create")
  @Header("Cache-Control", "private, no-store")
  createAdjustment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateStockAdjustmentDto
  ) {
    return this.svc.createStockAdjustment(req.user.organizationId, req.user.userId, dto);
  }

  @Post("adjustments/:id/decide")
  @UseGuards(CsrfGuard)
  @RequirePermission("inventory", "manage")
  @Header("Cache-Control", "private, no-store")
  decideAdjustment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: DecideAdjustmentDto
  ) {
    return this.svc.decideStockAdjustment(
      req.user.organizationId,
      req.user.userId,
      id,
      dto.decision,
      dto.rejectionReason
    );
  }

  @Get("batches")
  @RequirePermission("production", "read")
  @Header("Cache-Control", "private, no-store")
  listBatches(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.listProductionOverview(req.user.organizationId);
  }

  @Post("batches")
  @UseGuards(CsrfGuard)
  @RequirePermission("production", "create")
  @Header("Cache-Control", "private, no-store")
  createBatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateProductionBatchDto
  ) {
    return this.svc.createProductionBatch(req.user.organizationId, req.user.userId, dto);
  }

  @Post("batches/:id/submit")
  @UseGuards(CsrfGuard)
  @RequirePermission("production", "create")
  @Header("Cache-Control", "private, no-store")
  submitBatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.svc.transitionBatchStatus(
      req.user.organizationId,
      req.user.userId,
      id,
      "SUBMITTED"
    );
  }

  @Post("batches/:id/transition")
  @UseGuards(CsrfGuard)
  @RequirePermission("production", "manage")
  @Header("Cache-Control", "private, no-store")
  transitionBatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: TransitionBatchDto
  ) {
    return this.svc.transitionBatchStatus(
      req.user.organizationId,
      req.user.userId,
      id,
      dto.status
    );
  }

  @Post("batches/:id/post")
  @UseGuards(CsrfGuard)
  @RequirePermission("production", "manage")
  @Header("Cache-Control", "private, no-store")
  postBatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.svc.postBatchToInventory(req.user.organizationId, req.user.userId, id);
  }

  @Post("batches/:id/reverse")
  @UseGuards(CsrfGuard)
  @RequirePermission("production", "manage")
  @Header("Cache-Control", "private, no-store")
  reverseBatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: ReverseBatchDto
  ) {
    return this.svc.reverseBatch(
      req.user.organizationId,
      req.user.userId,
      id,
      dto.reason
    );
  }
}
