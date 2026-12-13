import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  IsBoolean,
  IsDateString,
  IsNumberString,
  IsOptional,
  IsString,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { PrismaService } from "../prisma/prisma.service";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";

class CreatePartyDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsBoolean()
  isCustomer!: boolean;

  @IsBoolean()
  isSupplier!: boolean;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  gstin?: string;
}

class CreateExpenseDto {
  @IsString()
  category!: string;

  @IsString()
  description!: string;

  @IsNumberString()
  amount!: string;

  @IsDateString()
  expenseDate!: string;

  @IsOptional()
  @IsString()
  departmentCode?: string;
}

@Controller("api/v1")
@UseGuards(AuthGuard, PermissionsGuard)
export class OperationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("org/overview")
  @RequirePermission("org", "read")
  @Header("Cache-Control", "private, no-store")
  orgOverview(@Req() req: Request & { user: AuthenticatedUser }) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, async (tx) => {
      const [legalEntities, departments, branches, financialYears, settings] =
        await Promise.all([
          tx.legalEntity.findMany({ where: { organizationId: orgId } }),
          tx.department.findMany({ where: { organizationId: orgId } }),
          tx.branch.findMany({ where: { organizationId: orgId } }),
          tx.financialYear.findMany({ where: { organizationId: orgId } }),
          tx.configSetting.findMany({ where: { organizationId: orgId } }),
        ]);
      return { legalEntities, departments, branches, financialYears, settings };
    });
  }

  @Get("parties")
  @RequirePermission("parties", "read")
  @Header("Cache-Control", "private, no-store")
  listParties(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("type") type?: "customer" | "supplier"
  ) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, (tx) =>
      tx.businessParty.findMany({
        where: {
          organizationId: orgId,
          ...(type === "customer" ? { isCustomer: true } : {}),
          ...(type === "supplier" ? { isSupplier: true } : {}),
        },
        orderBy: { name: "asc" },
        take: 100,
      })
    );
  }

  @Post("parties")
  @UseGuards(CsrfGuard)
  @RequirePermission("parties", "manage")
  @Header("Cache-Control", "private, no-store")
  createParty(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreatePartyDto
  ) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, (tx) =>
      tx.businessParty.create({
        data: {
          organizationId: orgId,
          code: dto.code.trim().toUpperCase(),
          name: dto.name,
          isCustomer: dto.isCustomer,
          isSupplier: dto.isSupplier,
          phone: dto.phone,
          gstin: dto.gstin,
        },
      })
    );
  }

  @Get("expenses")
  @RequirePermission("finance", "read")
  @Header("Cache-Control", "private, no-store")
  listExpenses(@Req() req: Request & { user: AuthenticatedUser }) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, (tx) =>
      tx.expense.findMany({
        where: { organizationId: orgId },
        orderBy: { expenseDate: "desc" },
        take: 100,
      })
    );
  }

  @Post("expenses")
  @UseGuards(CsrfGuard)
  @RequirePermission("finance", "create")
  @Header("Cache-Control", "private, no-store")
  createExpense(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateExpenseDto
  ) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, (tx) =>
      tx.expense.create({
        data: {
          organizationId: orgId,
          category: dto.category,
          description: dto.description,
          amount: new Prisma.Decimal(dto.amount),
          expenseDate: new Date(dto.expenseDate),
          departmentCode: dto.departmentCode,
          recordedById: req.user.userId,
        },
      })
    );
  }

  @Get("documents")
  @RequirePermission("documents", "read")
  @Header("Cache-Control", "private, no-store")
  listDocuments(@Req() req: Request & { user: AuthenticatedUser }) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, (tx) =>
      tx.document.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  @Get("audit-logs")
  @RequirePermission("audit", "read")
  @Header("Cache-Control", "private, no-store")
  listAuditLogs(@Req() req: Request & { user: AuthenticatedUser }) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, (tx) =>
      tx.auditLog.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }
}
