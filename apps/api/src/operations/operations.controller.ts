import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  Min,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { PrismaService } from "../prisma/prisma.service";
import { RequireOwner, RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";

class CreatePartyDto {
  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  businessName?: string;

  @IsOptional()
  @IsString()
  partyCategory?: string;

  @IsBoolean()
  isCustomer!: boolean;

  @IsBoolean()
  isSupplier!: boolean;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  billingAddress?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  deliveryAddresses?: string[];

  @IsOptional()
  @IsString()
  gstin?: string;

  @IsOptional()
  @IsString()
  pan?: string;

  @IsOptional()
  @IsNumberString()
  creditLimit?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  paymentTermsDays?: number;

  @IsOptional()
  @IsNumberString()
  openingBalance?: string;

  @IsOptional()
  @IsString()
  salespersonName?: string;

  @IsOptional()
  @IsNumberString()
  defaultTaxPercent?: string;
}

class UpdatePartyDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  businessName?: string | null;

  @IsOptional()
  @IsString()
  partyCategory?: string;

  @IsOptional()
  @IsString()
  phone?: string | null;

  @IsOptional()
  @IsString()
  email?: string | null;

  @IsOptional()
  @IsString()
  billingAddress?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  deliveryAddresses?: string[];

  @IsOptional()
  @IsString()
  gstin?: string | null;

  @IsOptional()
  @IsString()
  pan?: string | null;

  @IsOptional()
  @IsNumberString()
  creditLimit?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  paymentTermsDays?: number;

  @IsOptional()
  @IsNumberString()
  openingBalance?: string;

  @IsOptional()
  @IsString()
  salespersonName?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsNumberString()
  defaultTaxPercent?: string;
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
    @Query("type") type?: string
  ) {
    const orgId = req.user.organizationId;
    const normalizedType = type?.trim().toLowerCase();
    return this.prisma.runInTenantTransaction(orgId, async (tx) => {
      const [parties, gstConfigs] = await Promise.all([
        tx.businessParty.findMany({
          where: {
            organizationId: orgId,
            ...(normalizedType === "customer" ? { isCustomer: true } : {}),
            ...(normalizedType === "supplier" ? { isSupplier: true } : {}),
          },
          orderBy: { name: "asc" },
          take: 100,
        }),
        tx.configSetting.findMany({
          where: { organizationId: orgId, category: "CUSTOMER_GST" },
          select: { key: true, value: true },
        }),
      ]);
      const gstMap = new Map<string, string>();
      for (const cfg of gstConfigs) {
        const val = cfg.value as { taxPercent?: string | number } | null;
        if (val?.taxPercent !== undefined) {
          gstMap.set(cfg.key, String(val.taxPercent));
        }
      }
      return parties.map((p) => ({
        ...p,
        defaultTaxPercent: gstMap.get(p.id) ?? "0",
      }));
    });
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
    return this.prisma.runInTenantTransaction(orgId, async (tx) => {
      const party = await tx.businessParty.create({
        data: {
          organizationId: orgId,
          code: dto.code.trim().toUpperCase(),
          name: dto.name.trim(),
          businessName: dto.businessName?.trim() || null,
          partyCategory: dto.partyCategory?.trim() || "GENERAL",
          isCustomer: dto.isCustomer,
          isSupplier: dto.isSupplier,
          phone: dto.phone?.trim() || null,
          email: dto.email?.trim() || null,
          billingAddress: dto.billingAddress?.trim() || null,
          deliveryAddresses: dto.deliveryAddresses ?? [],
          gstin: dto.gstin?.trim().toUpperCase() || null,
          pan: dto.pan?.trim().toUpperCase() || null,
          creditLimit: new Prisma.Decimal(dto.creditLimit || "0"),
          paymentTermsDays: dto.paymentTermsDays ?? 0,
          openingBalance: new Prisma.Decimal(dto.openingBalance || "0"),
          salespersonName: dto.salespersonName?.trim() || null,
        },
      });
      const taxPct = String(dto.defaultTaxPercent ?? "0");
      if (dto.defaultTaxPercent !== undefined) {
        await tx.configSetting.upsert({
          where: {
            organizationId_category_key: {
              organizationId: orgId,
              category: "CUSTOMER_GST",
              key: party.id,
            },
          },
          update: { value: { taxPercent: taxPct }, version: { increment: 1 } },
          create: {
            organizationId: orgId,
            category: "CUSTOMER_GST",
            key: party.id,
            value: { taxPercent: taxPct },
          },
        });
      }
      return { ...party, defaultTaxPercent: taxPct };
    });
  }

  @Patch("parties/:id")
  @UseGuards(CsrfGuard)
  @RequirePermission("parties", "manage")
  @Header("Cache-Control", "private, no-store")
  updateParty(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdatePartyDto
  ) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, async (tx) => {
      const existing = await tx.businessParty.findFirst({
        where: { id, organizationId: orgId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException("Party not found");

      const updated = await tx.businessParty.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.businessName !== undefined ? { businessName: dto.businessName } : {}),
          ...(dto.partyCategory !== undefined ? { partyCategory: dto.partyCategory } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.billingAddress !== undefined ? { billingAddress: dto.billingAddress } : {}),
          ...(dto.deliveryAddresses !== undefined ? { deliveryAddresses: dto.deliveryAddresses } : {}),
          ...(dto.gstin !== undefined ? { gstin: dto.gstin } : {}),
          ...(dto.pan !== undefined ? { pan: dto.pan } : {}),
          ...(dto.creditLimit !== undefined
            ? { creditLimit: new Prisma.Decimal(dto.creditLimit || "0") }
            : {}),
          ...(dto.paymentTermsDays !== undefined ? { paymentTermsDays: dto.paymentTermsDays } : {}),
          ...(dto.openingBalance !== undefined
            ? { openingBalance: new Prisma.Decimal(dto.openingBalance || "0") }
            : {}),
          ...(dto.salespersonName !== undefined ? { salespersonName: dto.salespersonName } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      let taxPct: string | undefined = dto.defaultTaxPercent;
      if (dto.defaultTaxPercent !== undefined) {
        await tx.configSetting.upsert({
          where: {
            organizationId_category_key: {
              organizationId: orgId,
              category: "CUSTOMER_GST",
              key: id,
            },
          },
          update: { value: { taxPercent: dto.defaultTaxPercent }, version: { increment: 1 } },
          create: {
            organizationId: orgId,
            category: "CUSTOMER_GST",
            key: id,
            value: { taxPercent: dto.defaultTaxPercent },
          },
        });
      } else {
        const existingCfg = await tx.configSetting.findUnique({
          where: {
            organizationId_category_key: {
              organizationId: orgId,
              category: "CUSTOMER_GST",
              key: id,
            },
          },
        });
        const v = existingCfg?.value as { taxPercent?: string | number } | null;
        taxPct = v?.taxPercent !== undefined ? String(v.taxPercent) : "0";
      }
      return { ...updated, defaultTaxPercent: taxPct ?? "0" };
    });
  }

  @Delete("parties/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteParty(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, async (tx) => {
      const existing = await tx.businessParty.findFirst({
        where: { id, organizationId: orgId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException("Party not found");

      try {
        await tx.businessParty.delete({ where: { id } });
        return { deleted: true, softDeactivated: false };
      } catch {
        await tx.businessParty.update({
          where: { id },
          data: { isActive: false, version: { increment: 1 } },
        });
        return { deleted: true, softDeactivated: true };
      }
    });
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
