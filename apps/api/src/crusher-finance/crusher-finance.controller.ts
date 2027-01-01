import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNumberString,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from "class-validator";
import { Request, Response } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequireOwner, RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { CrusherFinanceService } from "./crusher-finance.service";

class PaymentAllocationDto {
  @IsUUID()
  invoiceId!: string;

  @IsNumberString()
  amount!: string;
}

class CollectPaymentDto {
  @IsUUID()
  customerId!: string;

  @IsString()
  paymentDate!: string;

  @IsNumberString()
  amountReceived!: string;

  @IsIn(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"])
  paymentMethod!: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";

  @IsOptional()
  @IsString()
  accountName?: string;

  @IsOptional()
  @IsString()
  transactionRef?: string;

  @IsOptional()
  @IsString()
  receivingEmployee?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationDto)
  allocations?: PaymentAllocationDto[];
}

class ReversePaymentDto {
  @IsString()
  reason!: string;
}

class CreateExpenseCategoryDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsIn(["DIRECT_PRODUCTION", "TRANSPORTATION", "INVENTORY_ACQUISITION", "OVERHEAD"])
  defaultCostBucket?: string;
}

class RecordCrusherExpenseDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsString()
  categoryCode!: string;

  @IsOptional()
  @IsString()
  categoryName?: string;

  @IsString()
  description!: string;

  @IsNumberString()
  amount!: string;

  @IsOptional()
  @IsNumberString()
  taxAmount?: string;

  @IsOptional()
  @IsNumberString()
  paidAmount?: string;

  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @IsString()
  expenseDate!: string;

  @IsOptional()
  @IsIn(["DIRECT_PRODUCTION", "TRANSPORTATION", "INVENTORY_ACQUISITION", "OVERHEAD"])
  costBucket?: string;

  @IsOptional()
  @IsBoolean()
  isRecurring?: boolean;

  @IsOptional()
  @IsString()
  recurrenceFreq?: string;

  @IsOptional()
  @IsString()
  nextDueDate?: string;

  @IsOptional()
  @IsBoolean()
  requireApproval?: boolean;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

class DecideExpenseDto {
  @IsIn(["APPROVED", "REJECTED"])
  decision!: "APPROVED" | "REJECTED";
}

class UpdateCrusherExpenseDto {
  @IsOptional() @IsString() categoryCode?: string;
  @IsOptional() @IsString() categoryName?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsNumberString() amount?: string;
  @IsOptional() @IsNumberString() taxAmount?: string;
  @IsOptional() @IsString() paymentMethod?: string;
  @IsOptional() @IsString() expenseDate?: string;
  @IsOptional() @IsString() costBucket?: string;
  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
}

class RecordExpenseSettlementDto {
  @IsString()
  personName!: string;

  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @IsIn(["GIVEN_BY_OWNER", "RETURNED_TO_OWNER"])
  direction!: "GIVEN_BY_OWNER" | "RETURNED_TO_OWNER";

  @IsNumberString()
  amount!: string;

  @IsString()
  settlementDate!: string;

  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

class UpdateCustomerPaymentDto {
  @IsOptional() @IsString() paymentDate?: string;
  @IsOptional() @IsNumberString() amountReceived?: string;
  @IsOptional() @IsIn(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"]) paymentMethod?: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
  @IsOptional() @IsString() transactionRef?: string;
  @IsOptional() @IsString() receivingEmployee?: string;
  @IsOptional() @IsString() remarks?: string;
}

class SendBalanceReminderDto {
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

class PastRecordsImportDto {
  @IsIn([
    "CUSTOMER_BALANCES",
    "CUSTOMER_RECEIPTS",
    "PAST_SALES",
    "SUPPLIER_BALANCES",
    "PAST_PURCHASES",
  ])
  importType!:
    | "CUSTOMER_BALANCES"
    | "CUSTOMER_RECEIPTS"
    | "PAST_SALES"
    | "SUPPLIER_BALANCES"
    | "PAST_PURCHASES";

  @IsString()
  rawText!: string;

  @IsOptional()
  @IsIn(["SET", "ADD", "SKIP_EXISTING"])
  openingBalanceMode?: "SET" | "ADD" | "SKIP_EXISTING";

  @IsOptional()
  @IsString()
  fileName?: string;
}

class UploadPastRecordDocDto {
  @IsString()
  title!: string;

  @IsIn([
    "CUSTOMER_LEDGER",
    "SALES_REGISTER",
    "PURCHASE_REGISTER",
    "GST_STATEMENT",
    "OLD_BILLS",
    "BANK_STATEMENT",
    "OTHER",
  ])
  category!: string;

  @IsOptional()
  @IsString()
  periodLabel?: string;

  @IsOptional()
  @IsString()
  partyName?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsString()
  fileName!: string;

  @IsString()
  fileMimeType!: string;

  @IsString()
  fileDataBase64!: string;
}

@Controller("api/v1/crusher/finance")
@UseGuards(AuthGuard, PermissionsGuard)
export class CrusherFinanceController {
  constructor(private readonly svc: CrusherFinanceService) {}

  @Get("payments")
  @RequirePermission("finance", "read")
  @Header("Cache-Control", "private, no-store")
  listPayments(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.listPaymentsOverview(req.user.organizationId);
  }

  @Post("payments")
  @UseGuards(CsrfGuard)
  @RequirePermission("finance", "create")
  @Header("Cache-Control", "private, no-store")
  collectPayment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CollectPaymentDto
  ) {
    return this.svc.collectCustomerPayment(req.user.organizationId, req.user.userId, dto);
  }

  @Post("payments/:id/reverse")
  @UseGuards(CsrfGuard)
  @RequirePermission("finance", "manage")
  @Header("Cache-Control", "private, no-store")
  reversePayment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: ReversePaymentDto
  ) {
    return this.svc.reverseCustomerPayment(
      req.user.organizationId,
      req.user.userId,
      id,
      dto.reason
    );
  }

  @Patch("payments/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  updatePayment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateCustomerPaymentDto
  ) {
    return this.svc.updateCustomerPayment(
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
  deletePayment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.svc.deleteCustomerPayment(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }

  @Get("customer-ledger")
  @RequirePermission("finance", "read")
  @Header("Cache-Control", "private, no-store")
  customerLedger(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.getCustomerLedgerAndAgeing(req.user.organizationId);
  }

  @Get("customer-ledger/:customerId/statement")
  @RequirePermission("finance", "read")
  @Header("Cache-Control", "private, no-store")
  customerStatement(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("customerId") customerId: string,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string
  ) {
    return this.svc.getCustomerStatement(req.user.organizationId, customerId, {
      dateFrom,
      dateTo,
    });
  }

  @Post("customer-ledger/:customerId/remind")
  @UseGuards(CsrfGuard)
  @RequirePermission("finance", "read")
  @Header("Cache-Control", "private, no-store")
  sendBalanceReminder(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("customerId") customerId: string,
    @Body() dto: SendBalanceReminderDto
  ) {
    return this.svc.sendCustomerBalanceReminder(
      req.user.organizationId,
      req.user.userId,
      customerId,
      dto
    );
  }

  @Get("customer-history/search")
  @RequirePermission("finance", "read")
  @Header("Cache-Control", "private, no-store")
  searchCustomerHistory(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("q") q?: string
  ) {
    return this.svc.searchCustomerHistoryTargets(req.user.organizationId, q);
  }

  @Get("customer-history/:customerId")
  @RequirePermission("finance", "read")
  @Header("Cache-Control", "private, no-store")
  customerFullHistory(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("customerId") customerId: string,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string
  ) {
    return this.svc.getFullCustomerHistory(req.user.organizationId, customerId, {
      dateFrom,
      dateTo,
    });
  }

  @Get("expenses")
  @RequirePermission("expenses", "read")
  @Header("Cache-Control", "private, no-store")
  listExpenses(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.listExpensesOverview(req.user.organizationId);
  }

  @Post("expense-categories")
  @UseGuards(CsrfGuard)
  @RequirePermission("expenses", "manage")
  @Header("Cache-Control", "private, no-store")
  createCategory(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateExpenseCategoryDto
  ) {
    return this.svc.createExpenseCategory(req.user.organizationId, dto);
  }

  @Post("expenses")
  @UseGuards(CsrfGuard)
  @RequirePermission("expenses", "create")
  @Header("Cache-Control", "private, no-store")
  recordExpense(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RecordCrusherExpenseDto
  ) {
    return this.svc.recordCrusherExpense(req.user.organizationId, req.user.userId, dto);
  }

  @Post("expenses/:id/decide")
  @UseGuards(CsrfGuard)
  @RequirePermission("expenses", "manage")
  @Header("Cache-Control", "private, no-store")
  decideExpense(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: DecideExpenseDto
  ) {
    return this.svc.decideExpenseApproval(
      req.user.organizationId,
      req.user.userId,
      id,
      dto.decision
    );
  }

  @Patch("expenses/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  updateExpense(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateCrusherExpenseDto
  ) {
    return this.svc.updateCrusherExpense(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Delete("expenses/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteExpense(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.svc.deleteCrusherExpense(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }

  @Post("expense-settlements")
  @UseGuards(CsrfGuard)
  @RequirePermission("expenses", "create")
  @Header("Cache-Control", "private, no-store")
  recordExpenseSettlement(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RecordExpenseSettlementDto
  ) {
    return this.svc.recordExpenseSettlement(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Delete("expense-settlements/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteExpenseSettlement(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.svc.deleteExpenseSettlement(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }

  @Get("profitability")
  @RequirePermission("reports", "read")
  @Header("Cache-Control", "private, no-store")
  profitability(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.getCostAnalysisAndProfitability(req.user.organizationId);
  }

  @Get("past-records/history")
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  pastRecordsHistory(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.listPastRecordsImportHistory(req.user.organizationId);
  }

  @Post("past-records/preview")
  @UseGuards(CsrfGuard)
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  previewPastRecords(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: PastRecordsImportDto
  ) {
    return this.svc.previewPastRecordsImport(req.user.organizationId, dto);
  }

  @Post("past-records/import")
  @UseGuards(CsrfGuard)
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  commitPastRecords(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: PastRecordsImportDto
  ) {
    return this.svc.commitPastRecordsImport(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Get("past-records/documents")
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  listPastRecordDocs(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("q") q?: string,
    @Query("category") category?: string
  ) {
    return this.svc.listPastRecordDocuments(req.user.organizationId, {
      q,
      category,
    });
  }

  @Post("past-records/documents")
  @UseGuards(CsrfGuard)
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  uploadPastRecordDoc(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: UploadPastRecordDocDto
  ) {
    return this.svc.uploadPastRecordDocument(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Get("past-records/documents/:id/file")
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  async getPastRecordDocFile(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Query("download") download: string | undefined,
    @Res({ passthrough: true }) res: Response
  ) {
    const file = await this.svc.getPastRecordDocumentFile(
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
    res.setHeader("Content-Length", String(file.fileSizeBytes));
    return new StreamableFile(file.fileData);
  }

  @Delete("past-records/documents/:id")
  @UseGuards(CsrfGuard)
  @RequirePermission("crusher", "manage")
  @Header("Cache-Control", "private, no-store")
  deletePastRecordDoc(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.svc.deletePastRecordDocument(
      req.user.organizationId,
      req.user.userId,
      id
    );
  }
}
