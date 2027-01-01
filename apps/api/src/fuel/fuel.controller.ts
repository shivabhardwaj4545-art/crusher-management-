import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  IsDateString,
  IsIn,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequireOwner, RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { FuelService } from "./fuel.service";

class CreateFuelTankDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsOptional()
  @IsString()
  code?: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  fuelType?: string;

  @IsOptional()
  @IsNumberString()
  capacityLitres?: string;

  @IsOptional()
  @IsNumberString()
  openingBalance?: string;

  @IsOptional()
  @IsNumberString()
  ratePerLitre?: string;

  @IsOptional()
  @IsDateString()
  filledAt?: string;

  @IsOptional()
  @IsString()
  supplierName?: string;

  @IsOptional()
  @IsNumberString()
  minStockThreshold?: string;
}

class RecordFuelPurchaseDto {
  @IsIn(["BULK_TANK", "DIRECT_PUMP", "DIRECT_VEHICLE", "DIRECT_MACHINERY"])
  purchaseMode!:
    | "BULK_TANK"
    | "DIRECT_PUMP"
    | "DIRECT_VEHICLE"
    | "DIRECT_MACHINERY";

  @IsOptional()
  @IsUUID()
  tankId?: string;

  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @IsOptional()
  @IsUUID()
  machineryId?: string;

  @IsOptional()
  @IsString()
  supplierName?: string;

  @IsOptional()
  @IsString()
  fuelType?: string;

  @IsOptional()
  @IsDateString()
  purchaseDate?: string;

  @IsOptional()
  @IsDateString()
  purchasedAt?: string;

  @IsNumberString()
  quantityLitres!: string;

  @IsNumberString()
  ratePerLitre!: string;

  @IsOptional()
  @IsString()
  invoiceNumber?: string;

  @IsOptional()
  @IsString()
  paymentStatus?: string;

  @IsOptional()
  @IsDateString()
  issuedAt?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

class IssueFuelDto {
  @IsUUID()
  tankId!: string;

  @IsIn(["VEHICLE", "MACHINERY"])
  targetType!: "VEHICLE" | "MACHINERY";

  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @IsOptional()
  @IsUUID()
  machineryId?: string;

  @IsOptional()
  @IsString()
  targetName?: string;

  @IsOptional()
  @IsUUID()
  tripId?: string;

  @IsOptional()
  @IsString()
  operatorOrDriver?: string;

  @IsNumberString()
  quantityLitres!: string;

  @IsOptional()
  @IsNumberString()
  actualConsumed?: string;

  @IsOptional()
  @IsNumberString()
  odometerReading?: string;

  @IsOptional()
  @IsNumberString()
  hourMeterReading?: string;

  @IsOptional()
  @IsNumberString()
  ratePerLitreEstimate?: string;

  @IsOptional()
  @IsNumberString()
  abnormalThresholdLitres?: string;

  @IsOptional()
  @IsDateString()
  issuedAt?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

class ReturnFuelDto {
  @IsUUID()
  tankId!: string;

  @IsNumberString()
  quantityLitres!: string;

  @IsString()
  reason!: string;
}

class ReconcileFuelDto {
  @IsUUID()
  tankId!: string;

  @IsDateString()
  reconcileDate!: string;

  @IsNumberString()
  physicalLitres!: string;

  @IsString()
  reason!: string;
}

class UpdateFuelTankDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  fuelType?: string;

  @IsOptional()
  @IsNumberString()
  capacityLitres?: string;

  @IsOptional()
  @IsNumberString()
  currentBalance?: string;

  @IsOptional()
  @IsNumberString()
  minStockThreshold?: string;
}

class UpdateFuelIssueDto {
  @IsOptional()
  @IsNumberString()
  quantityLitres?: string;

  @IsOptional()
  @IsString()
  operatorOrDriver?: string;

  @IsOptional()
  @IsNumberString()
  odometerReading?: string;

  @IsOptional()
  @IsNumberString()
  hourMeterReading?: string;

  @IsOptional()
  @IsDateString()
  issuedAt?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

class UpdateFuelPurchaseDto {
  @IsOptional()
  @IsString()
  supplierName?: string;

  @IsOptional()
  @IsNumberString()
  quantityLitres?: string;

  @IsOptional()
  @IsNumberString()
  ratePerLitre?: string;

  @IsOptional()
  @IsDateString()
  purchaseDate?: string;

  @IsOptional()
  @IsString()
  invoiceNumber?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

@Controller("api/v1/fuel")
@UseGuards(AuthGuard, PermissionsGuard)
export class FuelController {
  constructor(private readonly fuelService: FuelService) {}

  @Get("dashboard")
  @RequirePermission("fuel", "read")
  @Header("Cache-Control", "private, no-store")
  dashboard(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.fuelService.getFuelDashboard(req.user.organizationId);
  }

  @Post("tanks")
  @UseGuards(CsrfGuard)
  @RequirePermission("fuel", "create")
  @Header("Cache-Control", "private, no-store")
  createTank(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateFuelTankDto
  ) {
    return this.fuelService.createTank(
      req.user.organizationId,
      dto,
      req.user.userId
    );
  }

  @Post("purchases")
  @UseGuards(CsrfGuard)
  @RequirePermission("fuel", "create")
  @Header("Cache-Control", "private, no-store")
  recordPurchase(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RecordFuelPurchaseDto
  ) {
    return this.fuelService.recordFuelPurchase(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("issues")
  @UseGuards(CsrfGuard)
  @RequirePermission("fuel", "create")
  @Header("Cache-Control", "private, no-store")
  issueFuel(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: IssueFuelDto
  ) {
    return this.fuelService.issueFuel(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("returns")
  @UseGuards(CsrfGuard)
  @RequirePermission("fuel", "create")
  @Header("Cache-Control", "private, no-store")
  returnFuel(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: ReturnFuelDto
  ) {
    return this.fuelService.returnFuel(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("reconcile")
  @UseGuards(CsrfGuard)
  @RequirePermission("fuel", "create")
  @Header("Cache-Control", "private, no-store")
  reconcile(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: ReconcileFuelDto
  ) {
    return this.fuelService.reconcileTank(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Patch("tanks/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  updateTank(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateFuelTankDto
  ) {
    return this.fuelService.updateTank(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Delete("tanks/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteTank(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.fuelService.deleteTank(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }

  @Patch("issues/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  updateIssue(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateFuelIssueDto
  ) {
    return this.fuelService.updateFuelIssue(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Delete("issues/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteIssue(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.fuelService.deleteFuelIssue(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }

  @Patch("purchases/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  updatePurchase(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateFuelPurchaseDto
  ) {
    return this.fuelService.updateFuelPurchase(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Delete("purchases/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deletePurchase(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.fuelService.deleteFuelPurchase(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }
}
