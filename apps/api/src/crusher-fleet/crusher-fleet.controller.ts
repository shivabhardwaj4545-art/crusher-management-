import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from "class-validator";
import { Request, Response } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { CrusherFleetService } from "./crusher-fleet.service";

class CreateCrusherVehicleDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsString()
  registrationNo!: string;

  @IsOptional()
  @IsString()
  vehicleCategory?: string;

  @IsOptional()
  @IsString()
  make?: string;

  @IsString()
  model!: string;

  @IsOptional()
  @IsInt()
  manufacturingYear?: number;

  @IsOptional()
  @IsIn(["COMPANY", "RENTED", "SUPPLIER", "CUSTOMER", "THIRD_PARTY"])
  ownershipType?: string;

  @IsOptional()
  @IsString()
  ownerName?: string;

  @IsOptional()
  @IsString()
  ownerContact?: string;

  @IsOptional()
  @IsUUID()
  assignedDriverId?: string;

  @IsOptional()
  @IsNumberString()
  loadCapacity?: string;

  @IsOptional()
  @IsString()
  capacityUnitCode?: string;

  @IsOptional()
  @IsString()
  fuelType?: string;

  @IsOptional()
  @IsNumberString()
  currentOdometer?: string;

  @IsOptional()
  @IsString()
  gpsDeviceRef?: string;
}

class CreateDriverDto {
  @IsString()
  code!: string;

  @IsString()
  fullName!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  licenseNumber?: string;

  @IsOptional()
  @IsDateString()
  licenseExpiry?: string;

  @IsOptional()
  @IsIn(["MONTHLY", "DAILY", "PER_TRIP"])
  salaryType?: string;
}

class CreateTripDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @IsOptional()
  @IsString()
  vehicleNumber?: string;

  @IsOptional()
  @IsUUID()
  driverId?: string;

  @IsOptional()
  @IsString()
  driverName?: string;

  @IsIn([
    "SELF_PICKUP",
    "OWN_SOURCE",
    "CUSTOMER_DELIVERY",
    "INTERNAL_TRANSFER",
    "OTHER",
  ])
  tripPurpose!: string;

  @IsOptional()
  @IsString()
  sourceLocation?: string;

  @IsOptional()
  @IsString()
  destinationLocation?: string;

  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsNumberString()
  quantityCarried?: string;

  @IsOptional()
  @IsString()
  unitCode?: string;

  @IsOptional()
  @IsNumberString()
  startOdometer?: string;

  @IsOptional()
  @IsNumberString()
  endOdometer?: string;

  @IsOptional()
  @IsNumberString()
  fuelIssuedLitres?: string;

  @IsOptional()
  @IsNumberString()
  loadingCharges?: string;

  @IsOptional()
  @IsNumberString()
  unloadingCharges?: string;

  @IsOptional()
  @IsNumberString()
  tollCharges?: string;

  @IsOptional()
  @IsNumberString()
  driverExpenses?: string;

  @IsOptional()
  @IsNumberString()
  vehicleRentalCost?: string;

  @IsOptional()
  @IsNumberString()
  otherExpenses?: string;

  @IsOptional()
  @IsIn([
    "PLANNED",
    "ASSIGNED",
    "STARTED",
    "LOADED",
    "IN_TRANSIT",
    "ARRIVED",
    "UNLOADED",
    "COMPLETED",
  ])
  status?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

class TransitionTripDto {
  @IsIn([
    "ASSIGNED",
    "STARTED",
    "LOADED",
    "IN_TRANSIT",
    "ARRIVED",
    "UNLOADED",
    "COMPLETED",
    "CANCELLED",
    "INTERRUPTED",
  ])
  status!: string;

  @IsOptional()
  @IsNumberString()
  endOdometer?: string;

  @IsOptional()
  @IsNumberString()
  actualFuelConsumedLitres?: string;

  @IsOptional()
  @IsString()
  cancelReason?: string;
}

class AddVehicleDocDto {
  @IsUUID()
  vehicleId!: string;

  @IsIn(["RC", "INSURANCE", "FITNESS", "PUC", "ROAD_TAX", "PERMIT", "OTHER"])
  docType!: string;

  @IsString()
  documentNumber!: string;

  @IsOptional()
  @IsString()
  issuingAuthority?: string;

  @IsOptional()
  @IsDateString()
  issueDate?: string;

  @IsOptional()
  @IsDateString()
  expiryDate?: string;

  @IsOptional()
  @IsNumberString()
  renewalCost?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsString()
  fileName?: string;

  @IsOptional()
  @IsString()
  fileMimeType?: string;

  @IsOptional()
  @IsString()
  fileDataBase64?: string;
}

class RenewVehicleDocDto {
  @IsString()
  documentNumber!: string;

  @IsDateString()
  renewalDate!: string;

  @IsOptional()
  @IsDateString()
  expiryDate?: string;

  @IsNumberString()
  renewalCost!: string;

  @IsOptional()
  @IsString()
  fileName?: string;

  @IsOptional()
  @IsString()
  fileMimeType?: string;

  @IsOptional()
  @IsString()
  fileDataBase64?: string;
}

class UploadVehicleDocFileDto {
  @IsString()
  fileName!: string;

  @IsString()
  fileMimeType!: string;

  @IsString()
  fileDataBase64!: string;
}

class CreateCrusherMachineryDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsIn([
    "EXCAVATOR",
    "DG_SET",
    "LOADER",
    "CRUSHER",
    "SCREEN",
    "CONVEYOR",
    "OTHER",
  ])
  category!: string;

  @IsOptional()
  @IsString()
  manufacturer?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsString()
  serialNumber?: string;

  @IsOptional()
  @IsString()
  assignedLocation?: string;

  @IsOptional()
  @IsString()
  assignedOperator?: string;

  @IsOptional()
  @IsNumberString()
  currentHourMeter?: string;

  @IsOptional()
  @IsDateString()
  nextMaintenanceAt?: string;
}

class LogMachineryRunningDto {
  @IsUUID()
  machineryId!: string;

  @IsDateString()
  logDate!: string;

  @IsOptional()
  @IsString()
  shift?: string;

  @IsOptional()
  @IsString()
  operatorName?: string;

  @IsOptional()
  @IsNumberString()
  startHourMeter?: string;

  @IsOptional()
  @IsNumberString()
  endHourMeter?: string;

  @IsOptional()
  @IsNumberString()
  totalRunningHours?: string;

  @IsOptional()
  @IsNumberString()
  idleHours?: string;

  @IsOptional()
  @IsNumberString()
  dieselIssuedLitres?: string;

  @IsOptional()
  @IsNumberString()
  actualDieselConsumed?: string;

  @IsOptional()
  @IsNumberString()
  electricityGeneratedKwh?: string;

  @IsOptional()
  @IsString()
  reasonForOperation?: string;

  @IsOptional()
  @IsString()
  sourceLocation?: string;

  @IsOptional()
  @IsString()
  materialHandled?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  vehiclesLoadedCount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  downtimeMinutes?: number;

  @IsOptional()
  @IsString()
  breakdownReason?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

class RecordMaintenanceDto {
  @IsIn(["VEHICLE", "MACHINERY"])
  assetType!: "VEHICLE" | "MACHINERY";

  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @IsOptional()
  @IsUUID()
  machineryId?: string;

  @IsIn([
    "SCHEDULED",
    "PREVENTIVE",
    "BREAKDOWN",
    "EMERGENCY",
    "OIL_CHANGE",
    "TYRE",
    "INSURANCE_REPAIR",
  ])
  maintenanceType!: string;

  @IsString()
  reportedIssue!: string;

  @IsDateString()
  serviceDate!: string;

  @IsOptional()
  @IsNumberString()
  odometerOrHourMeter?: string;

  @IsOptional()
  @IsString()
  workshopOrTechnician?: string;

  @IsOptional()
  @IsNumberString()
  sparePartsCost?: string;

  @IsOptional()
  @IsNumberString()
  labourCharges?: string;

  @IsOptional()
  @IsNumberString()
  otherCharges?: string;

  @IsOptional()
  @IsNumberString()
  downtimeHours?: string;

  @IsOptional()
  @IsDateString()
  nextServiceDate?: string;

  @IsOptional()
  @IsNumberString()
  nextServiceMeter?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

@Controller("api/v1/crusher-fleet")
@UseGuards(AuthGuard, PermissionsGuard)
export class CrusherFleetController {
  constructor(private readonly fleetService: CrusherFleetService) {}

  @Get("overview")
  @RequirePermission("fleet", "read")
  @Header("Cache-Control", "private, no-store")
  overview(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.fleetService.getOverview(req.user.organizationId);
  }

  @Get("vehicles/:id/profile")
  @RequirePermission("fleet", "read")
  @Header("Cache-Control", "private, no-store")
  vehicleProfile(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.fleetService.getVehicleProfile(req.user.organizationId, id);
  }

  @Post("vehicles")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  createVehicle(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateCrusherVehicleDto
  ) {
    return this.fleetService.createVehicle(req.user.organizationId, dto);
  }

  @Post("drivers")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  createDriver(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateDriverDto
  ) {
    return this.fleetService.createDriver(req.user.organizationId, dto);
  }

  @Post("trips")
  @UseGuards(CsrfGuard)
  @RequirePermission("trips", "create")
  @Header("Cache-Control", "private, no-store")
  createTrip(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateTripDto
  ) {
    return this.fleetService.createTrip(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("trips/:id/transition")
  @UseGuards(CsrfGuard)
  @RequirePermission("trips", "create")
  @Header("Cache-Control", "private, no-store")
  transitionTrip(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: TransitionTripDto
  ) {
    return this.fleetService.transitionTrip(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Post("documents")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  addDocument(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: AddVehicleDocDto
  ) {
    return this.fleetService.addVehicleDocument(req.user.organizationId, dto);
  }

  @Post("documents/:id/renew")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  renewDocument(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: RenewVehicleDocDto
  ) {
    return this.fleetService.renewVehicleDocument(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Post("documents/:id/file")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  uploadDocumentFile(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UploadVehicleDocFileDto
  ) {
    return this.fleetService.uploadVehicleDocumentFile(
      req.user.organizationId,
      id,
      dto
    );
  }

  @Get("documents/:id/file")
  @RequirePermission("fleet", "read")
  @Header("Cache-Control", "private, no-store")
  async downloadDocumentFile(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Query("download") download: string | undefined,
    @Res({ passthrough: true }) res: Response
  ) {
    const file = await this.fleetService.getVehicleDocumentFile(
      req.user.organizationId,
      id
    );
    const safeName = file.fileName.replace(/["\\\r\n/]/g, "_");
    res.setHeader("Content-Type", file.fileMimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `${download === "1" ? "attachment" : "inline"}; filename="${safeName}"`
    );
    return new StreamableFile(file.fileData);
  }

  @Post("machinery")
  @UseGuards(CsrfGuard)
  @RequirePermission("machinery", "manage")
  @Header("Cache-Control", "private, no-store")
  createMachinery(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateCrusherMachineryDto
  ) {
    return this.fleetService.createMachinery(req.user.organizationId, dto);
  }

  @Post("machinery/logs")
  @UseGuards(CsrfGuard)
  @RequirePermission("machinery", "create")
  @Header("Cache-Control", "private, no-store")
  logMachineryRunning(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: LogMachineryRunningDto
  ) {
    return this.fleetService.logMachineryRunning(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("maintenance")
  @UseGuards(CsrfGuard)
  @RequirePermission("maintenance", "create")
  @Header("Cache-Control", "private, no-store")
  recordMaintenance(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RecordMaintenanceDto
  ) {
    return this.fleetService.recordMaintenance(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }
}
