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
import {
  IsDateString,
  IsNumberString,
  IsOptional,
  IsString,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { FleetService } from "./fleet.service";

class CreateVehicleDto {
  @IsString()
  registrationNo!: string;

  @IsString()
  model!: string;

  @IsOptional()
  @IsDateString()
  documentExpiryDate?: string;
}

class CreateMachineryDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsDateString()
  nextMaintenanceAt?: string;
}

class LogMaintenanceDto {
  @IsString()
  notes!: string;

  @IsNumberString()
  cost!: string;

  @IsOptional()
  @IsDateString()
  nextMaintenanceAt?: string;
}

@Controller("api/v1/fleet")
@UseGuards(AuthGuard, PermissionsGuard)
export class FleetController {
  constructor(private readonly fleetService: FleetService) {}

  @Get("vehicles")
  @RequirePermission("fleet", "read")
  @Header("Cache-Control", "private, no-store")
  vehicles(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.fleetService.listVehicles(req.user.organizationId);
  }

  @Post("vehicles")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  createVehicle(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateVehicleDto
  ) {
    return this.fleetService.createVehicle(
      req.user.organizationId,
      dto.registrationNo,
      dto.model,
      dto.documentExpiryDate
    );
  }

  @Get("machinery")
  @RequirePermission("fleet", "read")
  @Header("Cache-Control", "private, no-store")
  machinery(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.fleetService.listMachinery(req.user.organizationId);
  }

  @Post("machinery")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  createMachinery(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateMachineryDto
  ) {
    return this.fleetService.createMachinery(
      req.user.organizationId,
      dto.code,
      dto.name,
      dto.nextMaintenanceAt
    );
  }

  @Post("machinery/:id/maintenance")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  logMaintenance(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") machineryId: string,
    @Body() dto: LogMaintenanceDto
  ) {
    return this.fleetService.logMaintenance(
      req.user.organizationId,
      machineryId,
      dto.notes,
      dto.cost,
      dto.nextMaintenanceAt
    );
  }

  @Post("alerts/check")
  @UseGuards(CsrfGuard)
  @RequirePermission("fleet", "manage")
  @Header("Cache-Control", "private, no-store")
  checkAlerts(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.fleetService.checkAndEmitAlerts(req.user.organizationId);
  }
}
