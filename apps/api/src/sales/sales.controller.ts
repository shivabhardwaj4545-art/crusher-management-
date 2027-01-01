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
import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequireOwner, RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { SalesService } from "./sales.service";

class PriceListItemDto {
  @IsUUID()
  materialId!: string;

  @IsString()
  unitCode!: string;

  @IsNumberString()
  standardRate!: string;

  @IsOptional()
  @IsNumberString()
  minimumRate?: string;

  @IsOptional()
  @IsNumberString()
  taxPercent?: string;
}

class CreatePriceListDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  customerCategory?: string;

  @IsString()
  effectiveDate!: string;

  @IsOptional()
  @IsString()
  expiryDate?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PriceListItemDto)
  items!: PriceListItemDto[];
}

class CreateRateRuleDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsString()
  ruleName!: string;

  @IsIn(["ALL_RATES", "BELOW_STANDARD", "ABOVE_DISCOUNT_PCT", "AUTO_STANDARD"])
  approvalMode!: "ALL_RATES" | "BELOW_STANDARD" | "ABOVE_DISCOUNT_PCT" | "AUTO_STANDARD";

  @IsOptional()
  @IsNumberString()
  maxAutoDiscountPct?: string;

  @IsOptional()
  @IsString()
  approverRoleCode?: string;
}

class OrderItemDto {
  @IsUUID()
  materialId!: string;

  @IsString()
  unitCode!: string;

  @IsNumberString()
  orderedQty!: string;

  @IsNumberString()
  requestedRate!: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

class CreateCustomerOrderDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  customerPhone?: string;

  @IsString()
  orderDate!: string;

  @IsOptional()
  @IsString()
  expectedDeliveryDate?: string;

  @IsOptional()
  @IsString()
  deliveryLocation?: string;

  @IsOptional()
  @IsBoolean()
  transportRequired?: boolean;

  @IsOptional()
  @IsIn(["CASH", "UPI", "CREDIT", "ADVANCE"])
  paymentTerms?: string;

  @IsOptional()
  @IsString()
  salesOperatorName?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];
}

class DecideRateApprovalDto {
  @IsIn(["APPROVED", "MODIFIED_APPROVED", "REJECTED", "CLARIFICATION_REQUESTED"])
  decision!: "APPROVED" | "MODIFIED_APPROVED" | "REJECTED" | "CLARIFICATION_REQUESTED";

  @IsOptional()
  @IsNumberString()
  approvedRate?: string;

  @IsOptional()
  @IsString()
  comment?: string;
}

class DispatchItemDto {
  @IsOptional()
  @IsUUID()
  orderItemId?: string;

  @IsUUID()
  warehouseId!: string;

  @IsUUID()
  materialId!: string;

  @IsString()
  unitCode!: string;

  @IsNumberString()
  loadedQty!: string;

  @IsNumberString()
  dispatchedQty!: string;

  @IsOptional()
  @IsNumberString()
  unitRate?: string;

  @IsOptional()
  @IsNumberString()
  lineAmount?: string;

  @IsOptional()
  @IsNumberString()
  discountAmount?: string;

  @IsOptional()
  @IsNumberString()
  taxPercent?: string;
}

class CreateDispatchDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsOptional()
  @IsUUID()
  orderId?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  customerPhone?: string;

  @IsString()
  dispatchDate!: string;

  @IsOptional()
  @IsString()
  dispatchTime?: string;

  @IsOptional()
  @IsString()
  serialNo?: string;

  @IsOptional()
  @IsString()
  supplyChallanNo?: string;

  @IsOptional()
  @IsString()
  fromLocation?: string;

  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @IsString()
  vehicleNumber!: string;

  @IsOptional()
  @IsIn(["COMPANY", "RENTED", "CUSTOMER"])
  vehicleOwnership?: string;

  @IsOptional()
  @IsString()
  driverName?: string;

  @IsOptional()
  @IsString()
  driverPhone?: string;

  @IsIn([
    "DIGITAL_WEIGHBRIDGE",
    "MANUAL_WEIGHT",
    "CUBIC_METRE",
    "CUBIC_FEET",
    "VEHICLE_CAPACITY",
    "OTHER",
  ])
  measurementMethod!: string;

  @IsOptional()
  @IsNumberString()
  grossWeight?: string;

  @IsOptional()
  @IsNumberString()
  tareWeight?: string;

  @IsOptional()
  @IsString()
  destination?: string;

  @IsOptional()
  @IsNumberString()
  transportCharges?: string;

  @IsOptional()
  @IsNumberString()
  royaltyCharges?: string;

  @IsOptional()
  @IsString()
  transitDocNo?: string;

  @IsOptional()
  @IsString()
  dispatchOperatorName?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsOptional()
  @IsBoolean()
  autoCreateInvoice?: boolean;

  @IsOptional()
  @IsIn(["CREDIT", "FULL", "PARTIAL"])
  paymentType?: "CREDIT" | "FULL" | "PARTIAL";

  @IsOptional()
  @IsIn(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"])
  paymentMethod?: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";

  @IsOptional()
  @IsNumberString()
  paidAmount?: string;

  @IsOptional()
  @IsString()
  paymentRef?: string;

  @IsOptional()
  @IsNumberString()
  gstPercent?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => DispatchItemDto)
  items!: DispatchItemDto[];
}

class CancelReasonDto {
  @IsString()
  reason!: string;
}

class UpdateDispatchItemDto {
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsUUID()
  materialId!: string;

  @IsString()
  unitCode!: string;

  @IsNumberString()
  dispatchedQty!: string;

  @IsOptional()
  @IsNumberString()
  unitRate?: string;

  @IsOptional()
  @IsNumberString()
  lineAmount?: string;

  @IsOptional()
  @IsNumberString()
  taxPercent?: string;
}

class UpdateDispatchDto {
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  customerPhone?: string;

  @IsOptional()
  @IsString()
  dispatchDate?: string;

  @IsOptional()
  @IsString()
  dispatchTime?: string;

  @IsOptional()
  @IsString()
  serialNo?: string;

  @IsOptional()
  @IsString()
  supplyChallanNo?: string;

  @IsOptional()
  @IsString()
  fromLocation?: string;

  @IsOptional()
  @IsString()
  vehicleNumber?: string;

  @IsOptional()
  @IsString()
  driverName?: string;

  @IsOptional()
  @IsString()
  transitDocNo?: string;

  @IsOptional()
  @IsString()
  dispatchOperatorName?: string;

  @IsOptional()
  @IsNumberString()
  gstPercent?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateDispatchItemDto)
  items?: UpdateDispatchItemDto[];
}

class SendDispatchWhatsappDto {
  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  pdfBase64?: string;

  @IsOptional()
  @IsString()
  fileName?: string;
}

class GenerateInvoiceDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  dispatchIds!: string[];

  @IsOptional()
  @IsString()
  sequenceCode?: string;

  @IsUUID()
  taxConfigId!: string;

  @IsOptional()
  @IsIn(["QUOTATION", "TAX_INVOICE", "BILL_OF_SUPPLY", "PROFORMA"])
  invoiceType?: string;

  @IsOptional()
  @IsString()
  paymentTerms?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

class CreateSalesReturnDto {
  @IsUUID()
  customerId!: string;

  @IsOptional()
  @IsUUID()
  dispatchId?: string;

  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @IsUUID()
  warehouseId!: string;

  @IsUUID()
  materialId!: string;

  @IsString()
  unitCode!: string;

  @IsNumberString()
  returnedQty!: string;

  @IsNumberString()
  unitRate!: string;

  @IsOptional()
  @IsNumberString()
  taxPercent?: string;

  @IsOptional()
  @IsBoolean()
  restockInventory?: boolean;

  @IsString()
  reason!: string;
}

@Controller("api/v1/crusher/sales")
@UseGuards(AuthGuard, PermissionsGuard)
export class SalesController {
  constructor(private readonly svc: SalesService) {}

  @Get("pricing")
  @RequirePermission("orders", "read")
  @Header("Cache-Control", "private, no-store")
  getPricing(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.getPricingOverview(req.user.organizationId);
  }

  @Post("price-lists")
  @UseGuards(CsrfGuard)
  @RequirePermission("orders", "manage")
  @Header("Cache-Control", "private, no-store")
  createPriceList(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreatePriceListDto
  ) {
    return this.svc.createPriceList(req.user.organizationId, req.user.userId, dto);
  }

  @Post("rate-rules")
  @UseGuards(CsrfGuard)
  @RequirePermission("rate_approvals", "manage")
  @Header("Cache-Control", "private, no-store")
  createRateRule(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateRateRuleDto
  ) {
    return this.svc.createRateRule(req.user.organizationId, dto);
  }

  @Get("orders")
  @RequirePermission("orders", "read")
  @Header("Cache-Control", "private, no-store")
  listOrders(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.listOrdersAndApprovals(req.user.organizationId);
  }

  @Post("orders")
  @UseGuards(CsrfGuard)
  @RequirePermission("orders", "create")
  @Header("Cache-Control", "private, no-store")
  createOrder(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateCustomerOrderDto
  ) {
    return this.svc.createOrder(req.user.organizationId, req.user.userId, dto);
  }

  @Post("rate-approvals/:id/decide")
  @UseGuards(CsrfGuard)
  @RequirePermission("rate_approvals", "manage")
  @Header("Cache-Control", "private, no-store")
  decideRateApproval(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: DecideRateApprovalDto
  ) {
    return this.svc.decideRateApproval(req.user.organizationId, req.user.userId, id, dto);
  }

  @Get("register")
  @RequirePermission("dispatches", "read")
  @Header("Cache-Control", "private, no-store")
  getSalesRegister(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.getSalesRegisterOverview(req.user.organizationId);
  }

  @Post("dispatches")
  @UseGuards(CsrfGuard)
  @RequirePermission("dispatches", "create")
  @Header("Cache-Control", "private, no-store")
  createDispatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateDispatchDto
  ) {
    return this.svc.createAndPostDispatch(req.user.organizationId, req.user.userId, dto);
  }

  @Get("whatsapp-status")
  @RequirePermission("dispatches", "read")
  @Header("Cache-Control", "private, no-store")
  whatsappStatus() {
    return this.svc.getWhatsappStatus();
  }

  @Post("dispatches/:id/whatsapp")
  @UseGuards(CsrfGuard)
  @RequirePermission("dispatches", "read")
  @Header("Cache-Control", "private, no-store")
  sendDispatchWhatsapp(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: SendDispatchWhatsappDto
  ) {
    return this.svc.sendDispatchWhatsappReminder(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Post("dispatches/:id/cancel")
  @UseGuards(CsrfGuard)
  @RequirePermission("dispatches", "manage")
  @Header("Cache-Control", "private, no-store")
  cancelDispatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: CancelReasonDto
  ) {
    return this.svc.cancelDispatch(req.user.organizationId, req.user.userId, id, dto.reason);
  }

  @Patch("dispatches/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  updateDispatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateDispatchDto
  ) {
    return this.svc.updateDispatch(req.user.organizationId, req.user.userId, id, dto);
  }

  @Delete("dispatches/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteDispatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.svc.deleteDispatch(req.user.organizationId, req.user.userId, id);
  }

  @Post("invoices/from-dispatches")
  @UseGuards(CsrfGuard)
  @RequirePermission("billing", "create")
  @Header("Cache-Control", "private, no-store")
  generateInvoice(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: GenerateInvoiceDto
  ) {
    return this.svc.generateInvoiceFromDispatches(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("invoices/:id/cancel")
  @UseGuards(CsrfGuard)
  @RequirePermission("billing", "manage")
  @Header("Cache-Control", "private, no-store")
  cancelInvoice(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: CancelReasonDto
  ) {
    return this.svc.cancelInvoice(req.user.organizationId, req.user.userId, id, dto.reason);
  }

  @Post("returns")
  @UseGuards(CsrfGuard)
  @RequirePermission("billing", "create")
  @Header("Cache-Control", "private, no-store")
  createSalesReturn(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateSalesReturnDto
  ) {
    return this.svc.createSalesReturn(req.user.organizationId, req.user.userId, dto);
  }
}
