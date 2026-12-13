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
import { IsNumberString, IsString, IsUUID } from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { CrusherService } from "./crusher.service";

class WeighInDto {
  @IsUUID()
  warehouseId!: string;

  @IsUUID()
  materialId!: string;

  @IsString()
  ticketNumber!: string;

  @IsString()
  vehicleNumber!: string;

  @IsNumberString()
  tareWeight!: string;
}

class WeighOutDispatchDto {
  @IsNumberString()
  grossWeight!: string;

  @IsString()
  customerName!: string;

  @IsNumberString()
  unitRate!: string;
}

@Controller("api/v1/crusher")
@UseGuards(AuthGuard, PermissionsGuard)
export class CrusherController {
  constructor(private readonly crusherService: CrusherService) {}

  @Get("tickets")
  @RequirePermission("crusher", "read")
  @Header("Cache-Control", "private, no-store")
  listTickets(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.crusherService.listTickets(req.user.organizationId);
  }

  @Post("tickets")
  @UseGuards(CsrfGuard)
  @RequirePermission("crusher", "create")
  @Header("Cache-Control", "private, no-store")
  weighIn(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: WeighInDto
  ) {
    return this.crusherService.createWeighIn(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("tickets/:id/dispatch")
  @UseGuards(CsrfGuard)
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  weighOutAndDispatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") ticketId: string,
    @Body() dto: WeighOutDispatchDto
  ) {
    return this.crusherService.completeWeighOutAndDispatch(
      req.user.organizationId,
      ticketId,
      req.user.userId,
      dto
    );
  }
}
