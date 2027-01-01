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
import { parseUploadedBinaryFile } from "../documents/documents.service";
import {
  deliverWhatsappDocumentOrText,
  formatInrPlain,
} from "../common/whatsapp.util";
import {
  type OpeningBalanceMode,
  type PastImportType,
  resolveOrCreatePartyInTx,
  resolveOrCreateTaxConfigInTx,
  validateAndNormalizePastImport,
} from "./past-records-import.helper";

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
      const [customers, invoices, payments, returns, gstConfigs] = await Promise.all([
        tx.businessParty.findMany({
          where: { organizationId, isCustomer: true, isActive: true },
          orderBy: { name: "asc" },
        }),
        tx.invoice.findMany({
          where: { organizationId, status: { not: "CANCELLED" }, customerId: { not: null } },
          select: {
            id: true,
            customerId: true,
            subtotal: true,
            discountAmount: true,
            transportCharges: true,
            royaltyCharges: true,
            taxAmount: true,
            totalAmount: true,
            paidAmount: true,
            createdAt: true,
            taxConfig: { select: { code: true, name: true, ratePercent: true } },
          },
        }),
        tx.customerPayment.findMany({
          where: { organizationId, status: "POSTED" },
          select: {
            customerId: true,
            amountReceived: true,
            unallocatedAdvance: true,
            paymentMethod: true,
            paymentDate: true,
          },
        }),
        tx.salesReturn.findMany({
          where: { organizationId },
          select: { customerId: true, totalCreditAmount: true, createdAt: true },
        }),
        tx.configSetting?.findMany
          ? tx.configSetting.findMany({
              where: { organizationId, category: "CUSTOMER_GST" },
              select: { key: true, value: true },
            })
          : Promise.resolve([]),
      ]);

      const gstConfigMap = new Map<string, string>();
      for (const cfg of gstConfigs) {
        const val = cfg.value as { taxPercent?: string | number } | null;
        if (val?.taxPercent !== undefined) {
          gstConfigMap.set(cfg.key, String(val.taxPercent));
        }
      }

      const nowMs = Date.now();
      const dayMs = 86_400_000;

      const ledgers = customers.map((c) => {
        const custInvs = invoices.filter((i) => i.customerId === c.id);
        const custPays = payments.filter((p) => p.customerId === c.id);
        const custRets = returns.filter((r) => r.customerId === c.id);

        const totalTaxable = custInvs.reduce(
          (s, i) =>
            s
              .plus(i.subtotal ?? i.totalAmount ?? 0)
              .minus(i.discountAmount ?? 0)
              .plus(i.transportCharges ?? 0)
              .plus(i.royaltyCharges ?? 0),
          new Prisma.Decimal(0)
        );
        const totalGst = custInvs.reduce(
          (s, i) => s.plus(i.taxAmount ?? 0),
          new Prisma.Decimal(0)
        );
        const totalInvoiced = custInvs.reduce(
          (s, i) => s.plus(i.totalAmount ?? 0),
          new Prisma.Decimal(0)
        );
        const cashPaid = custPays
          .filter((p) => p.paymentMethod === "CASH")
          .reduce((s, p) => s.plus(p.amountReceived ?? 0), new Prisma.Decimal(0));
        const bankPaid = custPays
          .filter((p) => p.paymentMethod !== "CASH")
          .reduce((s, p) => s.plus(p.amountReceived ?? 0), new Prisma.Decimal(0));
        const totalPayments = cashPaid.plus(bankPaid);
        const availableAdvance = custPays.reduce(
          (s, p) => s.plus(p.unallocatedAdvance ?? 0),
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

        const allDates = [
          ...custInvs.map((i) => i.createdAt?.toISOString().slice(0, 10)),
          ...custPays.map((p) => p.paymentDate?.toISOString().slice(0, 10)),
          ...custRets.map((r) => r.createdAt?.toISOString().slice(0, 10)),
        ]
          .filter((d): d is string => Boolean(d))
          .sort();
        const latestTaxInv = [...custInvs]
          .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0))
          .find((i) => i.taxConfig && Number(i.taxConfig.ratePercent) > 0);
        const defaultTaxPercent =
          gstConfigMap.get(c.id) ??
          (latestTaxInv ? Number(latestTaxInv.taxConfig!.ratePercent).toFixed(0) : "0");

        return {
          customerId: c.id,
          code: c.code,
          name: c.name,
          businessName: c.businessName,
          phone: c.phone,
          gstin: c.gstin,
          billingAddress: c.billingAddress,
          defaultTaxPercent,
          creditLimit: new Prisma.Decimal(c.creditLimit).toFixed(2),
          paymentTermsDays: c.paymentTermsDays,
          openingBalance: new Prisma.Decimal(c.openingBalance).toFixed(2),
          totalTaxable: totalTaxable.toFixed(2),
          totalGst: totalGst.toFixed(2),
          totalInvoiced: totalInvoiced.toFixed(2),
          cashPaid: cashPaid.toFixed(2),
          bankPaid: bankPaid.toFixed(2),
          totalPayments: totalPayments.toFixed(2),
          totalCreditNotes: totalCredits.toFixed(2),
          availableAdvance: availableAdvance.toFixed(2),
          outstandingBalance: outstanding.toFixed(2),
          overdueAmount: totalOverdue.toFixed(2),
          invoicesCount: custInvs.length,
          lastActivityDate: allDates.length > 0 ? allDates[allDates.length - 1] : null,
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
          totalInvoicedRs: ledgers
            .reduce((s, l) => s.plus(l.totalInvoiced), new Prisma.Decimal(0))
            .toFixed(2),
          totalTaxableRs: ledgers
            .reduce((s, l) => s.plus(l.totalTaxable), new Prisma.Decimal(0))
            .toFixed(2),
          totalGstRs: ledgers
            .reduce((s, l) => s.plus(l.totalGst), new Prisma.Decimal(0))
            .toFixed(2),
          totalCashPaidRs: ledgers
            .reduce((s, l) => s.plus(l.cashPaid), new Prisma.Decimal(0))
            .toFixed(2),
          totalBankPaidRs: ledgers
            .reduce((s, l) => s.plus(l.bankPaid), new Prisma.Decimal(0))
            .toFixed(2),
        },
        ledgers,
      };
    });
  }

  async getCustomerStatement(
    organizationId: string,
    customerId: string,
    filters?: { dateFrom?: string; dateTo?: string }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [customer, firm, gstCfg, invoices, payments, returns] = await Promise.all([
        tx.businessParty.findFirst({
          where: { id: customerId, organizationId, isCustomer: true },
        }),
        tx.firmProfile?.findFirst
          ? tx.firmProfile.findFirst({ where: { organizationId } })
          : Promise.resolve(null),
        tx.configSetting?.findUnique
          ? tx.configSetting.findUnique({
              where: {
                organizationId_category_key: {
                  organizationId,
                  category: "CUSTOMER_GST",
                  key: customerId,
                },
              },
            })
          : Promise.resolve(null),
        tx.invoice.findMany({
          where: { organizationId, customerId, status: { not: "CANCELLED" } },
          include: {
            taxConfig: { select: { code: true, name: true, ratePercent: true } },
            items: {
              include: {
                material: { select: { name: true, code: true } },
              },
            },
            dispatchAllocations: {
              include: {
                dispatch: {
                  select: {
                    serialNo: true,
                    dispatchNumber: true,
                    supplyChallanNo: true,
                    vehicleNumber: true,
                    dispatchDate: true,
                  },
                },
              },
            },
          },
          orderBy: { createdAt: "asc" },
        }),
        tx.customerPayment.findMany({
          where: { organizationId, customerId, status: "POSTED" },
          orderBy: [{ paymentDate: "asc" }, { createdAt: "asc" }],
        }),
        tx.salesReturn.findMany({
          where: { organizationId, customerId },
          orderBy: { createdAt: "asc" },
        }),
      ]);

      if (!customer) {
        throw new NotFoundException("Customer not found");
      }

      const dateFrom = filters?.dateFrom?.trim() || "";
      const dateTo = filters?.dateTo?.trim() || "";
      const isBeforeFrom = (dtStr: string) => Boolean(dateFrom && dtStr < dateFrom);
      const isInRange = (dtStr: string) => {
        if (dateFrom && dtStr < dateFrom) return false;
        if (dateTo && dtStr > dateTo) return false;
        return true;
      };

      type RawTxn = {
        sortKey: string;
        date: string;
        drCr: "Cr" | "Dr";
        particulars: string;
        detail: string;
        vchType: "Sales" | "Receipt" | "Credit Note";
        vchNo: string;
        paymentMethod: string | null;
        taxPercent: string;
        taxableAmount: Prisma.Decimal;
        gstAmount: Prisma.Decimal;
        debit: Prisma.Decimal;
        credit: Prisma.Decimal;
      };

      const allTxns: RawTxn[] = [];

      for (const inv of invoices) {
        const dispatchDate = inv.dispatchAllocations[0]?.dispatch?.dispatchDate;
        const txnDate = (dispatchDate ?? inv.createdAt).toISOString().slice(0, 10);
        const taxPctNum = inv.taxConfig
          ? Number(inv.taxConfig.ratePercent)
          : Number(inv.taxAmount) > 0 && Number(inv.subtotal) > 0
          ? Math.round((Number(inv.taxAmount) * 100) / Number(inv.subtotal))
          : 0;
        const taxableAmt = new Prisma.Decimal(inv.subtotal)
          .minus(inv.discountAmount ?? 0)
          .plus(inv.transportCharges ?? 0)
          .plus(inv.royaltyCharges ?? 0);
        const gstAmt = new Prisma.Decimal(inv.taxAmount ?? 0);
        const totalAmt = new Prisma.Decimal(inv.totalAmount);

        const dsp = inv.dispatchAllocations[0]?.dispatch;
        const matSummary = inv.items
          .map((it) => `${it.material?.name ?? it.description} (${Number(it.quantity)} ${it.unitCode})`)
          .join(", ");
        const vehText = dsp?.vehicleNumber || inv.vehicleNumbers || "";
        const slText = dsp?.serialNo ? `Sl.No ${dsp.serialNo}` : "";

        allTxns.push({
          sortKey: `${txnDate}_1_${inv.createdAt.toISOString()}`,
          date: txnDate,
          drCr: "Cr",
          particulars:
            taxPctNum > 0
              ? `SALE GST ${taxPctNum}%`
              : "SALES (BILL OF SUPPLY)",
          detail: [slText, vehText, matSummary].filter(Boolean).join(" • "),
          vchType: "Sales",
          vchNo: inv.invoiceNumber,
          paymentMethod: null,
          taxPercent: String(taxPctNum),
          taxableAmount: taxableAmt,
          gstAmount: gstAmt,
          debit: totalAmt,
          credit: new Prisma.Decimal(0),
        });
      }

      for (const pay of payments) {
        const dt = pay.paymentDate.toISOString().slice(0, 10);
        const acctLabel =
          pay.paymentMethod === "CASH"
            ? "CASH IN HAND"
            : `${pay.accountName || pay.paymentMethod.replace(/_/g, " ")}${
                pay.transactionRef ? ` (${pay.transactionRef})` : ""
              }`;
        allTxns.push({
          sortKey: `${dt}_2_${pay.createdAt.toISOString()}`,
          date: dt,
          drCr: "Dr",
          particulars: acctLabel,
          detail: pay.remarks || pay.paymentMethod.replace(/_/g, " "),
          vchType: "Receipt",
          vchNo: pay.paymentNumber,
          paymentMethod: pay.paymentMethod,
          taxPercent: "0",
          taxableAmount: new Prisma.Decimal(0),
          gstAmount: new Prisma.Decimal(0),
          debit: new Prisma.Decimal(0),
          credit: new Prisma.Decimal(pay.amountReceived),
        });
      }

      for (const ret of returns) {
        const dt = ret.createdAt.toISOString().slice(0, 10);
        allTxns.push({
          sortKey: `${dt}_3_${ret.createdAt.toISOString()}`,
          date: dt,
          drCr: "Dr",
          particulars: `SALES RETURN (${ret.returnNumber})`,
          detail: ret.reason || "",
          vchType: "Credit Note",
          vchNo: ret.returnNumber,
          paymentMethod: null,
          taxPercent: "0",
          taxableAmount: new Prisma.Decimal(0),
          gstAmount: new Prisma.Decimal(0),
          debit: new Prisma.Decimal(0),
          credit: new Prisma.Decimal(ret.totalCreditAmount),
        });
      }

      allTxns.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

      let openingBalance = new Prisma.Decimal(customer.openingBalance);
      for (const t of allTxns) {
        if (isBeforeFrom(t.date)) {
          openingBalance = openingBalance.plus(t.debit).minus(t.credit);
        }
      }

      const periodTxns = allTxns.filter((t) => isInRange(t.date));
      let running = openingBalance;

      let periodDebitSales = new Prisma.Decimal(0);
      let periodTaxable = new Prisma.Decimal(0);
      let periodGst = new Prisma.Decimal(0);
      let periodCreditTotal = new Prisma.Decimal(0);
      let periodCashPaid = new Prisma.Decimal(0);
      let periodBankPaid = new Prisma.Decimal(0);
      let periodReturns = new Prisma.Decimal(0);

      const gstBuckets = new Map<
        string,
        {
          taxPercent: string;
          invoiceCount: number;
          taxableRs: Prisma.Decimal;
          totalGstRs: Prisma.Decimal;
          totalBilledRs: Prisma.Decimal;
        }
      >();

      const entries = periodTxns.map((t) => {
        running = running.plus(t.debit).minus(t.credit);
        if (t.vchType === "Sales") {
          periodDebitSales = periodDebitSales.plus(t.debit);
          periodTaxable = periodTaxable.plus(t.taxableAmount);
          periodGst = periodGst.plus(t.gstAmount);

          const cur = gstBuckets.get(t.taxPercent) ?? {
            taxPercent: t.taxPercent,
            invoiceCount: 0,
            taxableRs: new Prisma.Decimal(0),
            totalGstRs: new Prisma.Decimal(0),
            totalBilledRs: new Prisma.Decimal(0),
          };
          cur.invoiceCount += 1;
          cur.taxableRs = cur.taxableRs.plus(t.taxableAmount);
          cur.totalGstRs = cur.totalGstRs.plus(t.gstAmount);
          cur.totalBilledRs = cur.totalBilledRs.plus(t.debit);
          gstBuckets.set(t.taxPercent, cur);
        } else if (t.vchType === "Receipt") {
          periodCreditTotal = periodCreditTotal.plus(t.credit);
          if (t.paymentMethod === "CASH") {
            periodCashPaid = periodCashPaid.plus(t.credit);
          } else {
            periodBankPaid = periodBankPaid.plus(t.credit);
          }
        } else {
          periodCreditTotal = periodCreditTotal.plus(t.credit);
          periodReturns = periodReturns.plus(t.credit);
        }

        return {
          date: t.date,
          drCr: t.drCr,
          particulars: t.particulars,
          detail: t.detail,
          vchType: t.vchType,
          vchNo: t.vchNo,
          paymentMethod: t.paymentMethod,
          taxPercent: t.taxPercent,
          taxableAmount: t.taxableAmount.toFixed(2),
          gstAmount: t.gstAmount.toFixed(2),
          debit: t.debit.toFixed(2),
          credit: t.credit.toFixed(2),
          runningBalance: running.abs().toFixed(2),
          runningDrCr: running.gte(0) ? "Dr" : "Cr",
        };
      });

      const openingDebitSide = openingBalance.gte(0) ? openingBalance : new Prisma.Decimal(0);
      const openingCreditSide = openingBalance.lt(0) ? openingBalance.abs() : new Prisma.Decimal(0);
      const totalDebitSide = openingDebitSide.plus(periodDebitSales);
      const totalCreditSide = openingCreditSide.plus(periodCreditTotal);
      const closingBalance = running;

      const gstCfgVal = gstCfg?.value as { taxPercent?: string | number } | null;

      return {
        firm: {
          firmName: firm?.firmName || "JB STONE CRUSHER",
          address: firm?.address || "Dipa, Dist. Lower Siang (Arunachal Pradesh)",
          contactPhones: firm?.contactPhones || "7002435921, 8822885116",
          gstin: firm?.gstin || null,
          email: firm?.email || null,
        },
        customer: {
          id: customer.id,
          code: customer.code,
          name: customer.name,
          businessName: customer.businessName,
          phone: customer.phone,
          email: customer.email,
          billingAddress: customer.billingAddress,
          gstin: customer.gstin,
          pan: customer.pan,
          defaultTaxPercent:
            gstCfgVal?.taxPercent !== undefined ? String(gstCfgVal.taxPercent) : "0",
          creditLimit: new Prisma.Decimal(customer.creditLimit).toFixed(2),
          paymentTermsDays: customer.paymentTermsDays,
        },
        period: {
          dateFrom: dateFrom || null,
          dateTo: dateTo || null,
        },
        summary: {
          openingBalance: openingBalance.abs().toFixed(2),
          openingDrCr: openingBalance.gte(0) ? "Dr" : "Cr",
          periodDebitSales: periodDebitSales.toFixed(2),
          periodTaxable: periodTaxable.toFixed(2),
          periodGst: periodGst.toFixed(2),
          periodCreditTotal: periodCreditTotal.toFixed(2),
          periodCashPaid: periodCashPaid.toFixed(2),
          periodBankPaid: periodBankPaid.toFixed(2),
          periodReturns: periodReturns.toFixed(2),
          totalDebitSide: totalDebitSide.toFixed(2),
          totalCreditSide: totalCreditSide.toFixed(2),
          closingBalance: closingBalance.abs().toFixed(2),
          closingDrCr: closingBalance.gte(0) ? "Dr" : "Cr",
          signedClosingBalance: closingBalance.toFixed(2),
        },
        gstSummary: Array.from(gstBuckets.values())
          .sort((a, b) => Number(a.taxPercent) - Number(b.taxPercent))
          .map((g) => ({
            taxPercent: g.taxPercent,
            invoiceCount: g.invoiceCount,
            taxableRs: g.taxableRs.toFixed(2),
            cgstRs: g.totalGstRs.div(2).toFixed(2),
            sgstRs: g.totalGstRs.div(2).toFixed(2),
            totalGstRs: g.totalGstRs.toFixed(2),
            totalBilledRs: g.totalBilledRs.toFixed(2),
          })),
        entries,
      };
    });
  }

  async searchCustomerHistoryTargets(organizationId: string, query?: string) {
    const q = (query ?? "").trim();
    const { ledgers } = await this.getCustomerLedgerAndAgeing(organizationId);
    const ledgerMap = new Map(ledgers.map((l) => [l.customerId, l]));

    if (!q) {
      return {
        matches: ledgers.slice(0, 30).map((l) => ({
          customerId: l.customerId,
          code: l.code,
          name: l.name,
          businessName: l.businessName,
          phone: l.phone,
          gstin: l.gstin,
          defaultTaxPercent: l.defaultTaxPercent,
          cashPaid: l.cashPaid,
          bankPaid: l.bankPaid,
          totalInvoiced: l.totalInvoiced,
          outstandingBalance: l.outstandingBalance,
          matchedBy: Number(l.outstandingBalance) > 0 ? "Pending Balance" : "Customer",
          matchedRef: l.code,
        })),
      };
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [dispatches, invoices] = await Promise.all([
        tx.salesDispatch.findMany({
          where: {
            organizationId,
            OR: [
              { serialNo: { contains: q, mode: "insensitive" } },
              { dispatchNumber: { contains: q, mode: "insensitive" } },
              { challanNumber: { contains: q, mode: "insensitive" } },
              { supplyChallanNo: { contains: q, mode: "insensitive" } },
              { vehicleNumber: { contains: q, mode: "insensitive" } },
            ],
          },
          select: {
            customerId: true,
            serialNo: true,
            dispatchNumber: true,
            supplyChallanNo: true,
            challanNumber: true,
            vehicleNumber: true,
          },
          take: 40,
          orderBy: { dispatchDate: "desc" },
        }),
        tx.invoice.findMany({
          where: {
            organizationId,
            customerId: { not: null },
            invoiceNumber: { contains: q, mode: "insensitive" },
          },
          select: { customerId: true, invoiceNumber: true },
          take: 40,
          orderBy: { createdAt: "desc" },
        }),
      ]);

      const matchMap = new Map<
        string,
        { matchedBy: string; matchedRef: string }
      >();
      const qLower = q.toLowerCase();

      for (const l of ledgers) {
        if (
          l.name.toLowerCase().includes(qLower) ||
          (l.businessName ?? "").toLowerCase().includes(qLower) ||
          l.code.toLowerCase().includes(qLower) ||
          (l.phone ?? "").toLowerCase().includes(qLower) ||
          (l.gstin ?? "").toLowerCase().includes(qLower)
        ) {
          matchMap.set(l.customerId, {
            matchedBy: "Customer Name / Code",
            matchedRef: l.name,
          });
        }
      }

      for (const d of dispatches) {
        if (!d.customerId || matchMap.has(d.customerId)) continue;
        const slipRef = d.serialNo
          ? `Sl.No ${d.serialNo}`
          : d.supplyChallanNo || d.dispatchNumber;
        matchMap.set(d.customerId, {
          matchedBy: "Sales Slip / Dispatch #",
          matchedRef: `${slipRef} (${d.vehicleNumber})`,
        });
      }

      for (const inv of invoices) {
        if (!inv.customerId || matchMap.has(inv.customerId)) continue;
        matchMap.set(inv.customerId, {
          matchedBy: "Invoice #",
          matchedRef: inv.invoiceNumber,
        });
      }

      const matches = Array.from(matchMap.entries())
        .map(([custId, reason]) => {
          const l = ledgerMap.get(custId);
          if (!l) return null;
          return {
            customerId: l.customerId,
            code: l.code,
            name: l.name,
            businessName: l.businessName,
            phone: l.phone,
            gstin: l.gstin,
            defaultTaxPercent: l.defaultTaxPercent,
            cashPaid: l.cashPaid,
            bankPaid: l.bankPaid,
            totalInvoiced: l.totalInvoiced,
            outstandingBalance: l.outstandingBalance,
            matchedBy: reason.matchedBy,
            matchedRef: reason.matchedRef,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      return { matches };
    });
  }

  async getFullCustomerHistory(
    organizationId: string,
    customerId: string,
    filters?: { dateFrom?: string; dateTo?: string }
  ) {
    const statement = await this.getCustomerStatement(organizationId, customerId, filters);
    const dateFrom = filters?.dateFrom?.trim() || "";
    const dateTo = filters?.dateTo?.trim() || "";

    const extra = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const dateWhereDispatch =
        dateFrom || dateTo
          ? {
              dispatchDate: {
                ...(dateFrom ? { gte: new Date(`${dateFrom}T00:00:00.000Z`) } : {}),
                ...(dateTo ? { lte: new Date(`${dateTo}T23:59:59.999Z`) } : {}),
              },
            }
          : {};
      const dateWherePayment =
        dateFrom || dateTo
          ? {
              paymentDate: {
                ...(dateFrom ? { gte: new Date(`${dateFrom}T00:00:00.000Z`) } : {}),
                ...(dateTo ? { lte: new Date(`${dateTo}T23:59:59.999Z`) } : {}),
              },
            }
          : {};

      const [dispatches, payments, returns] = await Promise.all([
        tx.salesDispatch.findMany({
          where: {
            organizationId,
            customerId,
            ...dateWhereDispatch,
          },
          include: {
            customer: { select: { id: true, code: true, name: true } },
            items: {
              include: {
                material: { select: { code: true, name: true } },
              },
            },
          },
          orderBy: [{ dispatchDate: "desc" }, { createdAt: "desc" }],
        }),
        tx.customerPayment.findMany({
          where: {
            organizationId,
            customerId,
            ...dateWherePayment,
          },
          include: {
            allocations: {
              include: {
                invoice: { select: { invoiceNumber: true, totalAmount: true } },
              },
            },
          },
          orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
        }),
        tx.salesReturn.findMany({
          where: { organizationId, customerId },
          include: {
            material: { select: { code: true, name: true } },
          },
          orderBy: { createdAt: "desc" },
        }),
      ]);

      return { dispatches, payments, returns };
    });

    return {
      ...statement,
      ...extra,
    };
  }

  async listExpensesOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [customCats, expenses, employees, settlementConfigs] = await Promise.all([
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
          take: 500,
        }),
        tx.employee?.findMany
          ? tx.employee.findMany({
              where: { organizationId, isActive: true },
              select: { id: true, employeeCode: true, fullName: true, roleTitle: true },
              orderBy: { fullName: "asc" },
            })
          : Promise.resolve([]),
        tx.configSetting?.findMany
          ? tx.configSetting.findMany({
              where: { organizationId, category: "DAILY_EXPENSE_SETTLEMENT" },
              orderBy: { createdAt: "desc" },
            })
          : Promise.resolve([]),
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

      const settlements = settlementConfigs.map((cfg) => {
        const val = (cfg.value ?? {}) as {
          personName?: string;
          employeeId?: string | null;
          direction?: "GIVEN_BY_OWNER" | "RETURNED_TO_OWNER";
          amount?: string;
          settlementDate?: string;
          paymentMethod?: string;
          remarks?: string | null;
          createdAt?: string;
        };
        return {
          id: cfg.key,
          personName: val.personName || "Staff",
          employeeId: val.employeeId || null,
          direction: val.direction || "GIVEN_BY_OWNER",
          amount: Number(val.amount || 0).toFixed(2),
          settlementDate:
            val.settlementDate || cfg.createdAt.toISOString().slice(0, 10),
          paymentMethod: val.paymentMethod || "CASH",
          remarks: val.remarks || null,
        };
      });

      // Compute person-wise spending + who owes / who has to receive from Owner
      type SpenderAcc = {
        personName: string;
        employeeId: string | null;
        isOwner: boolean;
        totalSpent: Prisma.Decimal;
        accountPayTotal: Prisma.Decimal;
        cashPayTotal: Prisma.Decimal;
        cashGivenByOwner: Prisma.Decimal;
        cashReturnedToOwner: Prisma.Decimal;
        entriesCount: number;
      };
      const spenderMap = new Map<string, SpenderAcc>();
      const ensureSpender = (
        rawName: string,
        opts?: { employeeId?: string | null; isOwner?: boolean }
      ) => {
        const clean = rawName.trim() || "Owner (JB)";
        const key = clean.toLowerCase();
        const existing = spenderMap.get(key);
        if (existing) {
          if (!existing.employeeId && opts?.employeeId) {
            existing.employeeId = opts.employeeId;
          }
          if (opts?.isOwner) existing.isOwner = true;
          return existing;
        }
        const entry: SpenderAcc = {
          personName: clean,
          employeeId: opts?.employeeId ?? null,
          isOwner: Boolean(opts?.isOwner) || /^(owner|jb)$/i.test(clean),
          totalSpent: new Prisma.Decimal(0),
          accountPayTotal: new Prisma.Decimal(0),
          cashPayTotal: new Prisma.Decimal(0),
          cashGivenByOwner: new Prisma.Decimal(0),
          cashReturnedToOwner: new Prisma.Decimal(0),
          entriesCount: 0,
        };
        spenderMap.set(key, entry);
        return entry;
      };

      for (const e of approved) {
        const meta = (e.metadata ?? {}) as Record<string, unknown>;
        const paidByType = String(meta.paidByType || "OWNER").toUpperCase();
        const paidByName =
          typeof meta.paidByName === "string" && meta.paidByName.trim()
            ? meta.paidByName.trim()
            : paidByType === "OWNER"
            ? "Owner (JB)"
            : "Staff";
        const paidByEmpId =
          typeof meta.paidByEmployeeId === "string" ? meta.paidByEmployeeId : null;
        const payMode = String(meta.payMode || e.paymentMethod || "Cash Pay");
        const isOwner = paidByType === "OWNER" || /^(owner|jb|jb \(owner\))$/i.test(paidByName);
        const acc = ensureSpender(paidByName, { employeeId: paidByEmpId, isOwner });
        const amt = new Prisma.Decimal(e.amount);
        acc.totalSpent = acc.totalSpent.plus(amt);
        acc.entriesCount += 1;
        if (/account|bank|upi|cheque/i.test(payMode)) {
          acc.accountPayTotal = acc.accountPayTotal.plus(amt);
        } else {
          acc.cashPayTotal = acc.cashPayTotal.plus(amt);
        }
      }

      for (const st of settlements) {
        const acc = ensureSpender(st.personName, { employeeId: st.employeeId });
        const amt = new Prisma.Decimal(st.amount);
        if (st.direction === "RETURNED_TO_OWNER") {
          acc.cashReturnedToOwner = acc.cashReturnedToOwner.plus(amt);
        } else {
          acc.cashGivenByOwner = acc.cashGivenByOwner.plus(amt);
        }
      }

      const spenderBalances = Array.from(spenderMap.values()).map((s) => {
        const netAdvance = s.cashGivenByOwner.minus(s.cashReturnedToOwner);
        // Positive => person paid more than cash received from owner => Owner owes person
        // Negative => owner gave more cash advance than person spent => Person owes owner
        const netBalance = s.isOwner ? new Prisma.Decimal(0) : s.totalSpent.minus(netAdvance);
        const status = s.isOwner
          ? "OWNER"
          : netBalance.gt(0)
          ? "TO_RECEIVE_FROM_OWNER"
          : netBalance.lt(0)
          ? "OWES_TO_OWNER"
          : "SETTLED";
        return {
          personName: s.personName,
          employeeId: s.employeeId,
          isOwner: s.isOwner,
          entriesCount: s.entriesCount,
          totalSpent: s.totalSpent.toFixed(2),
          accountPayTotal: s.accountPayTotal.toFixed(2),
          cashPayTotal: s.cashPayTotal.toFixed(2),
          cashGivenByOwner: s.cashGivenByOwner.toFixed(2),
          cashReturnedToOwner: s.cashReturnedToOwner.toFixed(2),
          netBalance: netBalance.abs().toFixed(2),
          signedNetBalance: netBalance.toFixed(2),
          status,
        };
      });

      const totalExpenditure = approved
        .reduce((s, e) => s.plus(e.amount), new Prisma.Decimal(0))
        .toFixed(2);
      const totalOwedToEmployees = spenderBalances
        .filter((b) => b.status === "TO_RECEIVE_FROM_OWNER")
        .reduce((s, b) => s.plus(b.netBalance), new Prisma.Decimal(0))
        .toFixed(2);
      const totalOwedByEmployees = spenderBalances
        .filter((b) => b.status === "OWES_TO_OWNER")
        .reduce((s, b) => s.plus(b.netBalance), new Prisma.Decimal(0))
        .toFixed(2);

      return {
        builtinCategories: BUILTIN_EXPENSE_CATEGORIES,
        customCategories: customCats,
        bucketTotals,
        totalExpenditure,
        totalOwedToEmployees,
        totalOwedByEmployees,
        spenderBalances,
        settlements,
        employees,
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

  async sendCustomerBalanceReminder(
    organizationId: string,
    userId: string,
    customerId: string,
    input: { phone?: string; pdfBase64?: string; fileName?: string }
  ) {
    const data = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const customer = await tx.businessParty.findFirst({
        where: { id: customerId, organizationId, isCustomer: true },
        select: { id: true, code: true, name: true, phone: true, openingBalance: true },
      });
      if (!customer) {
        throw new NotFoundException("Customer not found");
      }

      const incomingPhone = input.phone?.trim();
      let resolvedPhone = customer.phone ?? "";
      if (incomingPhone && incomingPhone !== customer.phone && tx.businessParty?.update) {
        await tx.businessParty.update({
          where: { id: customer.id },
          data: { phone: incomingPhone, version: { increment: 1 } },
        });
        resolvedPhone = incomingPhone;
      }

      const [invRows, payRows, retRows, firmSetting] = await Promise.all([
        tx.invoice.findMany({
          where: { organizationId, customerId, status: { not: "CANCELLED" } },
          select: { totalAmount: true },
        }),
        tx.customerPayment.findMany({
          where: { organizationId, customerId, status: "POSTED" },
          select: { amountReceived: true },
        }),
        tx.salesReturn.findMany({
          where: { organizationId, customerId },
          select: { totalCreditAmount: true },
        }),
        tx.configSetting?.findUnique
          ? tx.configSetting.findUnique({
              where: {
                organizationId_category_key: {
                  organizationId,
                  category: "CRUSHER_FIRM",
                  key: "HEADER",
                },
              },
            })
          : null,
      ]);

      const opening = new Prisma.Decimal(customer.openingBalance ?? 0);
      const totalInvoiced = invRows.reduce((s, i) => s.plus(i.totalAmount), new Prisma.Decimal(0));
      const totalPaid = payRows.reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0));
      const totalReturns = retRows.reduce((s, r) => s.plus(r.totalCreditAmount), new Prisma.Decimal(0));
      const outstanding = Prisma.Decimal.max(
        new Prisma.Decimal(0),
        opening.plus(totalInvoiced).minus(totalPaid).minus(totalReturns)
      ).toDecimalPlaces(2);

      return {
        customer,
        resolvedPhone,
        opening,
        totalInvoiced,
        totalPaid,
        outstanding,
        firmHeader: (firmSetting?.value as { firmName?: string; contactPhones?: string } | null) ?? null,
      };
    });

    const { customer, resolvedPhone, opening, totalInvoiced, totalPaid, outstanding, firmHeader } = data;
    const firmName = firmHeader?.firmName?.trim() || "JB STONE CRUSHER";
    const firmPhones = firmHeader?.contactPhones?.trim() || "Mob.- 7002435921, 8822885116";

    const lines = [
      `*${firmName}*`,
      `*PAYMENT BALANCE REMINDER*`,
      `Customer: *${customer.name}* (${customer.code})`,
      "",
      ...(opening.gt(0) ? [`Opening Balance: ${formatInrPlain(opening)}`] : []),
      `Total Billed: ${formatInrPlain(totalInvoiced)}`,
      `Total Paid: ${formatInrPlain(totalPaid)}`,
      outstanding.gt(0)
        ? `*TOTAL PENDING BALANCE DUE:* *${formatInrPlain(outstanding)}*\n\nKindly arrange payment at your earliest convenience. Please share payment confirmation after transfer.`
        : `*Account Status:* Nil Balance (All Dues Cleared).`,
      "",
      `Thank you! - ${firmName} (${firmPhones})`,
    ];

    const fileName =
      input.fileName?.trim() ||
      `Balance_Reminder_${customer.name.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 28)}.pdf`;

    const delivery = await deliverWhatsappDocumentOrText({
      rawPhone: resolvedPhone,
      customerName: customer.name,
      slipOrRefNumber: customer.code,
      totalOutstandingRs: outstanding.toFixed(2),
      fileName,
      pdfBase64: input.pdfBase64,
      formattedMessage: lines.join("\n"),
    });

    if (delivery.sent) {
      await this.prisma.runInTenantTransaction(organizationId, (tx) =>
        tx.auditLog.create({
          data: {
            organizationId,
            actorId: userId,
            action: "crusher.customer.balance_reminder_sent",
            resource: "business_parties",
            resourceId: customer.id,
            metadata: {
              mode: delivery.mode,
              phone: delivery.waDigits,
              hasPdf: delivery.hasPdf,
              totalOutstandingRs: delivery.totalOutstandingRs,
            },
          },
        })
      );
    }

    return {
      ...delivery,
      customerId: customer.id,
      customerCode: customer.code,
      totalInvoicedRs: totalInvoiced.toFixed(2),
      totalPaidRs: totalPaid.toFixed(2),
    };
  }

  async listPastRecordsImportHistory(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [
        logs,
        customerCount,
        customersWithOpening,
        supplierCount,
        invoiceCount,
        customerPaymentCount,
        purchaseInvoiceCount,
        pastPdfCount,
      ] = await Promise.all([
        tx.auditLog.findMany({
          where: { organizationId, action: "crusher.past_records.imported" },
          orderBy: { createdAt: "desc" },
          take: 25,
        }),
        tx.businessParty.count({
          where: { organizationId, isCustomer: true, isActive: true },
        }),
        tx.businessParty.count({
          where: {
            organizationId,
            isCustomer: true,
            isActive: true,
            openingBalance: { not: 0 },
          },
        }),
        tx.businessParty.count({
          where: { organizationId, isSupplier: true, isActive: true },
        }),
        tx.invoice.count({ where: { organizationId, status: { not: "CANCELLED" } } }),
        tx.customerPayment.count({ where: { organizationId, status: "POSTED" } }),
        tx.purchaseInvoice.count({ where: { organizationId, status: { not: "CANCELLED" } } }),
        tx.pastRecordDocument.count({ where: { organizationId } }),
      ]);

      const actorIds = Array.from(
        new Set(logs.map((l) => l.actorId).filter((id): id is string => Boolean(id)))
      );
      const actors =
        actorIds.length > 0
          ? await tx.user.findMany({
              where: { id: { in: actorIds } },
              select: { id: true, fullName: true, email: true },
            })
          : [];
      const actorMap = new Map(actors.map((a) => [a.id, a]));

      return {
        summary: {
          customerCount,
          customersWithOpening,
          supplierCount,
          invoiceCount,
          customerPaymentCount,
          purchaseInvoiceCount,
          pastPdfCount,
        },
        history: logs.map((l) => {
          const meta = (l.metadata as Record<string, unknown> | null) ?? {};
          const actor = l.actorId ? actorMap.get(l.actorId) : null;
          return {
            id: l.id,
            createdAt: l.createdAt.toISOString(),
            actorName: actor?.fullName || actor?.email || "Admin",
            importType: String(meta.importType ?? ""),
            fileName: meta.fileName ? String(meta.fileName) : null,
            openingBalanceMode: meta.openingBalanceMode
              ? String(meta.openingBalanceMode)
              : null,
            createdCount: Number(meta.createdCount ?? 0),
            updatedCount: Number(meta.updatedCount ?? 0),
            skippedCount: Number(meta.skippedCount ?? 0),
            errorCount: Number(meta.errorCount ?? 0),
          };
        }),
      };
    });
  }

  async previewPastRecordsImport(
    organizationId: string,
    input: {
      importType: PastImportType;
      rawText: string;
      openingBalanceMode?: OpeningBalanceMode;
    }
  ) {
    return this.executePastRecordsBatch(
      organizationId,
      null,
      {
        importType: input.importType,
        rawText: input.rawText,
        openingBalanceMode: input.openingBalanceMode ?? "SET",
      },
      true
    );
  }

  async commitPastRecordsImport(
    organizationId: string,
    userId: string,
    input: {
      importType: PastImportType;
      rawText: string;
      openingBalanceMode?: OpeningBalanceMode;
      fileName?: string;
    }
  ) {
    return this.executePastRecordsBatch(
      organizationId,
      userId,
      {
        importType: input.importType,
        rawText: input.rawText,
        openingBalanceMode: input.openingBalanceMode ?? "SET",
        fileName: input.fileName,
      },
      false
    );
  }

  private async executePastRecordsBatch(
    organizationId: string,
    userId: string | null,
    input: {
      importType: PastImportType;
      rawText: string;
      openingBalanceMode: OpeningBalanceMode;
      fileName?: string;
    },
    dryRun: boolean
  ) {
    const parsed = validateAndNormalizePastImport(input.importType, input.rawText);

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existingParties = await tx.businessParty.findMany({
        where: { organizationId },
        select: {
          id: true,
          code: true,
          name: true,
          isCustomer: true,
          isSupplier: true,
          openingBalance: true,
        },
      });
      const partyByCode = new Map(existingParties.map((p) => [p.code.toUpperCase(), p]));
      const partyByName = new Map(existingParties.map((p) => [p.name.trim().toLowerCase(), p]));

      const existingInvoiceNums = new Set(
        (
          await tx.invoice.findMany({
            where: { organizationId },
            select: { invoiceNumber: true },
          })
        ).map((i) => i.invoiceNumber.toUpperCase())
      );

      const existingPaymentNums = new Set(
        (
          await tx.customerPayment.findMany({
            where: { organizationId },
            select: { paymentNumber: true },
          })
        ).map((p) => p.paymentNumber.toUpperCase())
      );

      const existingPurchaseKeys = new Set(
        (
          await tx.purchaseInvoice.findMany({
            where: { organizationId },
            select: { supplierId: true, invoiceNumber: true },
          })
        ).map((p) => `${p.supplierId}:${p.invoiceNumber.toUpperCase()}`)
      );

      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      let errorCount = 0;
      let partySeq = existingParties.length + 1;

      const items: Array<{
        rowNumber: number;
        status: "CREATE" | "UPDATE" | "SKIP" | "ERROR";
        summary: string;
        message: string;
      }> = [];

      const findExistingParty = (code: string, name: string) =>
        (code ? partyByCode.get(code.trim().toUpperCase()) : undefined) ??
        partyByName.get(name.trim().toLowerCase());

      for (const row of parsed.rows) {
        if (!row.ok || !row.data) {
          errorCount += 1;
          items.push({
            rowNumber: row.rowNumber,
            status: "ERROR",
            summary: row.summary,
            message: row.error || "Invalid row",
          });
          continue;
        }

        const data = row.data;

        if (data.kind === "CUSTOMER_BALANCES" || data.kind === "SUPPLIER_BALANCES") {
          const isCust = data.kind === "CUSTOMER_BALANCES";
          const existing = findExistingParty(data.code, data.name);

          if (existing && input.openingBalanceMode === "SKIP_EXISTING") {
            skippedCount += 1;
            items.push({
              rowNumber: data.rowNumber,
              status: "SKIP",
              summary: row.summary,
              message: `Existing ${isCust ? "customer" : "supplier"} (${existing.code}) skipped`,
            });
            continue;
          }

          if (existing) {
            const nextBal =
              input.openingBalanceMode === "ADD"
                ? new Prisma.Decimal(existing.openingBalance).plus(data.openingBalance)
                : data.openingBalance;

            if (!dryRun) {
              const updatedParty = await tx.businessParty.update({
                where: { id: existing.id },
                data: {
                  isCustomer: isCust ? true : existing.isCustomer,
                  isSupplier: !isCust ? true : existing.isSupplier,
                  isActive: true,
                  openingBalance: nextBal,
                  ...(data.phone ? { phone: data.phone } : {}),
                  ...(data.gstin ? { gstin: data.gstin.toUpperCase() } : {}),
                  ...(data.address ? { billingAddress: data.address } : {}),
                  version: { increment: 1 },
                },
              });
              if (data.kind === "CUSTOMER_BALANCES" && data.defaultTaxPercent !== null) {
                await tx.configSetting.upsert({
                  where: {
                    organizationId_category_key: {
                      organizationId,
                      category: "CUSTOMER_GST",
                      key: updatedParty.id,
                    },
                  },
                  update: {
                    value: { taxPercent: data.defaultTaxPercent.toFixed(0) },
                    version: { increment: 1 },
                  },
                  create: {
                    organizationId,
                    category: "CUSTOMER_GST",
                    key: updatedParty.id,
                    value: { taxPercent: data.defaultTaxPercent.toFixed(0) },
                  },
                });
              }
            }

            updatedCount += 1;
            items.push({
              rowNumber: data.rowNumber,
              status: "UPDATE",
              summary: row.summary,
              message: `Update ${existing.code} opening balance → Rs.${nextBal.toFixed(2)}`,
            });
            continue;
          }

          if (!dryRun) {
            const created = await resolveOrCreatePartyInTx(tx, organizationId, {
              kind: isCust ? "CUSTOMER" : "SUPPLIER",
              code: data.code,
              name: data.name,
              phone: data.phone,
              gstin: data.gstin,
              address: data.address,
              seqHint: partySeq++,
            });
            const saved = await tx.businessParty.update({
              where: { id: created.id },
              data: { openingBalance: data.openingBalance },
            });
            partyByCode.set(saved.code.toUpperCase(), saved);
            partyByName.set(saved.name.trim().toLowerCase(), saved);
            if (data.kind === "CUSTOMER_BALANCES" && data.defaultTaxPercent !== null) {
              await tx.configSetting.upsert({
                where: {
                  organizationId_category_key: {
                    organizationId,
                    category: "CUSTOMER_GST",
                    key: saved.id,
                  },
                },
                update: {
                  value: { taxPercent: data.defaultTaxPercent.toFixed(0) },
                  version: { increment: 1 },
                },
                create: {
                  organizationId,
                  category: "CUSTOMER_GST",
                  key: saved.id,
                  value: { taxPercent: data.defaultTaxPercent.toFixed(0) },
                },
              });
            }
          }

          createdCount += 1;
          items.push({
            rowNumber: data.rowNumber,
            status: "CREATE",
            summary: row.summary,
            message: `New ${isCust ? "customer" : "supplier"} with opening Rs.${data.openingBalance.toFixed(2)}`,
          });
          continue;
        }

        if (data.kind === "CUSTOMER_RECEIPTS") {
          const payNo =
            data.paymentNumber ||
            `RCP-PAST-${data.dateStr.replace(/-/g, "")}-${String(data.rowNumber).padStart(3, "0")}`;
          if (existingPaymentNums.has(payNo.toUpperCase())) {
            skippedCount += 1;
            items.push({
              rowNumber: data.rowNumber,
              status: "SKIP",
              summary: row.summary,
              message: `Receipt ${payNo} already exists`,
            });
            continue;
          }
          existingPaymentNums.add(payNo.toUpperCase());

          if (!dryRun && userId) {
            const customer = await resolveOrCreatePartyInTx(tx, organizationId, {
              kind: "CUSTOMER",
              code: data.customerCode,
              name: data.customerName,
              phone: data.phone,
              seqHint: partySeq++,
            });
            partyByCode.set(customer.code.toUpperCase(), customer);
            partyByName.set(customer.name.trim().toLowerCase(), customer);

            await tx.customerPayment.create({
              data: {
                organizationId,
                paymentNumber: payNo,
                customerId: customer.id,
                paymentDate: data.paymentDate,
                amountReceived: data.amount,
                unallocatedAdvance: data.amount,
                paymentMethod: data.paymentMethod,
                transactionRef: data.transactionRef || null,
                remarks: data.remarks || "Imported past receipt",
                status: "POSTED",
                createdById: userId,
              },
            });
          }

          createdCount += 1;
          items.push({
            rowNumber: data.rowNumber,
            status: "CREATE",
            summary: row.summary,
            message: `Import receipt ${payNo}`,
          });
          continue;
        }

        if (data.kind === "PAST_SALES") {
          const invNo =
            data.invoiceNumber ||
            `PAST-SL-${data.dateStr.replace(/-/g, "")}-${String(data.rowNumber).padStart(3, "0")}`;
          if (existingInvoiceNums.has(invNo.toUpperCase())) {
            skippedCount += 1;
            items.push({
              rowNumber: data.rowNumber,
              status: "SKIP",
              summary: row.summary,
              message: `Bill/Slip ${invNo} already exists`,
            });
            continue;
          }
          existingInvoiceNums.add(invNo.toUpperCase());

          if (!dryRun && userId) {
            const customer = await resolveOrCreatePartyInTx(tx, organizationId, {
              kind: "CUSTOMER",
              code: data.customerCode,
              name: data.customerName,
              phone: data.phone,
              gstin: data.gstin,
              seqHint: partySeq++,
            });
            partyByCode.set(customer.code.toUpperCase(), customer);
            partyByName.set(customer.name.trim().toLowerCase(), customer);

            const tax = await resolveOrCreateTaxConfigInTx(
              tx,
              organizationId,
              data.taxPercent
            );
            const invStatus = data.paidAmount.eq(data.totalAmount)
              ? "PAID"
              : data.paidAmount.gt(0)
              ? "PARTIAL"
              : "ISSUED";

            const inv = await tx.invoice.create({
              data: {
                organizationId,
                taxConfigId: tax.id,
                customerId: customer.id,
                invoiceNumber: invNo,
                invoiceType: data.taxPercent.gt(0) ? "TAX_INVOICE" : "BILL_OF_SUPPLY",
                customerName: customer.businessName || customer.name,
                billingAddress: customer.billingAddress,
                customerGstin: customer.gstin,
                subtotal: data.subtotal,
                taxAmount: data.taxAmount,
                totalAmount: data.totalAmount,
                paidAmount: data.paidAmount,
                vehicleNumbers: data.vehicleNumber || null,
                status: invStatus,
                issuedById: userId,
                createdAt: data.invoiceDate,
                items: {
                  create: [
                    {
                      organizationId,
                      description: data.itemDescription,
                      quantity: data.quantity,
                      unitCode: data.unitCode,
                      unitRate: data.unitRate,
                      taxableAmount: data.subtotal,
                      taxPercent: data.taxPercent,
                      taxAmount: data.taxAmount,
                      lineTotal: data.totalAmount,
                    },
                  ],
                },
              },
            });

            if (data.paidAmount.gt(0)) {
              const pNo = `RCP-PS-${data.dateStr.replace(/-/g, "")}-${String(data.rowNumber).padStart(3, "0")}-${Math.floor(10 + Math.random() * 89)}`;
              await tx.customerPayment.create({
                data: {
                  organizationId,
                  paymentNumber: pNo,
                  customerId: customer.id,
                  paymentDate: data.invoiceDate,
                  amountReceived: data.paidAmount,
                  unallocatedAdvance: new Prisma.Decimal(0),
                  paymentMethod: data.paymentMethod,
                  remarks: `Paid against past bill ${invNo}`,
                  status: "POSTED",
                  createdById: userId,
                  allocations: {
                    create: [
                      {
                        organizationId,
                        invoiceId: inv.id,
                        allocatedAmount: data.paidAmount,
                      },
                    ],
                  },
                },
              });
            }
          }

          createdCount += 1;
          items.push({
            rowNumber: data.rowNumber,
            status: "CREATE",
            summary: row.summary,
            message: `Import sale bill ${invNo}`,
          });
          continue;
        }

        if (data.kind === "PAST_PURCHASES") {
          const invNo =
            data.invoiceNumber ||
            `PAST-PUR-${data.dateStr.replace(/-/g, "")}-${String(data.rowNumber).padStart(3, "0")}`;
          const existingSup = findExistingParty(data.supplierCode, data.supplierName);
          if (
            existingSup &&
            existingPurchaseKeys.has(`${existingSup.id}:${invNo.toUpperCase()}`)
          ) {
            skippedCount += 1;
            items.push({
              rowNumber: data.rowNumber,
              status: "SKIP",
              summary: row.summary,
              message: `Purchase bill ${invNo} for ${existingSup.name} already exists`,
            });
            continue;
          }

          if (!dryRun && userId) {
            const supplier = await resolveOrCreatePartyInTx(tx, organizationId, {
              kind: "SUPPLIER",
              code: data.supplierCode,
              name: data.supplierName,
              phone: data.phone,
              gstin: data.gstin,
              seqHint: partySeq++,
            });
            partyByCode.set(supplier.code.toUpperCase(), supplier);
            partyByName.set(supplier.name.trim().toLowerCase(), supplier);
            existingPurchaseKeys.add(`${supplier.id}:${invNo.toUpperCase()}`);

            const pStatus = data.paidAmount.eq(data.totalAmount)
              ? "PAID"
              : data.paidAmount.gt(0)
              ? "PARTIAL"
              : "UNPAID";

            const pInv = await tx.purchaseInvoice.create({
              data: {
                organizationId,
                supplierId: supplier.id,
                invoiceNumber: invNo,
                invoiceDate: data.invoiceDate,
                subtotal: data.subtotal,
                taxAmount: data.taxAmount,
                otherCharges: data.otherCharges,
                totalAmount: data.totalAmount,
                paidAmount: data.paidAmount,
                status: pStatus,
                notes: data.notes || "Imported past purchase bill",
                createdById: userId,
              },
            });

            if (data.paidAmount.gt(0)) {
              const spNo = `SPY-PP-${data.dateStr.replace(/-/g, "")}-${String(data.rowNumber).padStart(3, "0")}-${Math.floor(10 + Math.random() * 89)}`;
              await tx.supplierPayment.create({
                data: {
                  organizationId,
                  supplierId: supplier.id,
                  paymentNumber: spNo,
                  paymentDate: data.invoiceDate,
                  amount: data.paidAmount,
                  allocatedAmount: data.paidAmount,
                  method: data.paymentMethod,
                  remarks: `Paid against past purchase ${invNo}`,
                  recordedById: userId,
                  allocations: {
                    create: [
                      {
                        organizationId,
                        invoiceId: pInv.id,
                        amount: data.paidAmount,
                      },
                    ],
                  },
                },
              });
            }
          }

          createdCount += 1;
          items.push({
            rowNumber: data.rowNumber,
            status: "CREATE",
            summary: row.summary,
            message: `Import purchase bill ${invNo}`,
          });
        }
      }

      if (!dryRun && userId) {
        await tx.auditLog.create({
          data: {
            organizationId,
            actorId: userId,
            action: "crusher.past_records.imported",
            resource: "past_records",
            metadata: {
              importType: input.importType,
              openingBalanceMode: input.openingBalanceMode,
              fileName: input.fileName || null,
              createdCount,
              updatedCount,
              skippedCount,
              errorCount,
            },
          },
        });
      }

      return {
        dryRun,
        importType: input.importType,
        totalRows: parsed.rows.length,
        createdCount,
        updatedCount,
        skippedCount,
        errorCount,
        items,
      };
    });
  }

  async listPastRecordDocuments(
    organizationId: string,
    filters?: { q?: string; category?: string }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const q = filters?.q?.trim();
      const cat = filters?.category?.trim();

      const docs = await tx.pastRecordDocument.findMany({
        where: {
          organizationId,
          ...(cat && cat !== "ALL" ? { category: cat } : {}),
          ...(q
            ? {
                OR: [
                  { title: { contains: q, mode: "insensitive" } },
                  { partyName: { contains: q, mode: "insensitive" } },
                  { periodLabel: { contains: q, mode: "insensitive" } },
                  { fileName: { contains: q, mode: "insensitive" } },
                  { remarks: { contains: q, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          title: true,
          category: true,
          periodLabel: true,
          partyName: true,
          remarks: true,
          fileName: true,
          fileMimeType: true,
          fileSizeBytes: true,
          uploadedById: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 250,
      });

      const uploaderIds = Array.from(new Set(docs.map((d) => d.uploadedById)));
      const users =
        uploaderIds.length > 0
          ? await tx.user.findMany({
              where: { id: { in: uploaderIds } },
              select: { id: true, fullName: true, email: true },
            })
          : [];
      const userMap = new Map(users.map((u) => [u.id, u]));

      return docs.map((d) => {
        const uploader = userMap.get(d.uploadedById);
        return {
          ...d,
          createdAt: d.createdAt.toISOString(),
          uploadedByName: uploader?.fullName || uploader?.email || "Admin",
        };
      });
    });
  }

  async uploadPastRecordDocument(
    organizationId: string,
    userId: string,
    input: {
      title: string;
      category: string;
      periodLabel?: string;
      partyName?: string;
      remarks?: string;
      fileName: string;
      fileMimeType: string;
      fileDataBase64: string;
    }
  ) {
    const cleanTitle = input.title.trim();
    if (!cleanTitle) {
      throw new BadRequestException("Document title is required");
    }

    const parsedFile = parseUploadedBinaryFile(
      {
        fileName: input.fileName,
        fileMimeType: input.fileMimeType,
        fileDataBase64: input.fileDataBase64,
      },
      8 * 1024 * 1024 // 8 MB max per file
    );

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const created = await tx.pastRecordDocument.create({
        data: {
          organizationId,
          title: cleanTitle.slice(0, 200),
          category: (input.category || "OTHER").trim().slice(0, 48),
          periodLabel: input.periodLabel?.trim().slice(0, 80) || null,
          partyName: input.partyName?.trim().slice(0, 180) || null,
          remarks: input.remarks?.trim().slice(0, 255) || null,
          fileName: parsedFile.fileName,
          fileMimeType: parsedFile.fileMimeType,
          fileSizeBytes: parsedFile.fileSizeBytes,
          fileData: parsedFile.fileData,
          uploadedById: userId,
        },
        select: {
          id: true,
          title: true,
          category: true,
          periodLabel: true,
          partyName: true,
          remarks: true,
          fileName: true,
          fileMimeType: true,
          fileSizeBytes: true,
          createdAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.past_record_doc.uploaded",
          resource: "past_record_documents",
          resourceId: created.id,
          metadata: {
            title: created.title,
            category: created.category,
            fileName: created.fileName,
            fileSizeBytes: created.fileSizeBytes,
          },
        },
      });

      return { ...created, createdAt: created.createdAt.toISOString() };
    });
  }

  async getPastRecordDocumentFile(organizationId: string, docId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const doc = await tx.pastRecordDocument.findFirst({
        where: { id: docId, organizationId },
        select: {
          fileName: true,
          fileMimeType: true,
          fileSizeBytes: true,
          fileData: true,
        },
      });
      if (!doc) {
        throw new NotFoundException("Past record document not found");
      }
      return {
        fileName: doc.fileName,
        fileMimeType: doc.fileMimeType,
        fileSizeBytes: doc.fileSizeBytes,
        fileData: Buffer.from(doc.fileData),
      };
    });
  }

  async deletePastRecordDocument(
    organizationId: string,
    userId: string,
    docId: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const doc = await tx.pastRecordDocument.findFirst({
        where: { id: docId, organizationId },
        select: { id: true, title: true, fileName: true },
      });
      if (!doc) {
        throw new NotFoundException("Past record document not found");
      }
      await tx.pastRecordDocument.delete({ where: { id: doc.id } });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.past_record_doc.deleted",
          resource: "past_record_documents",
          resourceId: doc.id,
          metadata: { title: doc.title, fileName: doc.fileName },
        },
      });
      return { deleted: true, id: doc.id };
    });
  }

  async updateCrusherExpense(
    organizationId: string,
    userId: string,
    expenseId: string,
    input: {
      categoryCode?: string;
      categoryName?: string;
      description?: string;
      amount?: string;
      taxAmount?: string;
      paymentMethod?: string;
      expenseDate?: string;
      costBucket?: string;
      metadata?: Record<string, unknown>;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.expense.findFirst({
        where: { id: expenseId, organizationId },
      });
      if (!existing) throw new NotFoundException("Expense record not found");

      const nextBaseAmt =
        input.amount !== undefined
          ? dec(input.amount).toDecimalPlaces(2)
          : new Prisma.Decimal(existing.amount);
      if (nextBaseAmt.lte(0)) {
        throw new BadRequestException("Expense amount must be positive");
      }
      const nextTax =
        input.taxAmount !== undefined
          ? dec(input.taxAmount).toDecimalPlaces(2)
          : new Prisma.Decimal(existing.taxAmount);
      const nextTotal =
        input.amount !== undefined || input.taxAmount !== undefined
          ? nextBaseAmt.plus(nextTax).toDecimalPlaces(2)
          : new Prisma.Decimal(existing.amount);

      const catCode = input.categoryCode?.trim().toUpperCase() || existing.categoryCode;
      const builtinMatch = BUILTIN_EXPENSE_CATEGORIES.find((c) => c.code === catCode);
      const categoryLabel =
        input.categoryName?.trim() || builtinMatch?.name || existing.category;
      const mergedMeta =
        input.metadata !== undefined
          ? { ...((existing.metadata ?? {}) as Record<string, unknown>), ...input.metadata }
          : existing.metadata;

      const updated = await tx.expense.update({
        where: { id: expenseId },
        data: {
          categoryCode: catCode,
          category: categoryLabel,
          ...(input.description?.trim() ? { description: input.description.trim() } : {}),
          amount: nextTotal,
          taxAmount: nextTax,
          paidAmount: nextTotal,
          ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
          ...(input.expenseDate ? { expenseDate: new Date(input.expenseDate) } : {}),
          ...(input.costBucket ? { costBucket: input.costBucket } : {}),
          ...(mergedMeta !== null ? { metadata: mergedMeta as Prisma.InputJsonValue } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.expense.edited_by_owner",
          resource: "expenses",
          resourceId: expenseId,
        },
      });

      return updated;
    });
  }

  async deleteCrusherExpense(
    organizationId: string,
    userId: string,
    expenseId: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.expense.findFirst({
        where: { id: expenseId, organizationId },
      });
      if (!existing) throw new NotFoundException("Expense record not found");
      await tx.expense.delete({ where: { id: expenseId } });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.expense.deleted_by_owner",
          resource: "expenses",
          resourceId: expenseId,
          metadata: { expenseNumber: existing.expenseNumber, description: existing.description },
        },
      });
      return { deleted: true };
    });
  }

  async recordExpenseSettlement(
    organizationId: string,
    userId: string,
    input: {
      personName: string;
      employeeId?: string;
      direction: "GIVEN_BY_OWNER" | "RETURNED_TO_OWNER";
      amount: string;
      settlementDate: string;
      paymentMethod?: string;
      remarks?: string;
    }
  ) {
    const cleanName = input.personName.trim();
    if (!cleanName) throw new BadRequestException("Person name is required");
    const amt = dec(input.amount).toDecimalPlaces(2);
    if (amt.lte(0)) throw new BadRequestException("Amount must be positive");

    const key = `STL-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`;
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const saved = await tx.configSetting.create({
        data: {
          organizationId,
          category: "DAILY_EXPENSE_SETTLEMENT",
          key,
          value: {
            personName: cleanName,
            employeeId: input.employeeId || null,
            direction: input.direction,
            amount: amt.toFixed(2),
            settlementDate: input.settlementDate,
            paymentMethod: input.paymentMethod || "CASH",
            remarks: input.remarks?.trim() || null,
          } as Prisma.InputJsonValue,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.expense_settlement.recorded",
          resource: "config_settings",
          resourceId: saved.id,
          metadata: { personName: cleanName, direction: input.direction, amount: amt.toFixed(2) },
        },
      });
      return saved;
    });
  }

  async deleteExpenseSettlement(
    organizationId: string,
    userId: string,
    settlementKey: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.configSetting.findUnique({
        where: {
          organizationId_category_key: {
            organizationId,
            category: "DAILY_EXPENSE_SETTLEMENT",
            key: settlementKey,
          },
        },
      });
      if (!existing) throw new NotFoundException("Settlement entry not found");
      await tx.configSetting.delete({ where: { id: existing.id } });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.expense_settlement.deleted_by_owner",
          resource: "config_settings",
          resourceId: existing.id,
        },
      });
      return { deleted: true };
    });
  }

  async updateCustomerPayment(
    organizationId: string,
    userId: string,
    paymentId: string,
    input: {
      paymentDate?: string;
      amountReceived?: string;
      paymentMethod?: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
      transactionRef?: string;
      receivingEmployee?: string;
      remarks?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.customerPayment.findFirst({
        where: { id: paymentId, organizationId },
        include: { allocations: true },
      });
      if (!existing) throw new NotFoundException("Customer payment not found");

      const oldAmt = new Prisma.Decimal(existing.amountReceived);
      const newAmt =
        input.amountReceived !== undefined
          ? dec(input.amountReceived).toDecimalPlaces(2)
          : oldAmt;
      if (newAmt.lte(0)) {
        throw new BadRequestException("Payment amount must be positive");
      }

      if (!newAmt.eq(oldAmt) && existing.allocations.length > 0 && existing.status !== "REVERSED") {
        const diff = newAmt.minus(oldAmt);
        const firstAlloc = existing.allocations[0];
        const nextAllocAmt = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          new Prisma.Decimal(firstAlloc.allocatedAmount).plus(diff)
        );
        const allocDiff = nextAllocAmt.minus(firstAlloc.allocatedAmount);
        await tx.customerPaymentAllocation.update({
          where: { id: firstAlloc.id },
          data: { allocatedAmount: nextAllocAmt },
        });
        const inv = await tx.invoice.findUnique({ where: { id: firstAlloc.invoiceId } });
        if (inv) {
          const nextPaid = Prisma.Decimal.max(
            new Prisma.Decimal(0),
            new Prisma.Decimal(inv.paidAmount).plus(allocDiff)
          );
          await tx.invoice.update({
            where: { id: inv.id },
            data: {
              paidAmount: nextPaid,
              status: nextPaid.gte(inv.totalAmount)
                ? "PAID"
                : nextPaid.gt(0)
                ? "PARTIALLY_PAID"
                : "ISSUED",
              version: { increment: 1 },
            },
          });
        }
      }

      const updated = await tx.customerPayment.update({
        where: { id: paymentId },
        data: {
          ...(input.paymentDate ? { paymentDate: new Date(input.paymentDate) } : {}),
          amountReceived: newAmt,
          ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
          ...(input.transactionRef !== undefined
            ? { transactionRef: input.transactionRef.trim() || null }
            : {}),
          ...(input.receivingEmployee !== undefined
            ? { receivingEmployee: input.receivingEmployee.trim() || null }
            : {}),
          ...(input.remarks !== undefined
            ? { remarks: input.remarks.trim() || null }
            : {}),
          version: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.customer_payment.edited_by_owner",
          resource: "customer_payments",
          resourceId: paymentId,
        },
      });

      return updated;
    });
  }

  async deleteCustomerPayment(
    organizationId: string,
    userId: string,
    paymentId: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.customerPayment.findFirst({
        where: { id: paymentId, organizationId },
        include: { allocations: true },
      });
      if (!existing) throw new NotFoundException("Customer payment not found");

      if (existing.status !== "REVERSED") {
        for (const alloc of existing.allocations) {
          const inv = await tx.invoice.findUnique({ where: { id: alloc.invoiceId } });
          if (inv) {
            const nextPaid = Prisma.Decimal.max(
              new Prisma.Decimal(0),
              new Prisma.Decimal(inv.paidAmount).minus(alloc.allocatedAmount)
            );
            await tx.invoice.update({
              where: { id: inv.id },
              data: {
                paidAmount: nextPaid,
                status: nextPaid.gte(inv.totalAmount)
                  ? "PAID"
                  : nextPaid.gt(0)
                  ? "PARTIALLY_PAID"
                  : "ISSUED",
                version: { increment: 1 },
              },
            });
          }
        }
      }

      await tx.customerPaymentAllocation.deleteMany({
        where: { paymentId, organizationId },
      });
      await tx.customerPayment.delete({ where: { id: paymentId } });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.customer_payment.deleted_by_owner",
          resource: "customer_payments",
          resourceId: paymentId,
        },
      });

      return { deleted: true };
    });
  }
}
