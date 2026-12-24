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
import { Request, Response } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { CrusherHubService, ReportSuite } from "./crusher-hub.service";

class TransferItemInputDto {
  @IsUUID()
  materialId!: string;

  @IsNumberString()
  quantity!: string;

  @IsOptional()
  @IsNumberString()
  unitRate?: string;
}

class CreateCivilTransferDto {
  @IsUUID()
  fromWarehouseId!: string;

  @IsUUID()
  toWarehouseId!: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsString()
  vehicleNumber?: string;

  @IsOptional()
  @IsString()
  driverName?: string;

  @IsOptional()
  @IsBoolean()
  isInterEntitySale?: boolean;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TransferItemInputDto)
  items!: TransferItemInputDto[];
}

class ReceiveTransferItemDto {
  @IsUUID()
  itemId!: string;

  @IsNumberString()
  receivedQty!: string;

  @IsOptional()
  @IsNumberString()
  transitLossQty?: string;

  @IsOptional()
  @IsNumberString()
  rejectedQty?: string;
}

class ReceiveCivilTransferDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceiveTransferItemDto)
  items!: ReceiveTransferItemDto[];
}

class CreateGpsProviderDto {
  @IsString()
  name!: string;

  @IsIn(["WEBHOOK_JSON", "REST_POLL", "TRACCAR", "GENERIC_NMEA"])
  protocolType!: string;

  @IsOptional()
  @IsString()
  endpointUrl?: string;

  @IsOptional()
  @IsBoolean()
  isDemoMode?: boolean;
}

class RegisterGpsDeviceDto {
  @IsOptional()
  @IsUUID()
  providerId?: string;

  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @IsString()
  deviceImei!: string;

  @IsOptional()
  @IsString()
  simNumber?: string;
}

class CreateGeofenceDto {
  @IsString()
  name!: string;

  @IsIn(["CRUSHER_PLANT", "OWN_SOURCE", "CUSTOMER_SITE"])
  zoneType!: string;

  @IsNumberString()
  latitude!: string;

  @IsNumberString()
  longitude!: string;

  @IsOptional()
  @IsInt()
  radiusMeters?: number;
}

class IngestGpsPingDto {
  @IsUUID()
  deviceId!: string;

  @IsNumberString()
  latitude!: string;

  @IsNumberString()
  longitude!: string;

  @IsNumberString()
  speedKmh!: string;

  @IsOptional()
  @IsBoolean()
  ignitionOn?: boolean;

  @IsOptional()
  @IsString()
  locationName?: string;

  @IsOptional()
  @IsBoolean()
  isDemoData?: boolean;
}

@Controller("api/v1/crusher/hub")
@UseGuards(AuthGuard, PermissionsGuard)
export class CrusherHubController {
  constructor(private readonly svc: CrusherHubService) {}

  @Get("dashboard")
  @RequirePermission("crusher", "read")
  @Header("Cache-Control", "private, no-store")
  getDashboard(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("crusherPlantId") crusherPlantId?: string,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string
  ) {
    return this.svc.getExecutiveDashboard(req.user.organizationId, {
      crusherPlantId,
      dateFrom,
      dateTo,
      actorUserId: req.user.userId,
    });
  }

  @Get("transfers")
  @RequirePermission("transfers", "read")
  @Header("Cache-Control", "private, no-store")
  listTransfers(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.listCivilTransfers(req.user.organizationId);
  }

  @Post("transfers")
  @UseGuards(CsrfGuard)
  @RequirePermission("transfers", "create")
  @Header("Cache-Control", "private, no-store")
  dispatchCivilTransfer(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateCivilTransferDto
  ) {
    return this.svc.createAndDispatchCivilTransfer(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("transfers/:id/receive")
  @UseGuards(CsrfGuard)
  @RequirePermission("transfers", "create")
  @Header("Cache-Control", "private, no-store")
  receiveCivilTransfer(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: ReceiveCivilTransferDto
  ) {
    return this.svc.receiveCivilTransferWithVariance(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Get("gps")
  @RequirePermission("fleet", "read")
  @Header("Cache-Control", "private, no-store")
  getGps(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.getGpsOverview(req.user.organizationId);
  }

  @Post("gps/providers")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  createGpsProvider(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateGpsProviderDto
  ) {
    return this.svc.createGpsProvider(req.user.organizationId, dto);
  }

  @Post("gps/devices")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "create")
  @Header("Cache-Control", "private, no-store")
  registerGpsDevice(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RegisterGpsDeviceDto
  ) {
    return this.svc.registerGpsDevice(req.user.organizationId, dto);
  }

  @Post("gps/geofences")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "create")
  @Header("Cache-Control", "private, no-store")
  createGeofence(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateGeofenceDto
  ) {
    return this.svc.createGeofence(req.user.organizationId, dto);
  }

  @Post("gps/ping")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "create")
  @Header("Cache-Control", "private, no-store")
  ingestGpsPing(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: IngestGpsPingDto
  ) {
    return this.svc.ingestGpsPing(req.user.organizationId, dto);
  }

  @Get("reports/:suite")
  @RequirePermission("reports", "read")
  @Header("Cache-Control", "private, no-store")
  getReport(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("suite") suite: ReportSuite,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string
  ) {
    return this.svc.getReportSuite(
      req.user.organizationId,
      suite,
      dateFrom,
      dateTo
    );
  }

  @Get("reports/:suite/export")
  @RequirePermission("reports", "read")
  @Header("Cache-Control", "private, no-store")
  async exportReport(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("suite") suite: ReportSuite,
    @Query("dateFrom") dateFrom: string | undefined,
    @Query("dateTo") dateTo: string | undefined,
    @Res() res: Response
  ) {
    const out = await this.svc.exportReportCsv(
      req.user.organizationId,
      suite,
      dateFrom,
      dateTo
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${out.filename}"`);
    res.send(out.csv);
  }

  @Get("monthly-record")
  @RequirePermission("reports", "read")
  @Header("Cache-Control", "private, no-store")
  getMonthlyRecord(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("month") month?: string
  ) {
    return this.svc.getMonthlyRecord(req.user.organizationId, month);
  }

  @Get("audit-logs")
  @RequirePermission("audit", "read")
  @Header("Cache-Control", "private, no-store")
  listAuditLogs(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.listAuditLogs(req.user.organizationId);
  }
}
