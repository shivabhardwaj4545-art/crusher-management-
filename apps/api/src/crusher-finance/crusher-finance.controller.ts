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
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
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
}
