import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";
import { REALTIME_EVENTS } from "../realtime/events";

function dec(value: string | number | Prisma.Decimal | undefined | null): Prisma.Decimal {
  if (value === undefined || value === null || value === "") return new Prisma.Decimal(0);
  return new Prisma.Decimal(value);
}

export const BUILTIN_EXPENSE_CATEGORIES = [
  { code: "ACCESSORIES", name: "Accessories & Spare Parts", defaultCostBucket: "DIRECT_PRODUCTION" },
  { code: "STAFF_SALARY", name: "Staff Salary", defaultCostBucket: "OVERHEAD" },
  { code: "VEHICLE_RENT", name: "Vehicle Rent", defaultCostBucket: "TRANSPORTATION" },
  { code: "STAFF_FOOD", name: "Staff Food Expenses", defaultCostBucket: "OVERHEAD" },
  { code: "ELECTRICITY_BILL", name: "Electricity Bills", defaultCostBucket: "DIRECT_PRODUCTION" },
  { code: "PHONE_EXPENSE", name: "Phone Expenses", defaultCostBucket: "OVERHEAD" },
  { code: "VEHICLE_REPAIRING", name: "Vehicle Repairing", defaultCostBucket: "TRANSPORTATION" },
  { code: "ROYALTY_MINING", name: "Royalty & Mining Expenses", defaultCostBucket: "INVENTORY_ACQUISITION" },
  { code: "LAND_LEASE", name: "Land Lease", defaultCostBucket: "OVERHEAD" },
  { code: "RENEWAL_CHARGES", name: "Renewal Charges", defaultCostBucket: "OVERHEAD" },
  { code: "FUEL_CHARGES", name: "Fuel Charges (Managed via Fuel Module)", defaultCostBucket: "DIRECT_PRODUCTION" },
  { code: "OTHER_COSTS", name: "Other Overhead Costs", defaultCostBucket: "OVERHEAD" },
] as const;

@Injectable()
export class CrusherFinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService
  ) {}

  async listPaymentsOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const todayStr = new Date().toISOString().slice(0, 10);
      const [payments, openInvoices] = await Promise.all([
        tx.customerPayment.findMany({
          where: { organizationId },
          include: {
            customer: { select: { id: true, code: true, name: true } },
            allocations: {
              include: {
                invoice: { select: { invoiceNumber: true, totalAmount: true } },
              },
            },
          },
          orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
          take: 100,
        }),
        tx.invoice.findMany({
          where: {
            organizationId,
            status: { in: ["ISSUED", "PARTIAL"] },
            customerId: { not: null },
          },
          include: {
            customer: { select: { id: true, code: true, name: true } },
          },
          orderBy: { createdAt: "asc" },
          take: 150,
        }),
      ]);

      const posted = payments.filter((p) => p.status === "POSTED");
      const todayPosted = posted.filter(
        (p) => p.paymentDate.toISOString().slice(0, 10) === todayStr
      );

      return {
        summary: {
          todayCollectionsRs: todayPosted
            .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0))
            .toFixed(2),
          totalCollectionsRs: posted
            .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0))
            .toFixed(2),
          cashCollectionsRs: posted
            .filter((p) => p.paymentMethod === "CASH")
            .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0))
            .toFixed(2),
          bankUpiCollectionsRs: posted
            .filter((p) => p.paymentMethod !== "CASH")
            .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0))
            .toFixed(2),
          unallocatedAdvanceRs: posted
            .reduce((s, p) => s.plus(p.unallocatedAdvance), new Prisma.Decimal(0))
            .toFixed(2),
        },
        payments,
        openInvoices,
      };
    });
  }

  async collectCustomerPayment(
    organizationId: string,
    userId: string,
    input: {
      customerId: string;
      paymentDate: string;
      amountReceived: string;
      paymentMethod: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
      accountName?: string;
      transactionRef?: string;
      receivingEmployee?: string;
      remarks?: string;
      idempotencyKey?: string;
      allocations?: Array<{ invoiceId: string; amount: string }>;
    }
  ) {
    const amount = dec(input.amountReceived).toDecimalPlaces(2);
    if (amount.lte(0)) {
      throw new BadRequestException("Payment amount must be positive");
    }

    const allocations = (input.allocations ?? []).filter((a) => dec(a.amount).gt(0));
    const allocatedTotal = allocations.reduce(
      (s, a) => s.plus(dec(a.amount).toDecimalPlaces(2)),
      new Prisma.Decimal(0)
    );
    if (allocatedTotal.gt(amount)) {
      throw new BadRequestException(
        `Allocated sum (${allocatedTotal.toFixed(2)}) exceeds payment received (${amount.toFixed(
          2
        )})`
      );
    }

    const res = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (input.idempotencyKey) {
        const dup = await tx.customerPayment.findFirst({
          where: { organizationId, idempotencyKey: input.idempotencyKey },
          include: { allocations: true },
        });
        if (dup) return { payment: dup, outboxIds: [] as string[], deduplicated: true };
      }

      const customer = await tx.businessParty.findFirst({
        where: { id: input.customerId, organizationId, isCustomer: true },
        select: { id: true, name: true },
      });
      if (!customer) throw new NotFoundException("Customer not found");

      if (allocations.length > 0) {
        const sortedIds = Array.from(new Set(allocations.map((a) => a.invoiceId))).sort();
        const invRows = await tx.$queryRaw<
          Array<{
            id: string;
            invoice_number: string;
            customer_id: string | null;
            status: string;
            total_amount: Prisma.Decimal;
            paid_amount: Prisma.Decimal;
          }>
        >`
          SELECT id, invoice_number, customer_id, status, total_amount, paid_amount
          FROM invoices
          WHERE organization_id = ${organizationId}::uuid
            AND id = ANY(${sortedIds}::uuid[])
          FOR UPDATE
        `;
        const invMap = new Map(invRows.map((r) => [r.id, r]));

        for (const alloc of allocations) {
          const inv = invMap.get(alloc.invoiceId);
          if (!inv) throw new NotFoundException(`Invoice ${alloc.invoiceId} not found`);
          if (inv.customer_id && inv.customer_id !== customer.id) {
            throw new BadRequestException(
              `Invoice ${inv.invoice_number} belongs to a different customer`
            );
          }
          if (inv.status === "CANCELLED") {
            throw new ConflictException(`Cancelled invoice ${inv.invoice_number} cannot be settled`);
          }
          const allocAmt = dec(alloc.amount).toDecimalPlaces(2);
          const remaining = new Prisma.Decimal(inv.total_amount).minus(inv.paid_amount);
          if (allocAmt.gt(remaining)) {
            throw new ConflictException(
              `Allocation ₹${allocAmt.toFixed(2)} exceeds remaining balance ₹${remaining.toFixed(
                2
              )} on invoice ${inv.invoice_number}`
            );
          }

          const nextPaid = new Prisma.Decimal(inv.paid_amount).plus(allocAmt);
          await tx.invoice.update({
            where: { id: inv.id },
            data: {
              paidAmount: nextPaid,
              status: nextPaid.eq(inv.total_amount) ? "PAID" : "PARTIAL",
              version: { increment: 1 },
            },
          });
        }
      }

      const unallocatedAdvance = amount.minus(allocatedTotal).toDecimalPlaces(2);
      const paymentNumber = `RCP-${Date.now().toString().slice(-6)}-${Math.floor(
        10 + Math.random() * 89
      )}`;

      const payment = await tx.customerPayment.create({
        data: {
          organizationId,
          paymentNumber,
          customerId: customer.id,
          paymentDate: new Date(input.paymentDate),
          amountReceived: amount,
          unallocatedAdvance,
          paymentMethod: input.paymentMethod,
          accountName: input.accountName?.trim() || null,
          transactionRef: input.transactionRef?.trim() || null,
          receivingEmployee: input.receivingEmployee?.trim() || null,
          status: "POSTED",
          remarks: input.remarks?.trim() || null,
          idempotencyKey: input.idempotencyKey || null,
          createdById: userId,
          allocations: {
            create: allocations.map((a) => ({
              organizationId,
              invoiceId: a.invoiceId,
              allocatedAmount: dec(a.amount).toDecimalPlaces(2),
            })),
          },
        },
        include: { allocations: true },
      });

      const evId = await this.outbox.enqueueInTx(
        tx,
        organizationId,
        REALTIME_EVENTS.PAYMENT_RECEIVED,
        `org:${organizationId}`,
        {
          paymentId: payment.id,
          paymentNumber,
          customerId: customer.id,
          amount: amount.toFixed(2),
        }
      );

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.customer_payment.collected",
          resource: "customer_payments",
          resourceId: payment.id,
          metadata: {
            paymentNumber,
            amountReceived: amount.toFixed(2),
            unallocatedAdvance: unallocatedAdvance.toFixed(2),
          },
        },
      });

      return { payment, outboxIds: [evId], deduplicated: false };
    });

    if (!res.deduplicated && res.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, res.outboxIds);
    }
    return res.payment;
  }

  async reverseCustomerPayment(
    organizationId: string,
    userId: string,
    paymentId: string,
    reason: string
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException("Mandatory reason is required to reverse a payment");
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id, status
        FROM customer_payments
        WHERE id = ${paymentId}::uuid
          AND organization_id = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (rows.length === 0) throw new NotFoundException("Customer payment not found");
      if (rows[0].status === "REVERSED") {
        throw new ConflictException("Customer payment is already reversed");
      }

      const allocs = await tx.customerPaymentAllocation.findMany({
        where: { paymentId, organizationId },
      });

      for (const a of allocs) {
        const invRows = await tx.$queryRaw<
          Array<{ id: string; total_amount: Prisma.Decimal; paid_amount: Prisma.Decimal }>
        >`
          SELECT id, total_amount, paid_amount
          FROM invoices
          WHERE id = ${a.invoiceId}::uuid
            AND organization_id = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (invRows.length > 0) {
          const nextPaid = Prisma.Decimal.max(
            new Prisma.Decimal(0),
            new Prisma.Decimal(invRows[0].paid_amount).minus(a.allocatedAmount)
          );
          await tx.invoice.update({
            where: { id: a.invoiceId },
            data: {
              paidAmount: nextPaid,
              status: nextPaid.eq(0) ? "ISSUED" : "PARTIAL",
              version: { increment: 1 },
            },
          });
        }
      }

      const updated = await tx.customerPayment.update({
        where: { id: paymentId },
        data: {
          status: "REVERSED",
          reversedAt: new Date(),
          reversedById: userId,
          reversalReason: reason.trim(),
          version: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.customer_payment.reversed",
          resource: "customer_payments",
          resourceId: paymentId,
          metadata: { reason: reason.trim() },
        },
      });

      return updated;
    });
  }

  async getCustomerLedgerAndAgeing(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [customers, invoices, payments, returns] = await Promise.all([
        tx.businessParty.findMany({
          where: { organizationId, isCustomer: true, isActive: true },
          orderBy: { name: "asc" },
        }),
        tx.invoice.findMany({
          where: { organizationId, status: { not: "CANCELLED" }, customerId: { not: null } },
          select: {
            id: true,
            customerId: true,
            totalAmount: true,
            paidAmount: true,
            createdAt: true,
          },
        }),
        tx.customerPayment.findMany({
          where: { organizationId, status: "POSTED" },
          select: {
            customerId: true,
            amountReceived: true,
            unallocatedAdvance: true,
          },
        }),
        tx.salesReturn.findMany({
          where: { organizationId },
          select: { customerId: true, totalCreditAmount: true },
        }),
      ]);

      const nowMs = Date.now();
      const dayMs = 86_400_000;

      const ledgers = customers.map((c) => {
        const custInvs = invoices.filter((i) => i.customerId === c.id);
        const custPays = payments.filter((p) => p.customerId === c.id);
        const custRets = returns.filter((r) => r.customerId === c.id);

        const totalInvoiced = custInvs.reduce(
          (s, i) => s.plus(i.totalAmount),
          new Prisma.Decimal(0)
        );
        const totalPayments = custPays.reduce(
          (s, p) => s.plus(p.amountReceived),
          new Prisma.Decimal(0)
        );
        const availableAdvance = custPays.reduce(
          (s, p) => s.plus(p.unallocatedAdvance),
          new Prisma.Decimal(0)
        );
        const totalCredits = custRets.reduce(
          (s, r) => s.plus(r.totalCreditAmount),
          new Prisma.Decimal(0)
        );

        const outstanding = new Prisma.Decimal(c.openingBalance)
          .plus(totalInvoiced)
          .minus(totalPayments)
          .minus(totalCredits);

        let currentBucket = new Prisma.Decimal(0);
        let overdue1To30 = new Prisma.Decimal(0);
        let overdue31To60 = new Prisma.Decimal(0);
        let overdue61To90 = new Prisma.Decimal(0);
        let overdue90Plus = new Prisma.Decimal(0);

        for (const inv of custInvs) {
          const open = new Prisma.Decimal(inv.totalAmount).minus(inv.paidAmount);
          if (open.lte(0)) continue;
          const dueMs = inv.createdAt.getTime() + c.paymentTermsDays * dayMs;
          const overdueDays = Math.floor((nowMs - dueMs) / dayMs);
          if (overdueDays <= 0) {
            currentBucket = currentBucket.plus(open);
          } else if (overdueDays <= 30) {
            overdue1To30 = overdue1To30.plus(open);
          } else if (overdueDays <= 60) {
            overdue31To60 = overdue31To60.plus(open);
          } else if (overdueDays <= 90) {
            overdue61To90 = overdue61To90.plus(open);
          } else {
            overdue90Plus = overdue90Plus.plus(open);
          }
        }

        const totalOverdue = overdue1To30
          .plus(overdue31To60)
          .plus(overdue61To90)
          .plus(overdue90Plus);

        return {
          customerId: c.id,
          code: c.code,
          name: c.name,
          creditLimit: new Prisma.Decimal(c.creditLimit).toFixed(2),
          paymentTermsDays: c.paymentTermsDays,
          openingBalance: new Prisma.Decimal(c.openingBalance).toFixed(2),
          totalInvoiced: totalInvoiced.toFixed(2),
          totalPayments: totalPayments.toFixed(2),
          totalCreditNotes: totalCredits.toFixed(2),
          availableAdvance: availableAdvance.toFixed(2),
          outstandingBalance: outstanding.toFixed(2),
          overdueAmount: totalOverdue.toFixed(2),
          ageing: {
            current: currentBucket.toFixed(2),
            days1To30: overdue1To30.toFixed(2),
            days31To60: overdue31To60.toFixed(2),
            days61To90: overdue61To90.toFixed(2),
            days90Plus: overdue90Plus.toFixed(2),
          },
        };
      });

      return {
        totals: {
          totalOutstandingRs: ledgers
            .reduce((s, l) => s.plus(l.outstandingBalance), new Prisma.Decimal(0))
            .toFixed(2),
          totalOverdueRs: ledgers
            .reduce((s, l) => s.plus(l.overdueAmount), new Prisma.Decimal(0))
            .toFixed(2),
          totalAdvancesRs: ledgers
            .reduce((s, l) => s.plus(l.availableAdvance), new Prisma.Decimal(0))
            .toFixed(2),
        },
        ledgers,
      };
    });
  }

  async listExpensesOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [customCats, expenses] = await Promise.all([
        tx.crusherExpenseCategory.findMany({
          where: { organizationId, isActive: true },
          orderBy: { name: "asc" },
        }),
        tx.expense.findMany({
          where: { organizationId },
          include: {
            crusherPlant: { select: { code: true, name: true } },
          },
          orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
          take: 150,
        }),
      ]);

      const approved = expenses.filter((e) => e.approvalStatus === "APPROVED");
      const bucketTotals = {
        DIRECT_PRODUCTION: approved
          .filter((e) => e.costBucket === "DIRECT_PRODUCTION")
          .reduce((s, e) => s.plus(e.amount), new Prisma.Decimal(0))
          .toFixed(2),
        TRANSPORTATION: approved
          .filter((e) => e.costBucket === "TRANSPORTATION")
          .reduce((s, e) => s.plus(e.amount), new Prisma.Decimal(0))
          .toFixed(2),
        INVENTORY_ACQUISITION: approved
          .filter((e) => e.costBucket === "INVENTORY_ACQUISITION")
          .reduce((s, e) => s.plus(e.amount), new Prisma.Decimal(0))
          .toFixed(2),
        OVERHEAD: approved
          .filter((e) => e.costBucket === "OVERHEAD")
          .reduce((s, e) => s.plus(e.amount), new Prisma.Decimal(0))
          .toFixed(2),
      };

      return {
        builtinCategories: BUILTIN_EXPENSE_CATEGORIES,
        customCategories: customCats,
        bucketTotals,
        expenses,
      };
    });
  }

  async createExpenseCategory(
    organizationId: string,
    input: { code: string; name: string; defaultCostBucket?: string }
  ) {
    const code = input.code.trim().toUpperCase();
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const dup = await tx.crusherExpenseCategory.findUnique({
        where: { organizationId_code: { organizationId, code } },
        select: { id: true },
      });
      if (dup) throw new ConflictException(`Expense category ${code} already exists`);
      return tx.crusherExpenseCategory.create({
        data: {
          organizationId,
          code,
          name: input.name.trim(),
          defaultCostBucket: input.defaultCostBucket || "OVERHEAD",
        },
      });
    });
  }

  async recordCrusherExpense(
    organizationId: string,
    userId: string,
    input: {
      crusherPlantId?: string;
      categoryCode: string;
      categoryName?: string;
      description: string;
      amount: string;
      taxAmount?: string;
      paidAmount?: string;
      paymentMethod?: string;
      expenseDate: string;
      costBucket?: string;
      isRecurring?: boolean;
      recurrenceFreq?: string;
      nextDueDate?: string;
      requireApproval?: boolean;
      sourceModule?: string;
      sourceRecordId?: string;
      metadata?: Record<string, unknown>;
    }
  ) {
    const catCode = input.categoryCode.trim().toUpperCase();

    // Prevent double-counting Fuel purchases as independent expenses (Section 8.1)
    if (catCode === "FUEL_CHARGES" && input.sourceModule !== "FUEL_MODULE") {
      throw new BadRequestException(
        "Fuel purchases and consumption must be recorded in the Fuel Management module to prevent double-counting"
      );
    }

    const amount = dec(input.amount).toDecimalPlaces(2);
    if (amount.lte(0)) {
      throw new BadRequestException("Expense amount must be positive");
    }
    const taxAmt = dec(input.taxAmount).toDecimalPlaces(2);
    const totalAmt = amount.plus(taxAmt).toDecimalPlaces(2);
    const paidAmt =
      input.paidAmount !== undefined && input.paidAmount !== ""
        ? dec(input.paidAmount).toDecimalPlaces(2)
        : totalAmt;

    // Auto-calculate electricity units if meter readings supplied
    const meta = { ...(input.metadata ?? {}) };
    if (
      catCode === "ELECTRICITY_BILL" &&
      meta.previousReading !== undefined &&
      meta.currentReading !== undefined
    ) {
      const prev = Number(meta.previousReading);
      const curr = Number(meta.currentReading);
      if (curr < prev) {
        throw new BadRequestException(
          "Current electricity meter reading cannot be less than previous reading"
        );
      }
      meta.unitsConsumed = Number((curr - prev).toFixed(2));
    }

    const builtinMatch = BUILTIN_EXPENSE_CATEGORIES.find((c) => c.code === catCode);
    const categoryLabel = input.categoryName?.trim() || builtinMatch?.name || catCode;
    const costBucket =
      input.costBucket || builtinMatch?.defaultCostBucket || "OVERHEAD";

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (input.sourceModule && input.sourceRecordId) {
        const dup = await tx.expense.findUnique({
          where: {
            organizationId_sourceModule_sourceRecordId: {
              organizationId,
              sourceModule: input.sourceModule,
              sourceRecordId: input.sourceRecordId,
            },
          },
        });
        if (dup) {
          throw new ConflictException(
            `Expense already linked for ${input.sourceModule}:${input.sourceRecordId}`
          );
        }
      }

      const expenseNumber = `EXP-${Date.now().toString().slice(-6)}-${Math.floor(
        10 + Math.random() * 89
      )}`;

      const created = await tx.expense.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          expenseNumber,
          categoryCode: catCode,
          category: categoryLabel,
          description: input.description.trim(),
          amount: totalAmt,
          taxAmount: taxAmt,
          paidAmount: paidAmt,
          paymentMethod: input.paymentMethod || "BANK_TRANSFER",
          paymentStatus: paidAmt.gte(totalAmt)
            ? "PAID"
            : paidAmt.gt(0)
            ? "PARTIAL"
            : "UNPAID",
          approvalStatus: input.requireApproval ? "PENDING_APPROVAL" : "APPROVED",
          expenseDate: new Date(input.expenseDate),
          departmentCode: "CRUSHER",
          costBucket,
          isRecurring: Boolean(input.isRecurring),
          recurrenceFreq: input.recurrenceFreq || null,
          nextDueDate: input.nextDueDate ? new Date(input.nextDueDate) : null,
          metadata: meta as Prisma.InputJsonValue,
          sourceModule: input.sourceModule || null,
          sourceRecordId: input.sourceRecordId || null,
          recordedById: userId,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.expense.recorded",
          resource: "expenses",
          resourceId: created.id,
          metadata: {
            expenseNumber,
            categoryCode: catCode,
            amount: totalAmt.toFixed(2),
            costBucket,
          },
        },
      });

      return created;
    });
  }

  async decideExpenseApproval(
    organizationId: string,
    userId: string,
    expenseId: string,
    decision: "APPROVED" | "REJECTED"
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const exp = await tx.expense.findFirst({
        where: { id: expenseId, organizationId },
      });
      if (!exp) throw new NotFoundException("Expense not found");
      if (exp.approvalStatus !== "PENDING_APPROVAL") {
        throw new ConflictException(`Expense already decided (${exp.approvalStatus})`);
      }

      const updated = await tx.expense.update({
        where: { id: expenseId },
        data: {
          approvalStatus: decision,
          approvedById: userId,
          approvedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.expense.decided",
          resource: "expenses",
          resourceId: expenseId,
          metadata: { decision },
        },
      });

      return updated;
    });
  }

  async getCostAnalysisAndProfitability(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [
        sourcing,
        batches,
        trips,
        fuelPurchases,
        fuelIssues,
        expenses,
        dispatches,
        invoices,
        returns,
        balances,
      ] = await Promise.all([
        tx.sourcingRecord.findMany({
          where: { organizationId, status: { not: "CANCELLED" } },
          include: { source: { select: { name: true } } },
        }),
        tx.crusherProductionBatch.findMany({
          where: { organizationId, status: "INVENTORY_POSTED" },
          include: {
            outputs: { include: { material: { select: { code: true, name: true } } } },
          },
        }),
        tx.vehicleTrip.findMany({
          where: { organizationId, status: { not: "CANCELLED" } },
        }),
        tx.fuelPurchase.findMany({ where: { organizationId } }),
        tx.fuelIssue.findMany({
          where: { organizationId },
          include: {
            vehicle: { select: { registrationNo: true } },
            machinery: { select: { code: true, name: true } },
          },
        }),
        tx.expense.findMany({
          where: { organizationId, approvalStatus: "APPROVED" },
        }),
        tx.salesDispatch.findMany({
          where: { organizationId, status: { not: "CANCELLED" } },
          include: {
            customer: { select: { code: true, name: true } },
            items: { include: { material: { select: { code: true, name: true } } } },
          },
        }),
        tx.invoice.findMany({
          where: {
            organizationId,
            status: { not: "CANCELLED" },
            customerId: { not: null },
          },
          select: { subtotal: true, transportCharges: true, royaltyCharges: true, totalAmount: true, paidAmount: true },
        }),
        tx.salesReturn.findMany({
          where: { organizationId },
          select: { returnValue: true, totalCreditAmount: true },
        }),
        tx.inventoryBalance.findMany({
          where: { organizationId },
          include: {
            material: {
              select: { classification: true, defaultPurchaseRate: true, defaultSellingRate: true },
            },
          },
        }),
      ]);

      // 1. Acquisition cost from SourcingRecord (external purchases + own-source extraction/royalty)
      const acquisitionCost = sourcing.reduce(
        (s, r) => s.plus(r.totalAcquisitionCost),
        new Prisma.Decimal(0)
      );

      // 2. Production conversion cost (excluding rawMaterialCost already captured in acquisition, so zero double-count!)
      const productionConversionCost = batches.reduce(
        (s, b) =>
          s.plus(b.labourCost).plus(b.utilityFuelCost).plus(b.machineryMaintCost),
        new Prisma.Decimal(0)
      );
      const productionRawConsumedCost = batches.reduce(
        (s, b) => s.plus(b.rawMaterialCost),
        new Prisma.Decimal(0)
      );

      // 3. Transportation trip charges + fuel issued on trips + linked vehicle maintenance (single source)
      const tripDirectCharges = trips.reduce(
        (s, t) =>
          s
            .plus(t.loadingCharges)
            .plus(t.unloadingCharges)
            .plus(t.tollCharges)
            .plus(t.driverExpenses)
            .plus(t.vehicleRentalCost)
            .plus(t.otherExpenses),
        new Prisma.Decimal(0)
      );
      const totalFuelSpend = fuelPurchases.reduce(
        (s, p) => s.plus(p.totalCost),
        new Prisma.Decimal(0)
      );
      const totalFuelConsumedEst = fuelIssues.reduce(
        (s, i) => s.plus(i.estimatedCost),
        new Prisma.Decimal(0)
      );

      // General overheads & maintenance without double-counting FuelModule
      const nonFuelApprovedExpenses = expenses.filter(
        (e) => e.categoryCode !== "FUEL_CHARGES"
      );
      const generalOverheads = nonFuelApprovedExpenses
        .filter((e) => e.costBucket === "OVERHEAD")
        .reduce((s, e) => s.plus(e.amount), new Prisma.Decimal(0));
      const directMaintAndTransportExp = nonFuelApprovedExpenses
        .filter((e) => e.costBucket !== "OVERHEAD")
        .reduce((s, e) => s.plus(e.amount), new Prisma.Decimal(0));

      // Closing inventory value (so unsold purchases aren't treated as COGS)
      const closingInventoryValue = balances.reduce((s, b) => {
        const rate =
          b.material.classification === "FINISHED_GOOD"
            ? new Prisma.Decimal(b.material.defaultSellingRate)
            : new Prisma.Decimal(b.material.defaultPurchaseRate);
        return s.plus(new Prisma.Decimal(b.quantityOnHand).mul(rate));
      }, new Prisma.Decimal(0));

      // Revenue (Invoiced net of sales returns + unbilled dispatch value clearly separated)
      const invoicedNetRevenue = invoices.reduce(
        (s, i) => s.plus(i.subtotal).plus(i.transportCharges).plus(i.royaltyCharges),
        new Prisma.Decimal(0)
      );
      const salesReturnsValue = returns.reduce(
        (s, r) => s.plus(r.returnValue),
        new Prisma.Decimal(0)
      );
      const unbilledDispatchRevenue = dispatches
        .filter((d) => !d.invoicedFlag)
        .reduce(
          (s, d) =>
            s
              .plus(
                d.items.reduce((ls, it) => ls.plus(it.lineAmount), new Prisma.Decimal(0))
              )
              .plus(d.transportCharges),
          new Prisma.Decimal(0)
        );

      const totalRecognizedSales = invoicedNetRevenue.minus(salesReturnsValue);
      const estOperatingCost = productionRawConsumedCost
        .plus(productionConversionCost)
        .plus(tripDirectCharges)
        .plus(totalFuelConsumedEst)
        .plus(directMaintAndTransportExp)
        .plus(generalOverheads);
      const estOperatingProfit = totalRecognizedSales
        .plus(unbilledDispatchRevenue)
        .minus(estOperatingCost);

      // Product-wise sales & cost unit margin
      const prodUnitCostMap = new Map<string, { totalCost: number; totalQty: number }>();
      for (const b of batches) {
        for (const o of b.outputs) {
          const cur = prodUnitCostMap.get(o.material.code) ?? { totalCost: 0, totalQty: 0 };
          cur.totalCost += Number(o.allocatedTotalCost);
          cur.totalQty += Number(o.quantityProduced);
          prodUnitCostMap.set(o.material.code, cur);
        }
      }

      const productProfitMap = new Map<
        string,
        { code: string; name: string; soldQty: number; revenueRs: number; estCostRs: number }
      >();
      for (const d of dispatches) {
        for (const it of d.items) {
          const cur = productProfitMap.get(it.material.code) ?? {
            code: it.material.code,
            name: it.material.name,
            soldQty: 0,
            revenueRs: 0,
            estCostRs: 0,
          };
          const qty = Number(it.dispatchedQty);
          const avgCost = prodUnitCostMap.get(it.material.code);
          const unitCost =
            avgCost && avgCost.totalQty > 0 ? avgCost.totalCost / avgCost.totalQty : 0;
          cur.soldQty += qty;
          cur.revenueRs += Number(it.lineAmount);
          cur.estCostRs += qty * unitCost;
          productProfitMap.set(it.material.code, cur);
        }
      }

      // Customer-wise profitability
      const custProfitMap = new Map<
        string,
        { code: string; name: string; dispatches: number; revenueRs: number }
      >();
      for (const d of dispatches) {
        const cur = custProfitMap.get(d.customer.code) ?? {
          code: d.customer.code,
          name: d.customer.name,
          dispatches: 0,
          revenueRs: 0,
        };
        cur.dispatches += 1;
        cur.revenueRs += d.items.reduce((s, i) => s + Number(i.lineAmount), 0);
        custProfitMap.set(d.customer.code, cur);
      }

      return {
        summary: {
          note: "Estimated operational profitability (excludes unsold inventory from COGS; avoids double-counting fuel and module-linked expenses)",
          acquisitionSpendRs: acquisitionCost.toFixed(2),
          productionRawConsumedRs: productionRawConsumedCost.toFixed(2),
          productionConversionRs: productionConversionCost.toFixed(2),
          tripDirectChargesRs: tripDirectCharges.toFixed(2),
          fuelPurchasedRs: totalFuelSpend.toFixed(2),
          fuelConsumedEstRs: totalFuelConsumedEst.toFixed(2),
          generalOverheadsRs: generalOverheads.toFixed(2),
          closingInventoryValuationRs: closingInventoryValue.toFixed(2),
          invoicedNetRevenueRs: totalRecognizedSales.toFixed(2),
          unbilledDispatchRevenueRs: unbilledDispatchRevenue.toFixed(2),
          estimatedOperatingCostRs: estOperatingCost.toFixed(2),
          estimatedOperatingMarginRs: estOperatingProfit.toFixed(2),
        },
        productMargins: Array.from(productProfitMap.values()).map((p) => ({
          ...p,
          estMarginRs: Number((p.revenueRs - p.estCostRs).toFixed(2)),
        })),
        customerRevenue: Array.from(custProfitMap.values()),
      };
    });
  }
}
