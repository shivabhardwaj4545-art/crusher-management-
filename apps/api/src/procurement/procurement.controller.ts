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
import { ProcurementService } from "./procurement.service";

class CreateVendorDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;
}

class CreatePoDto {
  @IsUUID()
  vendorId!: string;

  @IsUUID()
  materialId!: string;

  @IsString()
  poNumber!: string;

  @IsNumberString()
  orderedQty!: string;

  @IsNumberString()
  unitPrice!: string;
}

class ReceiveGrnDto {
  @IsUUID()
  warehouseId!: string;

  @IsNumberString()
  receivedQty!: string;
}

@Controller("api/v1/procurement")
@UseGuards(AuthGuard, PermissionsGuard)
export class ProcurementController {
  constructor(private readonly procurementService: ProcurementService) {}

  @Get("purchase-orders")
  @RequirePermission("procurement", "read")
  @Header("Cache-Control", "private, no-store")
  listPos(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.procurementService.listPurchaseOrders(req.user.organizationId);
  }

  @Get("vendors")
  @RequirePermission("procurement", "read")
  @Header("Cache-Control", "private, no-store")
  listVendors(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.procurementService.listVendors(req.user.organizationId);
  }

  @Post("vendors")
  @UseGuards(CsrfGuard)
  @RequirePermission("procurement", "manage")
  @Header("Cache-Control", "private, no-store")
  createVendor(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateVendorDto
  ) {
    return this.procurementService.createVendor(
      req.user.organizationId,
      dto.code,
      dto.name
    );
  }

  @Post("purchase-orders")
  @UseGuards(CsrfGuard)
  @RequirePermission("procurement", "create")
  @Header("Cache-Control", "private, no-store")
  createPo(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreatePoDto
  ) {
    return this.procurementService.createPurchaseOrder(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("purchase-orders/:id/receive")
  @UseGuards(CsrfGuard)
  @RequirePermission("procurement", "manage")
  @Header("Cache-Control", "private, no-store")
  receiveGrn(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") poId: string,
    @Body() dto: ReceiveGrnDto
  ) {
    return this.procurementService.receiveGoods(
      req.user.organizationId,
      poId,
      req.user.userId,
      dto
    );
  }
}
