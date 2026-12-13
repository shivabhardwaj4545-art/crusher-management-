import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { FinanceService } from "./finance.service";

class CreateTaxDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsNumberString()
  ratePercent!: string;
}

class CreateSequenceDto {
  @IsString()
  code!: string;

  @IsString()
  prefix!: string;

  @IsInt()
  @Min(1)
  padding!: number;
}

class IssueInvoiceDto {
  @IsString()
  sequenceCode!: string;

  @IsUUID()
  taxConfigId!: string;

  @IsString()
  customerName!: string;

  @IsNumberString()
  subtotal!: string;
}

class RecordPaymentDto {
  @IsNumberString()
  amount!: string;

  @IsString()
  method!: string;

  @IsOptional()
  @IsString()
  referenceNo?: string;
}

@Controller("api/v1/finance")
@UseGuards(AuthGuard, PermissionsGuard)
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Get("tax-configs")
  @RequirePermission("finance", "read")
  @Header("Cache-Control", "private, no-store")
  listTaxes(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.financeService.listTaxConfigs(req.user.organizationId);
  }

  @Post("tax-configs")
  @UseGuards(CsrfGuard)
  @RequirePermission("finance", "manage")
  @Header("Cache-Control", "private, no-store")
  createTax(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateTaxDto
  ) {
    return this.financeService.createTaxConfig(
      req.user.organizationId,
      dto.code,
      dto.name,
      dto.ratePercent
    );
  }

  @Post("invoice-sequences")
  @UseGuards(CsrfGuard)
  @RequirePermission("finance", "manage")
  @Header("Cache-Control", "private, no-store")
  createSequence(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateSequenceDto
  ) {
    return this.financeService.createInvoiceSequence(
      req.user.organizationId,
      dto.code,
      dto.prefix,
      dto.padding
    );
  }

  @Get("invoices")
  @RequirePermission("finance", "read")
  @Header("Cache-Control", "private, no-store")
  listInvoices(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.financeService.listInvoices(req.user.organizationId);
  }

  @Post("invoices")
  @UseGuards(CsrfGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @RequirePermission("finance", "create")
  @Header("Cache-Control", "private, no-store")
  issueInvoice(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: IssueInvoiceDto,
    @Headers("idempotency-key") idempotencyKey?: string
  ) {
    return this.financeService.issueInvoice(
      req.user.organizationId,
      req.user.userId,
      { ...dto, idempotencyKey }
    );
  }

  @Post("invoices/:id/payments")
  @UseGuards(CsrfGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @RequirePermission("finance", "create")
  @Header("Cache-Control", "private, no-store")
  recordPayment(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") invoiceId: string,
    @Body() dto: RecordPaymentDto,
    @Headers("idempotency-key") idempotencyKey?: string
  ) {
    return this.financeService.recordPayment(
      req.user.organizationId,
      invoiceId,
      req.user.userId,
      { ...dto, idempotencyKey }
    );
  }
}
