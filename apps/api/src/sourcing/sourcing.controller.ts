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
  IsArray,
  IsBoolean,
  IsDateString,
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
import { SourcingService } from "./sourcing.service";

class SourcingItemDto {
  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsString()
  materialName?: string;

  @IsOptional()
  @IsString()
  itemDescription?: string;

  @IsString()
  unitCode!: string;

  @IsNumberString()
  orderedQty!: string;

  @IsOptional()
  @IsNumberString()
  receivedQty?: string;

  @IsOptional()
  @IsNumberString()
  rejectedQty?: string;

  @IsNumberString()
  unitRate!: string;

  @IsOptional()
  @IsString()
  qualityRemarks?: string;

  @IsOptional()
  @IsBoolean()
  isStockTracked?: boolean;
}

class CreateSourcingDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsOptional()
  @IsString()
  referenceNo?: string;

  @IsIn(["SUPPLIER_DELIVERY", "SELF_PICKUP", "OWN_SOURCE"])
  sourcingMode!: "SUPPLIER_DELIVERY" | "SELF_PICKUP" | "OWN_SOURCE";

  @IsIn(["SAND_GRAVEL", "RAW_STONE", "SOLING", "ADDITIONAL_MATERIAL"])
  procurementType!:
    | "SAND_GRAVEL"
    | "RAW_STONE"
    | "SOLING"
    | "ADDITIONAL_MATERIAL";

  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsString()
  supplierName?: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsDateString()
  purchaseDate!: string;

  @IsOptional()
  @IsDateString()
  deliveryDate?: string;

  @IsOptional()
  @IsString()
  sourceLocation?: string;

  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @IsOptional()
  @IsString()
  vehicleNumber?: string;

  @IsOptional()
  @IsString()
  vehicleOwnership?: string;

  @IsOptional()
  @IsString()
  driverName?: string;

  @IsOptional()
  @IsString()
  driverPhone?: string;

  @IsOptional()
  @IsDateString()
  departureAt?: string;

  @IsOptional()
  @IsDateString()
  arrivalAt?: string;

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
  actualFuelConsumedLitres?: string;

  @IsOptional()
  @IsNumberString()
  grossWeight?: string;

  @IsOptional()
  @IsNumberString()
  tareWeight?: string;

  @IsOptional()
  @IsBoolean()
  transportIncluded?: boolean;

  @IsOptional()
  @IsNumberString()
  transportCharges?: string;

  @IsOptional()
  @IsNumberString()
  loadingCharges?: string;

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
  royaltyCharges?: string;

  @IsOptional()
  @IsNumberString()
  extractionExpenses?: string;

  @IsOptional()
  @IsNumberString()
  labourExpenses?: string;

  @IsOptional()
  @IsNumberString()
  otherCharges?: string;

  @IsOptional()
  @IsNumberString()
  taxAmount?: string;

  @IsOptional()
  @IsUUID()
  excavatorMachineryId?: string;

  @IsOptional()
  @IsNumberString()
  excavatorHours?: string;

  @IsOptional()
  @IsString()
  loadingMachineryName?: string;

  @IsOptional()
  @IsString()
  royaltyChallanNo?: string;

  @IsOptional()
  @IsString()
  transitDocNo?: string;

  @IsOptional()
  @IsString()
  receivingEmployee?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsBoolean()
  isNonStockExpense?: boolean;

  @IsOptional()
  @IsBoolean()
  receiveImmediately?: boolean;

  @IsOptional()
  @IsString()
  supplierInvoiceNo?: string;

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
  @IsString()
  idempotencyKey?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SourcingItemDto)
  items!: SourcingItemDto[];
}

class ReceiveSourcingItemDto {
  @IsUUID()
  itemId!: string;

  @IsNumberString()
  receivedQty!: string;

  @IsOptional()
  @IsNumberString()
  rejectedQty?: string;
}

class ReceiveSourcingDto {
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsDateString()
  deliveryDate?: string;

  @IsOptional()
  @IsString()
  supplierInvoiceNo?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReceiveSourcingItemDto)
  items?: ReceiveSourcingItemDto[];
}

class CreatePurchaseInvoiceDto {
  @IsUUID()
  supplierId!: string;

  @IsOptional()
  @IsUUID()
  sourcingRecordId?: string;

  @IsString()
  invoiceNumber!: string;

  @IsDateString()
  invoiceDate!: string;

  @IsNumberString()
  subtotal!: string;

  @IsOptional()
  @IsNumberString()
  taxAmount?: string;

  @IsOptional()
  @IsNumberString()
  otherCharges?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

class SupplierPaymentAllocDto {
  @IsUUID()
  invoiceId!: string;

  @IsNumberString()
  amount!: string;
}

class RecordSupplierPaymentDto {
  @IsUUID()
  supplierId!: string;

  @IsDateString()
  paymentDate!: string;

  @IsNumberString()
  amount!: string;

  @IsIn(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"])
  method!: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";

  @IsOptional()
  @IsString()
  referenceNo?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsBoolean()
  isAdvance?: boolean;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SupplierPaymentAllocDto)
  allocations?: SupplierPaymentAllocDto[];
}

class CreatePurchaseReturnDto {
  @IsUUID()
  supplierId!: string;

  @IsOptional()
  @IsUUID()
  purchaseInvoiceId?: string;

  @IsOptional()
  @IsUUID()
  sourcingRecordId?: string;

  @IsDateString()
  returnDate!: string;

  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsNumberString()
  quantity?: string;

  @IsOptional()
  @IsNumberString()
  unitRate?: string;

  @IsNumberString()
  creditNoteAmount!: string;

  @IsString()
  reason!: string;
}

class UpdateSourcingRecordDto {
  @IsOptional()
  @IsString()
  purchaseDate?: string;

  @IsOptional()
  @IsIn(["OWN_SOURCE", "SELF_PICKUP", "SUPPLIER_DELIVERY"])
  sourcingMode?: "OWN_SOURCE" | "SELF_PICKUP" | "SUPPLIER_DELIVERY";

  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsString()
  supplierName?: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;

  @IsOptional()
  @IsString()
  vehicleNumber?: string;

  @IsOptional()
  @IsString()
  sourceLocation?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsString()
  materialName?: string;

  @IsOptional()
  @IsString()
  unitCode?: string;

  @IsOptional()
  @IsNumberString()
  quantity?: string;

  @IsOptional()
  @IsNumberString()
  unitRate?: string;
}

class UpdateSupplierPaymentDto {
  @IsOptional()
  @IsString()
  paymentDate?: string;

  @IsOptional()
  @IsNumberString()
  amount?: string;

  @IsOptional()
  @IsIn(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"])
  method?: string;

  @IsOptional()
  @IsString()
  referenceNo?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

@Controller("api/v1/sourcing")
@UseGuards(AuthGuard, PermissionsGuard)
export class SourcingController {
  constructor(private readonly sourcingService: SourcingService) {}

  @Get("overview")
  @RequirePermission("sourcing", "read")
  @Header("Cache-Control", "private, no-store")
  overview(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.sourcingService.getOverview(req.user.organizationId);
  }

  @Post("records")
  @UseGuards(CsrfGuard)
  @RequirePermission("sourcing", "create")
  @Header("Cache-Control", "private, no-store")
  createRecord(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateSourcingDto
  ) {
    return this.sourcingService.createSourcingRecord(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("records/:id/receive")
  @UseGuards(CsrfGuard)
  @RequirePermission("sourcing", "create")
  @Header("Cache-Control", "private, no-store")
  receiveRecord(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: ReceiveSourcingDto
  ) {
    return this.sourcingService.receiveSourcingRecord(
      req.user.organizationId,
      id,
      req.user.userId,
      dto
    );
  }

  @Post("invoices")
  @UseGuards(CsrfGuard)
  @RequirePermission("finance", "create")
  @Header("Cache-Control", "private, no-store")
  createInvoice(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreatePurchaseInvoiceDto
  ) {
    return this.sourcingService.createPurchaseInvoice(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("payments")
  @UseGuards(CsrfGuard)
  @RequirePermission("finance", "create")
  @Header("Cache-Control", "private, no-store")
  recordPayment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RecordSupplierPaymentDto
  ) {
    return this.sourcingService.recordSupplierPayment(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("returns")
  @UseGuards(CsrfGuard)
  @RequirePermission("sourcing", "create")
  @Header("Cache-Control", "private, no-store")
  createReturn(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreatePurchaseReturnDto
  ) {
    return this.sourcingService.createPurchaseReturn(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Get("suppliers/:supplierId/ledger")
  @RequirePermission("sourcing", "read")
  @Header("Cache-Control", "private, no-store")
  supplierLedger(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("supplierId") supplierId: string
  ) {
    return this.sourcingService.getSupplierLedger(
      req.user.organizationId,
      supplierId
    );
  }

  @Patch("records/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  updateRecord(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateSourcingRecordDto
  ) {
    return this.sourcingService.updateSourcingRecord(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Delete("records/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteRecord(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.sourcingService.deleteSourcingRecord(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }

  @Patch("payments/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  updateSupplierPayment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateSupplierPaymentDto
  ) {
    return this.sourcingService.updateSupplierPayment(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Delete("payments/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteSupplierPayment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.sourcingService.deleteSupplierPayment(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }
}
