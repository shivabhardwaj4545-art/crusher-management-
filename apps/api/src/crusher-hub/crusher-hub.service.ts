import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { CRUSHER_ROLE_DEFINITIONS } from "../crusher-config/crusher-rbac.constants";
import { computeComplianceDocStatus } from "../crusher-hr-compliance/crusher-hr-compliance.service";
import { computeDocExpiryStatus } from "../crusher-fleet/crusher-fleet.service";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";
import { REALTIME_EVENTS } from "../realtime/events";

function dec(value: string | number | Prisma.Decimal | undefined | null): Prisma.Decimal {
  if (value === undefined || value === null || value === "") return new Prisma.Decimal(0);
  return new Prisma.Decimal(value);
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export type ReportSuite =
  | "PURCHASES"
  | "PRODUCTION"
  | "VEHICLES"
  | "FUEL"
  | "SALES"
  | "FINANCIAL"
  | "EMPLOYEES"
  | "COMPLIANCE";

@Injectable()
export class CrusherHubService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService
  ) {}

  async getExecutiveDashboard(
    organizationId: string,
    filters?: {
      crusherPlantId?: string;
      dateFrom?: string;
      dateTo?: string;
      actorUserId?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (filters?.actorUserId && tx.userRoleAssignment?.findFirst) {
        const allowed = await tx.userRoleAssignment.findFirst({
          where: {
            userId: filters.actorUserId,
            organizationId,
            role: { code: { in: ["OWNER", "ADMIN", "CRUSHER_MANAGER", "AUDITOR"] } },
          },
          select: { id: true },
        });
        if (!allowed) {
          throw new ForbiddenException("Executive dashboard access is restricted");
        }
      }
      const todayStr = new Date().toISOString().slice(0, 10);
      const monthPrefix = todayStr.slice(0, 7);

      const plantFilter = filters?.crusherPlantId
        ? { crusherPlantId: filters.crusherPlantId }
        : {};

      const crusherRoleCodes = CRUSHER_ROLE_DEFINITIONS.map((r) => r.code);

      const [
        sourcing,
        purchaseInvoices,
        supplierPayments,
        productionBatches,
        balances,
        dispatches,
        invoices,
        customerPayments,
        expenses,
        vehicles,
        trips,
        fuelTanks,
        fuelPurchases,
        fuelIssues,
        machinery,
        machineryLogs,
        vehicleDocs,
        complianceDocs,
        employees,
        attendance,
        rateApprovals,
        gpsDevices,
        employeeAdvances,
        salaryRecords,
        staffLoginsCount,
        salesReturns,
        partyBalances,
        purchaseReturns,
      ] = await Promise.all([
        tx.sourcingRecord.findMany({
          where: { organizationId, status: { not: "CANCELLED" }, ...plantFilter },
          include: {
            items: true,
            supplier: { select: { name: true } },
            source: { select: { name: true } },
          },
          orderBy: { purchaseDate: "desc" },
        }),
        tx.purchaseInvoice.findMany({
          where: { organizationId, status: { not: "CANCELLED" } },
          select: { totalAmount: true, paidAmount: true, creditedAmount: true },
        }),
        tx.supplierPayment.findMany({
          where: { organizationId },
          select: { amount: true },
        }),
        tx.crusherProductionBatch.findMany({
          where: { organizationId, status: "INVENTORY_POSTED", ...plantFilter },
          include: {
            outputs: { include: { material: { select: { code: true, name: true } } } },
          },
          orderBy: { productionDate: "desc" },
        }),
        tx.inventoryBalance.findMany({
          where: { organizationId },
          include: {
            material: {
              select: { code: true, name: true, classification: true, reorderLevel: true },
            },
          },
        }),
        tx.salesDispatch.findMany({
          where: { organizationId, status: { not: "CANCELLED" }, ...plantFilter },
          include: {
            customer: { select: { name: true } },
            items: { include: { material: { select: { code: true, name: true } } } },
          },
          orderBy: { dispatchDate: "desc" },
        }),
        tx.invoice.findMany({
          where: {
            organizationId,
            status: { not: "CANCELLED" },
            customerId: { not: null },
            ...plantFilter,
          },
          select: {
            subtotal: true,
            transportCharges: true,
            royaltyCharges: true,
            totalAmount: true,
            paidAmount: true,
            createdAt: true,
          },
        }),
        tx.customerPayment.findMany({
          where: { organizationId, status: "POSTED" },
          select: {
            paymentDate: true,
            amountReceived: true,
            paymentMethod: true,
            customer: { select: { name: true } },
          },
          orderBy: { paymentDate: "desc" },
        }),
        tx.expense.findMany({
          where: { organizationId, approvalStatus: "APPROVED", ...plantFilter },
          select: { category: true, categoryCode: true, amount: true, expenseDate: true, description: true },
          orderBy: { expenseDate: "desc" },
        }),
        tx.vehicle.findMany({
          where: { organizationId, ...plantFilter },
          select: { id: true, registrationNo: true, operationalStatus: true },
        }),
        tx.vehicleTrip.findMany({
          where: { organizationId, status: { not: "CANCELLED" }, ...plantFilter },
          select: {
            vehicleNumber: true,
            distanceTravelled: true,
            departureAt: true,
            createdAt: true,
          },
        }),
        tx.fuelTank.findMany({ where: { organizationId, isActive: true, ...plantFilter } }),
        tx.fuelPurchase.findMany({
          where: { organizationId },
          select: { purchaseDate: true, quantityLitres: true, totalCost: true },
        }),
        tx.fuelIssue.findMany({
          where: { organizationId },
          select: { issuedAt: true, quantityLitres: true, estimatedCost: true, abnormalFlag: true },
          orderBy: { issuedAt: "desc" },
        }),
        tx.machinery.findMany({
          where: { organizationId, ...plantFilter },
          select: { id: true, code: true, name: true, category: true, nextMaintenanceAt: true },
        }),
        tx.machineryRunningLog.findMany({
          where: { organizationId },
          include: { machinery: { select: { category: true, name: true } } },
        }),
        tx.vehicleDocument.findMany({ where: { organizationId } }),
        tx.complianceDocument.findMany({ where: { organizationId } }),
        tx.employee.findMany({
          where: { organizationId, isActive: true, ...plantFilter },
          select: { id: true },
        }),
        tx.attendanceRecord.findMany({
          where: { organizationId },
          select: { workDate: true, status: true },
        }),
        tx.rateApprovalRequest.findMany({
          where: { organizationId, status: "PENDING" },
          select: { id: true },
        }),
        tx.gpsDevice.findMany({
          where: { organizationId },
          select: { connectivityStatus: true },
        }),
        tx.employeeAdvance?.findMany
          ? tx.employeeAdvance.findMany({
              where: { organizationId },
              select: { amount: true, recoveredAmount: true, status: true },
            })
          : Promise.resolve([]),
        tx.salaryRecord?.findMany
          ? tx.salaryRecord.findMany({
              where: { organizationId },
              select: {
                salaryMonth: true,
                netSalary: true,
                paidAmount: true,
                paymentStatus: true,
              },
            })
          : Promise.resolve([]),
        tx.user?.count
          ? tx.user.count({
              where: {
                organizationId,
                isActive: true,
                roleAssignments: {
                  some: {
                    OR: [
                      { role: { code: { in: crusherRoleCodes } } },
                      {
                        role: { code: "SITE_EMPLOYEE" },
                        department: { code: "CRUSHER" },
                      },
                    ],
                  },
                },
              },
            })
          : Promise.resolve(0),
        tx.salesReturn?.findMany
          ? tx.salesReturn.findMany({
              where: { organizationId },
              select: { totalCreditAmount: true },
            })
          : Promise.resolve([]),
        tx.businessParty?.findMany
          ? tx.businessParty.findMany({
              where: {
                organizationId,
                isActive: true,
                OR: [{ isCustomer: true }, { isSupplier: true }],
              },
              select: { isCustomer: true, isSupplier: true, openingBalance: true },
            })
          : Promise.resolve([]),
        tx.purchaseReturn?.findMany
          ? tx.purchaseReturn.findMany({
              where: { organizationId },
              select: { creditNoteAmount: true },
            })
          : Promise.resolve([]),
      ]);

      // Date window filter helper (defaults to todayStr for "Today" KPIs unless user picks date range)
      const hasDateFilter = Boolean(filters?.dateFrom || filters?.dateTo);
      const inRange = (d: Date) => {
        const s = d.toISOString().slice(0, 10);
        if (filters?.dateFrom && s < filters.dateFrom) return false;
        if (filters?.dateTo && s > filters.dateTo) return false;
        return true;
      };
      const inPeriod = (d: Date) =>
        hasDateFilter ? inRange(d) : d.toISOString().slice(0, 10) === todayStr;

      const todayDispatches = dispatches.filter((d) => inPeriod(d.dispatchDate));
      const todaySalesRs = todayDispatches.reduce(
        (sum, d) =>
          sum
            .plus(d.items.reduce((ls, i) => ls.plus(i.totalLineAmount), new Prisma.Decimal(0)))
            .plus(d.transportCharges)
            .plus(d.royaltyCharges ?? 0),
        new Prisma.Decimal(0)
      );

      const todayCollectionsRs = customerPayments
        .filter((p) => inPeriod(p.paymentDate))
        .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0));

      const cashCollectionsRs = customerPayments
        .filter((p) => p.paymentMethod === "CASH" && inRange(p.paymentDate))
        .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0));
      const bankCollectionsRs = customerPayments
        .filter((p) => p.paymentMethod !== "CASH" && inRange(p.paymentDate))
        .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0));

      const todayPurchasesRs = sourcing
        .filter((r) => inPeriod(r.purchaseDate))
        .reduce((s, r) => s.plus(r.totalAcquisitionCost), new Prisma.Decimal(0));

      const nonFuelExpenses = expenses.filter((e) => e.categoryCode !== "FUEL_CHARGES");
      const todayExpensesRs = nonFuelExpenses
        .filter((e) => inPeriod(e.expenseDate))
        .reduce((s, e) => s.plus(e.amount), new Prisma.Decimal(0));

      const monthlySalesRs = invoices
        .filter((i) => i.createdAt.toISOString().slice(0, 7) === monthPrefix)
        .reduce(
          (s, i) => s.plus(i.subtotal).plus(i.transportCharges).plus(i.royaltyCharges),
          new Prisma.Decimal(0)
        );
      const monthlyExpensesRs = nonFuelExpenses
        .filter((e) => e.expenseDate.toISOString().slice(0, 7) === monthPrefix)
        .reduce((s, e) => s.plus(e.amount), new Prisma.Decimal(0));

      const customerOpeningTotal = partyBalances
        .filter((p) => p.isCustomer !== false)
        .reduce((s, c) => s.plus(c.openingBalance), new Prisma.Decimal(0));
      const totalCustomerInvoiced = invoices.reduce(
        (s, i) => s.plus(i.totalAmount),
        new Prisma.Decimal(0)
      );
      const totalCustomerPayments = customerPayments.reduce(
        (s, p) => s.plus(p.amountReceived),
        new Prisma.Decimal(0)
      );
      const totalSalesReturns = salesReturns.reduce(
        (s, r) => s.plus(r.totalCreditAmount),
        new Prisma.Decimal(0)
      );
      const outstandingCustomerRs = customerOpeningTotal
        .plus(totalCustomerInvoiced)
        .minus(totalCustomerPayments)
        .minus(totalSalesReturns);

      const supplierOpeningTotal = partyBalances
        .filter((p) => Boolean(p.isSupplier))
        .reduce((s, p) => s.plus(p.openingBalance), new Prisma.Decimal(0));
      const totalSupInvoiced = purchaseInvoices.reduce(
        (s, p) => s.plus(p.totalAmount),
        new Prisma.Decimal(0)
      );
      const totalSupPaid = supplierPayments.reduce(
        (s, p) => s.plus(p.amount),
        new Prisma.Decimal(0)
      );
      const totalSupReturns = purchaseReturns.reduce(
        (s, r) => s.plus(r.creditNoteAmount),
        new Prisma.Decimal(0)
      );
      const outstandingSupplierRs = Prisma.Decimal.max(
        new Prisma.Decimal(0),
        supplierOpeningTotal
          .plus(totalSupInvoiced)
          .minus(totalSupPaid)
          .minus(totalSupReturns)
      );

      // Operational KPIs
      const todaySourcing = sourcing.filter((r) => inPeriod(r.purchaseDate));
      const rawReceivedTodayQty = todaySourcing.reduce(
        (s, r) =>
          s.plus(r.items.reduce((is, it) => is.plus(it.receivedQty), new Prisma.Decimal(0))),
        new Prisma.Decimal(0)
      );
      const ownSourceReceivedTodayQty = todaySourcing
        .filter((r) => r.sourcingMode === "OWN_SOURCE")
        .reduce(
          (s, r) =>
            s.plus(r.items.reduce((is, it) => is.plus(it.receivedQty), new Prisma.Decimal(0))),
          new Prisma.Decimal(0)
        );

      const productionTodayQty = productionBatches
        .filter((b) => inPeriod(b.productionDate))
        .reduce(
          (s, b) =>
            s.plus(
              b.outputs.reduce((os, o) => os.plus(o.quantityProduced), new Prisma.Decimal(0))
            ),
          new Prisma.Decimal(0)
        );

      const finishedSoldTodayQty = todayDispatches.reduce(
        (s, d) =>
          s.plus(d.items.reduce((is, i) => is.plus(i.dispatchedQty), new Prisma.Decimal(0))),
        new Prisma.Decimal(0)
      );

      const rawStockQty = balances
        .filter((b) => b.material.classification === "RAW_MATERIAL")
        .reduce((s, b) => s.plus(b.quantityOnHand), new Prisma.Decimal(0));
      const finishedStockQty = balances
        .filter((b) => b.material.classification === "FINISHED_GOOD")
        .reduce((s, b) => s.plus(b.quantityOnHand), new Prisma.Decimal(0));

      const uniqueTrucksDispatchedToday = new Set(
        todayDispatches.map((d) => d.vehicleNumber)
      ).size;

      const totalKmTravelled = trips.reduce(
        (s, t) => s.plus(t.distanceTravelled ?? 0),
        new Prisma.Decimal(0)
      );

      const dieselPurchasedTodayL = fuelPurchases
        .filter((f) => inPeriod(f.purchaseDate))
        .reduce((s, f) => s.plus(f.quantityLitres), new Prisma.Decimal(0));
      const dieselIssuedTodayL = fuelIssues
        .filter((f) => inPeriod(f.issuedAt))
        .reduce((s, f) => s.plus(f.quantityLitres), new Prisma.Decimal(0));
      const availableDieselL = fuelTanks.reduce(
        (s, t) => s.plus(t.currentBalance),
        new Prisma.Decimal(0)
      );

      const dgRunningHours = machineryLogs
        .filter((l) => l.machinery.category === "DG_SET" && inRange(l.logDate))
        .reduce((s, l) => s.plus(l.totalRunningHours), new Prisma.Decimal(0));
      const excavatorRunningHours = machineryLogs
        .filter((l) => l.machinery.category === "EXCAVATOR" && inRange(l.logDate))
        .reduce((s, l) => s.plus(l.totalRunningHours), new Prisma.Decimal(0));
      const crusherLogHours = machineryLogs
        .filter((l) => l.machinery.category === "CRUSHER" && inRange(l.logDate))
        .reduce((s, l) => s.plus(l.totalRunningHours), new Prisma.Decimal(0));
      const crusherBatchHours = productionBatches
        .filter((b) => inRange(b.productionDate))
        .reduce((s, b) => s.plus(b.crusherRunningHours ?? 0), new Prisma.Decimal(0));
      const crusherRunningHours = crusherLogHours.gt(0) ? crusherLogHours : crusherBatchHours;

      const employeesPresentToday = attendance.filter(
        (a) =>
          a.workDate.toISOString().slice(0, 10) === todayStr &&
          ["PRESENT", "HALF_DAY", "OVERTIME", "LATE"].includes(a.status)
      ).length;

      const openAdvancesRs = employeeAdvances
        .filter((a) => a.status !== "RECOVERED")
        .reduce(
          (s, a) =>
            s.plus(
              Prisma.Decimal.max(
                new Prisma.Decimal(0),
                new Prisma.Decimal(a.amount).minus(a.recoveredAmount)
              )
            ),
          new Prisma.Decimal(0)
        );
      const unpaidSalaryRs = salaryRecords
        .filter((s) => s.paymentStatus !== "PAID")
        .reduce(
          (sum, r) =>
            sum.plus(
              Prisma.Decimal.max(
                new Prisma.Decimal(0),
                new Prisma.Decimal(r.netSalary).minus(r.paidAmount)
              )
            ),
          new Prisma.Decimal(0)
        );
      const paidSalaryMonthRs = salaryRecords
        .filter((s) => s.salaryMonth === monthPrefix)
        .reduce((sum, r) => sum.plus(r.paidAmount), new Prisma.Decimal(0));

      // Charts aggregations
      const salesTrendMap = new Map<string, { date: string; sales: number; collections: number }>();
      for (const d of dispatches) {
        if (!inRange(d.dispatchDate)) continue;
        const dt = d.dispatchDate.toISOString().slice(0, 10);
        const cur = salesTrendMap.get(dt) ?? { date: dt, sales: 0, collections: 0 };
        cur.sales +=
          d.items.reduce((s, i) => s + Number(i.totalLineAmount), 0) +
          Number(d.transportCharges);
        salesTrendMap.set(dt, cur);
      }
      for (const p of customerPayments) {
        if (!inRange(p.paymentDate)) continue;
        const dt = p.paymentDate.toISOString().slice(0, 10);
        const cur = salesTrendMap.get(dt) ?? { date: dt, sales: 0, collections: 0 };
        cur.collections += Number(p.amountReceived);
        salesTrendMap.set(dt, cur);
      }

      const matSalesMap = new Map<string, { name: string; qty: number; value: number }>();
      for (const d of dispatches) {
        if (!inRange(d.dispatchDate)) continue;
        for (const it of d.items) {
          const cur = matSalesMap.get(it.material.name) ?? {
            name: it.material.name,
            qty: 0,
            value: 0,
          };
          cur.qty += Number(it.dispatchedQty);
          cur.value += Number(it.totalLineAmount);
          matSalesMap.set(it.material.name, cur);
        }
      }

      const matProdMap = new Map<string, { name: string; qty: number }>();
      for (const b of productionBatches) {
        if (!inRange(b.productionDate)) continue;
        for (const o of b.outputs) {
          const cur = matProdMap.get(o.material.name) ?? {
            name: o.material.name,
            qty: 0,
          };
          cur.qty += Number(o.quantityProduced);
          matProdMap.set(o.material.name, cur);
        }
      }

      const sourceDistMap = new Map<string, { mode: string; amount: number }>();
      for (const r of sourcing) {
        const cur = sourceDistMap.get(r.sourcingMode) ?? {
          mode: r.sourcingMode,
          amount: 0,
        };
        cur.amount += Number(r.totalAcquisitionCost);
        sourceDistMap.set(r.sourcingMode, cur);
      }

      const expCatMap = new Map<string, { category: string; amount: number }>();
      for (const e of nonFuelExpenses) {
        if (!inRange(e.expenseDate)) continue;
        const cur = expCatMap.get(e.category) ?? { category: e.category, amount: 0 };
        cur.amount += Number(e.amount);
        expCatMap.set(e.category, cur);
      }

      // Actionable Alerts
      const lowRawCount = balances.filter(
        (b) =>
          b.material.classification === "RAW_MATERIAL" &&
          new Prisma.Decimal(b.quantityOnHand).lte(b.material.reorderLevel)
      ).length;
      const lowFgCount = balances.filter(
        (b) =>
          b.material.classification === "FINISHED_GOOD" &&
          new Prisma.Decimal(b.quantityOnHand).lte(b.material.reorderLevel)
      ).length;
      const lowDieselCount = fuelTanks.filter((t) =>
        new Prisma.Decimal(t.currentBalance).lte(t.minStockThreshold)
      ).length;
      const expiringVehDocs = vehicleDocs.filter((vd) =>
        ["EXPIRING_SOON", "EXPIRED"].includes(
          computeDocExpiryStatus(vd.expiryDate, vd.isUnderRenewal)
        )
      ).length;
      const expiringCompDocs = complianceDocs.filter((cd) =>
        ["EXPIRING_SOON", "EXPIRED"].includes(
          computeComplianceDocStatus(cd.expiryDate, cd.isUnderRenewal, cd.expiryDate !== null)
        )
      ).length;
      const maintDueCount = machinery.filter(
        (m) => m.nextMaintenanceAt && m.nextMaintenanceAt.getTime() <= Date.now() + 7 * 86_400_000
      ).length;
      const abnormalFuelCount = fuelIssues.filter((f) => f.abnormalFlag).length;
      const offlineGpsCount = gpsDevices.filter(
        (d) => d.connectivityStatus === "OFFLINE"
      ).length;

      const alerts = [
        ...(unpaidSalaryRs.gt(0)
          ? [{ severity: "warning", title: `₹${unpaidSalaryRs.toFixed(0)} staff salary pending`, href: "/crusher/salary" }]
          : []),
        ...(outstandingSupplierRs.gt(0)
          ? [{ severity: "info", title: `₹${outstandingSupplierRs.toFixed(0)} supplier payable(s) pending`, href: "/crusher/purchase-payments" }]
          : []),
        ...(lowRawCount > 0
          ? [{ severity: "warning", title: `${lowRawCount} raw material SKU(s) below minimum stock`, href: "/crusher/raw-inventory" }]
          : []),
        ...(lowFgCount > 0
          ? [{ severity: "warning", title: `${lowFgCount} finished product(s) below minimum stock`, href: "/crusher/finished-inventory" }]
          : []),
        ...(lowDieselCount > 0
          ? [{ severity: "critical", title: `${lowDieselCount} diesel tank(s) below threshold`, href: "/crusher/fuel" }]
          : []),
        ...(expiringVehDocs > 0
          ? [{ severity: "critical", title: `${expiringVehDocs} vehicle insurance/PUC/fitness doc(s) expiring or expired`, href: "/crusher/vehicle-documents" }]
          : []),
        ...(expiringCompDocs > 0
          ? [{ severity: "critical", title: `${expiringCompDocs} firm/plant permit(s) expiring or expired`, href: "/crusher/renewals" }]
          : []),
        ...(maintDueCount > 0
          ? [{ severity: "warning", title: `${maintDueCount} machine maintenance schedule(s) due soon`, href: "/crusher/maintenance" }]
          : []),
        ...(abnormalFuelCount > 0
          ? [{ severity: "warning", title: `${abnormalFuelCount} high-volume / abnormal fuel issue(s) flagged`, href: "/crusher/fuel" }]
          : []),
        ...(offlineGpsCount > 0
          ? [{ severity: "info", title: `${offlineGpsCount} GPS tracker(s) reporting offline`, href: "/crusher/gps" }]
          : []),
      ];

      const recentActivity = [
        ...dispatches.slice(0, 4).map((d) => {
          const qty = d.items.reduce((s, i) => s + Number(i.dispatchedQty), 0);
          const amt =
            d.items.reduce((s, i) => s + Number(i.totalLineAmount), 0) +
            Number(d.transportCharges);
          return {
            type: "SALES",
            department: "Sales & Billing",
            title: `Slip #${d.serialNo ?? d.dispatchNumber} • ${d.customer?.name ?? "Customer"}`,
            detail: `${d.vehicleNumber} • ${qty.toFixed(1)} qty`,
            amountRs: amt.toFixed(2),
            date: d.dispatchDate.toISOString().slice(0, 10),
            href: "/crusher/dispatches",
          };
        }),
        ...productionBatches.slice(0, 4).map((b) => {
          const outQty = b.outputs.reduce((s, o) => s + Number(o.quantityProduced), 0);
          return {
            type: "PRODUCTION",
            department: "Production",
            title: `${b.batchNumber} (${b.shift})`,
            detail: `${outQty.toFixed(1)} produced • ${Number(b.crusherRunningHours ?? 0)} hrs • ${b.labourCount} labour`,
            amountRs: Number(b.totalBatchCost ?? 0).toFixed(2),
            date: b.productionDate.toISOString().slice(0, 10),
            href: "/crusher/production",
          };
        }),
        ...sourcing.slice(0, 4).map((r) => {
          const recQty = r.items.reduce((s, i) => s + Number(i.receivedQty), 0);
          const srcName = r.supplier?.name ?? r.source?.name ?? r.sourcingMode;
          return {
            type: "PROCUREMENT",
            department: "Procurement & Sourcing",
            title: `${r.sourcingMode === "OWN_SOURCE" ? "Own Source" : "Purchase"} • ${srcName}`,
            detail: `${recQty.toFixed(1)} qty received`,
            amountRs: Number(r.totalAcquisitionCost).toFixed(2),
            date: r.purchaseDate.toISOString().slice(0, 10),
            href: "/crusher/purchases",
          };
        }),
        ...customerPayments.slice(0, 3).map((p) => ({
          type: "COLLECTION",
          department: "Finance & Accounts",
          title: `Payment • ${p.customer?.name ?? "Customer"}`,
          detail: p.paymentMethod,
          amountRs: Number(p.amountReceived).toFixed(2),
          date: p.paymentDate.toISOString().slice(0, 10),
          href: "/crusher/payments",
        })),
      ]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 10);

      return {
        financial: {
          todaySalesRs: todaySalesRs.toFixed(2),
          todayCollectionsRs: todayCollectionsRs.toFixed(2),
          todayPurchasesRs: todayPurchasesRs.toFixed(2),
          todayExpensesRs: todayExpensesRs.toFixed(2),
          monthlySalesRs: monthlySalesRs.toFixed(2),
          monthlyExpensesRs: monthlyExpensesRs.toFixed(2),
          outstandingCustomerRs: outstandingCustomerRs.toFixed(2),
          outstandingSupplierRs: outstandingSupplierRs.toFixed(2),
          estimatedOperatingProfitRs: monthlySalesRs.minus(monthlyExpensesRs).toFixed(2),
          cashCollectionsRs: cashCollectionsRs.toFixed(2),
          bankCollectionsRs: bankCollectionsRs.toFixed(2),
          openAdvancesRs: openAdvancesRs.toFixed(2),
          unpaidSalaryRs: unpaidSalaryRs.toFixed(2),
          paidSalaryMonthRs: paidSalaryMonthRs.toFixed(2),
        },
        operational: {
          rawReceivedTodayQty: rawReceivedTodayQty.toFixed(2),
          ownSourceReceivedTodayQty: ownSourceReceivedTodayQty.toFixed(2),
          productionTodayQty: productionTodayQty.toFixed(2),
          finishedSoldTodayQty: finishedSoldTodayQty.toFixed(2),
          rawStockQty: rawStockQty.toFixed(2),
          finishedStockQty: finishedStockQty.toFixed(2),
          dispatchTripsToday: todayDispatches.length,
          uniqueTrucksDispatchedToday,
          activeVehiclesCount: vehicles.length,
          totalTripsAll: trips.length,
          totalKmTravelled: totalKmTravelled.toFixed(2),
          dieselPurchasedTodayL: dieselPurchasedTodayL.toFixed(2),
          dieselIssuedTodayL: dieselIssuedTodayL.toFixed(2),
          availableDieselL: availableDieselL.toFixed(2),
          crusherRunningHours: crusherRunningHours.toFixed(2),
          dgRunningHours: dgRunningHours.toFixed(2),
          excavatorRunningHours: excavatorRunningHours.toFixed(2),
          employeesTotal: employees.length,
          employeesPresentToday,
          staffLoginsCount,
          pendingRateApprovals: rateApprovals.length,
        },
        charts: {
          dailySalesTrend: Array.from(salesTrendMap.values()).sort((a, b) =>
            a.date.localeCompare(b.date)
          ),
          materialWiseSales: Array.from(matSalesMap.values()),
          materialWiseProduction: Array.from(matProdMap.values()),
          purchaseSourceDistribution: Array.from(sourceDistMap.values()),
          expenseCategoryDistribution: Array.from(expCatMap.values()),
        },
        alerts,
        recentActivity,
      };
    });
  }

  async listCivilTransfers(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.interDeptTransfer.findMany({
        where: { organizationId },
        include: {
          fromDept: { select: { code: true, name: true } },
          toDept: { select: { code: true, name: true } },
          fromWarehouse: { select: { code: true, name: true } },
          toWarehouse: { select: { code: true, name: true } },
          project: { select: { code: true, name: true } },
          items: { include: { material: { select: { code: true, name: true, unit: { select: { code: true } } } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  async createAndDispatchCivilTransfer(
    organizationId: string,
    userId: string,
    input: {
      fromWarehouseId: string;
      toWarehouseId: string;
      projectId?: string;
      vehicleNumber?: string;
      driverName?: string;
      isInterEntitySale?: boolean;
      remarks?: string;
      items: Array<{ materialId: string; quantity: string; unitRate?: string }>;
    }
  ) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException("At least one transfer material is required");
    }

    const res = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [crusherDept, civilDept] = await Promise.all([
        tx.department.findFirst({
          where: { organizationId, code: "CRUSHER" },
          select: { id: true },
        }),
        tx.department.findFirst({
          where: { organizationId, code: "CIVIL" },
          select: { id: true },
        }),
      ]);
      if (!crusherDept || !civilDept) {
        throw new NotFoundException("CRUSHER or CIVIL department not configured");
      }

      const valuation = input.items.reduce(
        (s, it) => s.plus(dec(it.quantity).mul(dec(it.unitRate))),
        new Prisma.Decimal(0)
      );

      const transfer = await tx.interDeptTransfer.create({
        data: {
          organizationId,
          fromDeptId: crusherDept.id,
          toDeptId: civilDept.id,
          fromWarehouseId: input.fromWarehouseId,
          toWarehouseId: input.toWarehouseId,
          projectId: input.projectId || null,
          vehicleNumber: input.vehicleNumber?.trim().toUpperCase() || null,
          driverName: input.driverName?.trim() || null,
          isInterEntitySale: Boolean(input.isInterEntitySale),
          valuationAmount: valuation.toDecimalPlaces(2),
          remarks: input.remarks?.trim() || null,
          status: "IN_TRANSIT",
          requestedById: userId,
          approvedById: userId,
          items: {
            create: input.items.map((it) => ({
              organizationId,
              materialId: it.materialId,
              requestedQty: dec(it.quantity),
              dispatchedQty: dec(it.quantity),
              unitRate: dec(it.unitRate).toDecimalPlaces(2),
            })),
          },
        },
        include: { items: true },
      });

      const outboxIds: string[] = [];
      for (const item of transfer.items) {
        const mv = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: input.fromWarehouseId,
          materialId: item.materialId,
          movementType: "TRANSFER_OUT",
          quantityDelta: new Prisma.Decimal(item.dispatchedQty).neg().toString(),
          referenceType: "INTER_DEPT_TRANSFER",
          referenceId: transfer.id,
          createdById: userId,
        });
        outboxIds.push(...mv.outboxIds);
      }

      outboxIds.push(
        await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.TRANSFER_STATUS_CHANGED,
          `org:${organizationId}`,
          { transferId: transfer.id, status: "IN_TRANSIT" }
        )
      );

      return { transfer, outboxIds };
    });

    await this.outbox.publishAfterCommit(organizationId, res.outboxIds);
    return res.transfer;
  }

  async receiveCivilTransferWithVariance(
    organizationId: string,
    userId: string,
    transferId: string,
    input: {
      items: Array<{
        itemId: string;
        receivedQty: string;
        transitLossQty?: string;
        rejectedQty?: string;
      }>;
    }
  ) {
    const res = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const transfer = await tx.interDeptTransfer.findFirst({
        where: { id: transferId, organizationId },
        include: { items: true },
      });
      if (!transfer) throw new NotFoundException("Transfer not found");
      if (transfer.status !== "IN_TRANSIT") {
        throw new ConflictException(`Transfer must be IN_TRANSIT (current: ${transfer.status})`);
      }

      const itemMap = new Map(transfer.items.map((i) => [i.id, i]));
      const outboxIds: string[] = [];

      for (const line of input.items) {
        const orig = itemMap.get(line.itemId);
        if (!orig) throw new NotFoundException(`Transfer item ${line.itemId} not found`);

        const rec = dec(line.receivedQty);
        const loss = dec(line.transitLossQty);
        const rej = dec(line.rejectedQty);

        if (rec.lt(0) || loss.lt(0) || rej.lt(0)) {
          throw new BadRequestException("Quantities cannot be negative");
        }
        if (rec.plus(loss).plus(rej).gt(orig.requestedQty)) {
          throw new ConflictException("Received + loss + rejected exceeds requested transfer qty");
        }

        await tx.interDeptTransferItem.update({
          where: { id: orig.id },
          data: {
            receivedQty: rec,
            transitLossQty: loss,
            rejectedQty: rej,
          },
        });

        if (rec.gt(0)) {
          const mv = await this.inventory.postMovementInTx(tx, {
            organizationId,
            warehouseId: transfer.toWarehouseId,
            materialId: orig.materialId,
            movementType: "TRANSFER_IN",
            quantityDelta: rec.toString(),
            referenceType: "INTER_DEPT_TRANSFER_RECEIPT",
            referenceId: transfer.id,
            createdById: userId,
          });
          outboxIds.push(...mv.outboxIds);
        }

        // Return rejected material back to Crusher finished yard
        if (rej.gt(0)) {
          const mvRet = await this.inventory.postMovementInTx(tx, {
            organizationId,
            warehouseId: transfer.fromWarehouseId,
            materialId: orig.materialId,
            movementType: "TRANSFER_IN",
            quantityDelta: rej.toString(),
            referenceType: "INTER_DEPT_TRANSFER_RETURN",
            referenceId: transfer.id,
            createdById: userId,
          });
          outboxIds.push(...mvRet.outboxIds);
        }
      }

      const updated = await tx.interDeptTransfer.update({
        where: { id: transfer.id },
        data: { status: "RECEIVED", version: { increment: 1 } },
      });

      outboxIds.push(
        await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.TRANSFER_STATUS_CHANGED,
          `org:${organizationId}`,
          { transferId: transfer.id, status: "RECEIVED" }
        )
      );

      return { updated, outboxIds };
    });

    await this.outbox.publishAfterCommit(organizationId, res.outboxIds);
    return res.updated;
  }

  async getGpsOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [providers, devices, geofences] = await Promise.all([
        tx.gpsProvider.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" } }),
        tx.gpsDevice.findMany({
          where: { organizationId },
          include: {
            provider: { select: { name: true, protocolType: true, isDemoMode: true } },
            vehicle: { select: { registrationNo: true, model: true, operationalStatus: true } },
          },
          orderBy: { createdAt: "desc" },
        }),
        tx.gpsGeofence.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" } }),
      ]);
      return { providers, devices, geofences };
    });
  }

  async createGpsProvider(
    organizationId: string,
    input: {
      name: string;
      protocolType: string;
      endpointUrl?: string;
      isDemoMode?: boolean;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.gpsProvider.create({
        data: {
          organizationId,
          name: input.name.trim(),
          protocolType: input.protocolType || "WEBHOOK_JSON",
          endpointUrl: input.endpointUrl?.trim() || null,
          isDemoMode: Boolean(input.isDemoMode),
        },
      })
    );
  }

  async registerGpsDevice(
    organizationId: string,
    input: {
      providerId?: string;
      vehicleId?: string;
      deviceImei: string;
      simNumber?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const imei = input.deviceImei.trim();
      const dup = await tx.gpsDevice.findUnique({
        where: { organizationId_deviceImei: { organizationId, deviceImei: imei } },
        select: { id: true },
      });
      if (dup) throw new ConflictException(`GPS IMEI ${imei} already registered`);

      return tx.gpsDevice.create({
        data: {
          organizationId,
          providerId: input.providerId || null,
          vehicleId: input.vehicleId || null,
          deviceImei: imei,
          simNumber: input.simNumber?.trim() || null,
          connectivityStatus: "OFFLINE",
        },
      });
    });
  }

  async createGeofence(
    organizationId: string,
    input: {
      name: string;
      zoneType: string;
      latitude: string;
      longitude: string;
      radiusMeters?: number;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.gpsGeofence.create({
        data: {
          organizationId,
          name: input.name.trim(),
          zoneType: input.zoneType || "CRUSHER_PLANT",
          latitude: dec(input.latitude),
          longitude: dec(input.longitude),
          radiusMeters: input.radiusMeters ?? 300,
        },
      })
    );
  }

  async ingestGpsPing(
    organizationId: string,
    input: {
      deviceId: string;
      latitude: string;
      longitude: string;
      speedKmh: string;
      ignitionOn?: boolean;
      locationName?: string;
      isDemoData?: boolean;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const dev = await tx.gpsDevice.findFirst({
        where: { id: input.deviceId, organizationId },
        include: { provider: { select: { isDemoMode: true } } },
      });
      if (!dev) throw new NotFoundException("GPS device not found");

      const demoFlag = Boolean(input.isDemoData || dev.provider?.isDemoMode);
      const lat = dec(input.latitude);
      const lon = dec(input.longitude);
      const spd = dec(input.speedKmh);

      await tx.gpsLocationRecord.create({
        data: {
          organizationId,
          deviceId: dev.id,
          latitude: lat,
          longitude: lon,
          speedKmh: spd,
          ignitionOn: input.ignitionOn ?? true,
          isDemoData: demoFlag,
        },
      });

      return tx.gpsDevice.update({
        where: { id: dev.id },
        data: {
          connectivityStatus: "ONLINE",
          lastLatitude: lat,
          lastLongitude: lon,
          lastSpeedKmh: spd,
          ignitionOn: input.ignitionOn ?? true,
          lastLocationName: input.locationName?.trim() || null,
          lastPingAt: new Date(),
          isDemoData: demoFlag,
        },
      });
    });
  }

  async getReportSuite(
    organizationId: string,
    suite: ReportSuite,
    dateFrom?: string,
    dateTo?: string
  ): Promise<{
    suite: ReportSuite;
    columns: string[];
    rows: Array<Array<string | number>>;
  }> {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const inRange = (d: Date) => {
        const s = d.toISOString().slice(0, 10);
        if (dateFrom && s < dateFrom) return false;
        if (dateTo && s > dateTo) return false;
        return true;
      };

      if (suite === "PURCHASES") {
        const recs = await tx.sourcingRecord.findMany({
          where: { organizationId },
          include: {
            supplier: { select: { name: true } },
            source: { select: { name: true } },
            items: { include: { material: { select: { name: true } } } },
          },
          orderBy: { purchaseDate: "desc" },
        });
        const filtered = recs.filter((r) => inRange(r.purchaseDate));
        return {
          suite,
          columns: ["Reference", "Date", "Mode", "Supplier / Own Source", "Material", "Vehicle", "Total Cost (INR)", "Status"],
          rows: filtered.map((r) => [
            r.referenceNo,
            r.purchaseDate.toISOString().slice(0, 10),
            r.sourcingMode,
            r.supplier?.name || r.source?.name || "Own Source",
            r.items
              .map(
                (i) =>
                  `${i.material?.name || i.itemDescription || "Additional Material"} (${i.receivedQty} ${i.unitCode})`
              )
              .join("; "),
            r.vehicleNumber || "—",
            r.totalAcquisitionCost.toFixed(2),
            r.status,
          ]),
        };
      }

      if (suite === "PRODUCTION") {
        const batches = await tx.crusherProductionBatch.findMany({
          where: { organizationId },
          include: {
            inputs: { include: { material: { select: { name: true } } } },
            outputs: { include: { material: { select: { name: true } } } },
          },
          orderBy: { productionDate: "desc" },
        });
        return {
          suite,
          columns: ["Batch #", "Date", "Shift", "Hours", "Inputs", "Outputs", "Yield %", "Batch Cost (INR)", "Status"],
          rows: batches
            .filter((b) => inRange(b.productionDate))
            .map((b) => [
              b.batchNumber,
              b.productionDate.toISOString().slice(0, 10),
              b.shift,
              b.crusherRunningHours.toFixed(2),
              b.inputs.map((i) => `${i.material.name} ${i.quantityConsumed} ${i.unitCode}`).join("; "),
              b.outputs.map((o) => `${o.material.name} ${o.quantityProduced} ${o.unitCode}`).join("; "),
              b.hasMixedUnits ? "Mixed Units" : b.yieldPercent?.toFixed(2) ?? "—",
              b.totalBatchCost.toFixed(2),
              b.status,
            ]),
        };
      }

      if (suite === "VEHICLES") {
        const trips = await tx.vehicleTrip.findMany({
          where: { organizationId },
          include: { material: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        });
        return {
          suite,
          columns: ["Trip #", "Vehicle", "Ownership", "Purpose", "Route", "Material", "Qty", "Distance (km)", "Status"],
          rows: trips.map((t) => [
            t.tripNumber,
            t.vehicleNumber,
            t.vehicleOwnership,
            t.tripPurpose,
            `${t.sourceLocation || "—"} -> ${t.destinationLocation || "—"}`,
            t.material?.name || "—",
            t.quantityCarried ? `${t.quantityCarried} ${t.unitCode || ""}` : "—",
            t.distanceTravelled?.toFixed(2) ?? "—",
            t.status,
          ]),
        };
      }

      if (suite === "FUEL") {
        const issues = await tx.fuelIssue.findMany({
          where: { organizationId },
          include: {
            tank: { select: { code: true } },
            vehicle: { select: { registrationNo: true } },
            machinery: { select: { name: true } },
          },
          orderBy: { issuedAt: "desc" },
        });
        return {
          suite,
          columns: ["Issue #", "Date", "Tank", "Target", "Asset", "Litres", "Est. Cost (INR)", "Flag"],
          rows: issues
            .filter((f) => inRange(f.issuedAt))
            .map((f) => [
              f.issueNumber,
              f.issuedAt.toISOString().slice(0, 10),
              f.tank.code,
              f.targetType,
              f.vehicle?.registrationNo || f.machinery?.name || "—",
              f.quantityLitres.toFixed(2),
              f.estimatedCost.toFixed(2),
              f.abnormalFlag ? "ABNORMAL" : "NORMAL",
            ]),
        };
      }

      if (suite === "SALES") {
        const dispatches = await tx.salesDispatch.findMany({
          where: { organizationId },
          include: {
            customer: { select: { name: true } },
            items: { include: { material: { select: { name: true } } } },
          },
          orderBy: { dispatchDate: "desc" },
        });
        return {
          suite,
          columns: ["Sl. No", "Dispatch #", "Challan", "Date", "Customer", "Vehicle", "Materials", "Amount (INR)", "Status"],
          rows: dispatches
            .filter((d) => inRange(d.dispatchDate))
            .map((d) => [
              d.serialNo || "—",
              d.dispatchNumber,
              d.supplyChallanNo || d.challanNumber,
              d.dispatchDate.toISOString().slice(0, 10),
              d.customer.name,
              d.vehicleNumber,
              d.items.map((i) => `${i.material.name} (${i.dispatchedQty} ${i.unitCode})`).join("; "),
              (
                d.items.reduce((s, i) => s + Number(i.totalLineAmount), 0) +
                Number(d.transportCharges)
              ).toFixed(2),
              d.status,
            ]),
        };
      }

      if (suite === "FINANCIAL") {
        const exps = await tx.expense.findMany({
          where: { organizationId },
          orderBy: { expenseDate: "desc" },
        });
        return {
          suite,
          columns: ["Expense #", "Date", "Category", "Bucket", "Description", "Amount (INR)", "Approval"],
          rows: exps
            .filter((e) => inRange(e.expenseDate))
            .map((e) => [
              e.expenseNumber || "EXP",
              e.expenseDate.toISOString().slice(0, 10),
              e.category,
              e.costBucket,
              e.description,
              e.amount.toFixed(2),
              e.approvalStatus,
            ]),
        };
      }

      if (suite === "EMPLOYEES") {
        const salaries = await tx.salaryRecord.findMany({
          where: { organizationId },
          include: { employee: { select: { employeeCode: true, fullName: true, roleTitle: true } } },
          orderBy: { salaryMonth: "desc" },
        });
        return {
          suite,
          columns: ["Month", "Code", "Employee", "Designation", "Basic (INR)", "OT (INR)", "Adv. Adj.", "Net Salary (INR)", "Paid (INR)", "Status"],
          rows: salaries.map((s) => [
            s.salaryMonth,
            s.employee.employeeCode,
            s.employee.fullName,
            s.employee.roleTitle,
            s.basicSalary.toFixed(2),
            s.overtimeAmount.toFixed(2),
            s.advanceAdjusted.toFixed(2),
            s.netSalary.toFixed(2),
            s.paidAmount.toFixed(2),
            s.paymentStatus,
          ]),
        };
      }

      // COMPLIANCE
      const docs = await tx.complianceDocument.findMany({
        where: { organizationId },
        orderBy: { expiryDate: "asc" },
      });
      return {
        suite,
        columns: ["Category", "Title", "Number", "Authority", "Expiry Date", "Renewal Fee (INR)", "Status"],
        rows: docs.map((d) => [
          d.categoryCode,
          d.title,
          d.registrationNumber || "—",
          d.issuingAuthority || "—",
          d.expiryDate ? d.expiryDate.toISOString().slice(0, 10) : "Permanent",
          d.renewalCost.toFixed(2),
          computeComplianceDocStatus(d.expiryDate, d.isUnderRenewal, d.expiryDate !== null),
        ]),
      };
    });
  }

  async exportReportCsv(
    organizationId: string,
    suite: ReportSuite,
    dateFrom?: string,
    dateTo?: string
  ) {
    const data = await this.getReportSuite(organizationId, suite, dateFrom, dateTo);
    const lines = [
      data.columns.map(escapeCsvCell).join(","),
      ...data.rows.map((r) => r.map(escapeCsvCell).join(",")),
    ];
    return {
      filename: `crusher_${suite.toLowerCase()}_report_${new Date().toISOString().slice(0, 10)}.csv`,
      csv: lines.join("\r\n"),
    };
  }

  async getMonthlyRecord(organizationId: string, monthParam?: string) {
    const now = new Date();
    const fallbackMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const rawMonth = (monthParam || "").trim();
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(rawMonth);
    const month = match ? rawMonth : fallbackMonth;
    const year = Number(month.slice(0, 4));
    const monIdx = Number(month.slice(5, 7)) - 1;
    const lastDay = new Date(Date.UTC(year, monIdx + 1, 0)).getUTCDate();
    const dateFrom = `${month}-01`;
    const dateTo = `${month}-${String(lastDay).padStart(2, "0")}`;
    const startUtc = new Date(`${dateFrom}T00:00:00.000Z`);
    const endUtc = new Date(`${dateTo}T23:59:59.999Z`);
    const monthLabel = new Date(Date.UTC(year, monIdx, 1)).toLocaleDateString("en-IN", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [
        firmProfile,
        dispatches,
        sourcingRecords,
        customers,
        invoices,
        customerPayments,
        salesReturns,
        suppliers,
        purchaseInvoices,
        supplierPayments,
        purchaseReturns,
      ] = await Promise.all([
        tx.firmProfile.findUnique({ where: { organizationId } }),
        tx.salesDispatch.findMany({
          where: {
            organizationId,
            status: { not: "CANCELLED" },
            dispatchDate: { gte: startUtc, lte: endUtc },
          },
          include: {
            customer: { select: { id: true, name: true, code: true } },
            items: {
              include: {
                material: { select: { name: true, code: true } },
              },
            },
            invoiceAllocations: {
              include: {
                invoice: {
                  select: {
                    invoiceNumber: true,
                    totalAmount: true,
                    paidAmount: true,
                    taxAmount: true,
                    status: true,
                  },
                },
              },
            },
          },
          orderBy: [{ dispatchDate: "asc" }, { createdAt: "asc" }],
        }),
        tx.sourcingRecord.findMany({
          where: {
            organizationId,
            status: { not: "CANCELLED" },
            purchaseDate: { gte: startUtc, lte: endUtc },
          },
          include: {
            supplier: { select: { id: true, name: true } },
            source: { select: { name: true } },
            items: {
              include: {
                material: { select: { name: true, code: true } },
              },
            },
            purchaseInvoice: {
              select: {
                invoiceNumber: true,
                totalAmount: true,
                paidAmount: true,
                creditedAmount: true,
                status: true,
              },
            },
          },
          orderBy: [{ purchaseDate: "asc" }, { createdAt: "asc" }],
        }),
        tx.businessParty.findMany({
          where: { organizationId, isCustomer: true },
          select: {
            id: true,
            code: true,
            name: true,
            businessName: true,
            phone: true,
            openingBalance: true,
          },
          orderBy: { name: "asc" },
        }),
        tx.invoice.findMany({
          where: {
            organizationId,
            status: { notIn: ["CANCELLED", "VOID"] },
            createdAt: { lte: endUtc },
          },
          select: {
            customerId: true,
            invoiceNumber: true,
            customerName: true,
            vehicleNumbers: true,
            subtotal: true,
            discountAmount: true,
            transportCharges: true,
            royaltyCharges: true,
            totalAmount: true,
            paidAmount: true,
            taxAmount: true,
            status: true,
            createdAt: true,
            items: {
              select: {
                description: true,
                quantity: true,
                unitCode: true,
                unitRate: true,
              },
            },
            dispatchAllocations: {
              select: { dispatchId: true },
            },
          },
        }),
        tx.customerPayment.findMany({
          where: {
            organizationId,
            status: "POSTED",
            paymentDate: { lte: endUtc },
          },
          include: {
            customer: { select: { id: true, name: true } },
          },
          orderBy: [{ paymentDate: "asc" }, { createdAt: "asc" }],
        }),
        tx.salesReturn.findMany({
          where: {
            organizationId,
            createdAt: { lte: endUtc },
          },
          select: {
            customerId: true,
            totalCreditAmount: true,
            createdAt: true,
          },
        }),
        tx.businessParty.findMany({
          where: { organizationId, isSupplier: true },
          select: {
            id: true,
            code: true,
            name: true,
            phone: true,
            openingBalance: true,
          },
          orderBy: { name: "asc" },
        }),
        tx.purchaseInvoice.findMany({
          where: {
            organizationId,
            status: { not: "CANCELLED" },
            invoiceDate: { lte: endUtc },
          },
          select: {
            supplierId: true,
            invoiceDate: true,
            totalAmount: true,
            paidAmount: true,
            creditedAmount: true,
          },
        }),
        tx.supplierPayment.findMany({
          where: {
            organizationId,
            paymentDate: { lte: endUtc },
          },
          select: {
            supplierId: true,
            amount: true,
            method: true,
            paymentDate: true,
          },
        }),
        tx.purchaseReturn?.findMany
          ? tx.purchaseReturn.findMany({
              where: {
                organizationId,
                returnDate: { lte: endUtc },
              },
              select: {
                supplierId: true,
                creditNoteAmount: true,
                returnDate: true,
              },
            })
          : Promise.resolve([]),
      ]);

      const firm = {
        firmName: firmProfile?.firmName || "JADUMONI STONE CRUSHER",
        address: firmProfile?.address || "DIPA, DIST.- LOWER SIANG (A.P.)",
        contactPhones: firmProfile?.contactPhones || "Mob.- 7002435921, 8822885116",
        gstin: firmProfile?.gstin || null,
      };

      const dispatchSalesRecords = dispatches.map((d) => {
        const itemsSubtotal = d.items.reduce(
          (s, i) => s.plus(i.lineAmount).minus(i.discountAmount),
          new Prisma.Decimal(0)
        );
        const gstDec = d.items.reduce((s, i) => s.plus(i.taxAmount), new Prisma.Decimal(0));
        const extraCharges = new Prisma.Decimal(d.transportCharges).plus(d.royaltyCharges);
        const dispatchTotal = d.items
          .reduce((s, i) => s.plus(i.totalLineAmount), new Prisma.Decimal(0))
          .plus(extraCharges);
        const linkedInv = d.invoiceAllocations[0]?.invoice ?? null;
        const paidDec = linkedInv
          ? Prisma.Decimal.min(dispatchTotal, new Prisma.Decimal(linkedInv.paidAmount))
          : new Prisma.Decimal(0);
        const dueDec = Prisma.Decimal.max(new Prisma.Decimal(0), dispatchTotal.minus(paidDec));

        return {
          date: d.dispatchDate.toISOString().slice(0, 10),
          serialNo: d.serialNo || d.dispatchNumber,
          dispatchNumber: d.dispatchNumber,
          challanNumber: d.supplyChallanNo || d.challanNumber,
          transitDocNo: d.transitDocNo || "",
          customerName: d.customer?.name || "Customer",
          vehicleNumber: d.vehicleNumber,
          driverName: d.driverName || "",
          materialsSummary: d.items
            .map(
              (i) =>
                `${i.material?.name || "Material"} (${Number(i.dispatchedQty)} ${i.unitCode} @ ${Number(i.approvedRate)})`
            )
            .join("; "),
          subtotalRs: itemsSubtotal.toFixed(2),
          gstRs: gstDec.toFixed(2),
          transportRoyaltyRs: extraCharges.toFixed(2),
          totalAmountRs: dispatchTotal.toFixed(2),
          paidAmountRs: paidDec.toFixed(2),
          balanceDueRs: dueDec.toFixed(2),
          status: linkedInv?.status || d.status,
        };
      });

      const standaloneInvoiceSales = invoices
        .filter(
          (inv) =>
            Array.isArray(inv.dispatchAllocations) &&
            inv.dispatchAllocations.length === 0 &&
            inv.createdAt >= startUtc &&
            inv.createdAt <= endUtc
        )
        .map((inv) => {
          const itemsSub = new Prisma.Decimal(inv.subtotal ?? 0).minus(
            inv.discountAmount ?? 0
          );
          const gstDec = new Prisma.Decimal(inv.taxAmount ?? 0);
          const extra = new Prisma.Decimal(inv.transportCharges ?? 0).plus(
            inv.royaltyCharges ?? 0
          );
          const total = new Prisma.Decimal(inv.totalAmount);
          const paid = Prisma.Decimal.min(total, new Prisma.Decimal(inv.paidAmount));
          const due = Prisma.Decimal.max(new Prisma.Decimal(0), total.minus(paid));
          return {
            date: inv.createdAt.toISOString().slice(0, 10),
            serialNo: inv.invoiceNumber,
            dispatchNumber: inv.invoiceNumber,
            challanNumber: inv.invoiceNumber,
            transitDocNo: "",
            customerName: inv.customerName || "Customer",
            vehicleNumber: inv.vehicleNumbers || "",
            driverName: "",
            materialsSummary: (inv.items ?? [])
              .map(
                (i) =>
                  `${i.description} (${Number(i.quantity)} ${i.unitCode} @ ${Number(i.unitRate)})`
              )
              .join("; "),
            subtotalRs: itemsSub.toFixed(2),
            gstRs: gstDec.toFixed(2),
            transportRoyaltyRs: extra.toFixed(2),
            totalAmountRs: total.toFixed(2),
            paidAmountRs: paid.toFixed(2),
            balanceDueRs: due.toFixed(2),
            status: inv.status,
          };
        });

      const salesRecords = [...dispatchSalesRecords, ...standaloneInvoiceSales].sort(
        (a, b) => a.date.localeCompare(b.date)
      );

      const purchaseRecords = sourcingRecords.map((r) => {
        const extraDec = new Prisma.Decimal(r.transportCharges)
          .plus(r.loadingCharges)
          .plus(r.royaltyCharges)
          .plus(r.extractionExpenses)
          .plus(r.labourExpenses)
          .plus(r.otherCharges);
        const totalCost = new Prisma.Decimal(r.totalAcquisitionCost);
        const paidDec = r.purchaseInvoice
          ? new Prisma.Decimal(r.purchaseInvoice.paidAmount)
          : new Prisma.Decimal(0);
        const payableDueDec = r.purchaseInvoice
          ? Prisma.Decimal.max(
              new Prisma.Decimal(0),
              new Prisma.Decimal(r.purchaseInvoice.totalAmount)
                .minus(r.purchaseInvoice.paidAmount)
                .minus(r.purchaseInvoice.creditedAmount ?? 0)
            )
          : new Prisma.Decimal(0);

        return {
          date: r.purchaseDate.toISOString().slice(0, 10),
          referenceNo: r.referenceNo,
          sourcingMode: r.sourcingMode,
          supplierOrSource:
            r.supplier?.name || r.source?.name || r.sourceLocation || "Own Quarry",
          vehicleNumber: r.vehicleNumber || "",
          royaltyChallanNo: r.royaltyChallanNo || r.transitDocNo || "",
          materialsSummary: r.items
            .map(
              (i) =>
                `${i.material?.name || i.itemDescription || "Material"} (${Number(i.receivedQty)} ${i.unitCode})`
            )
            .join("; "),
          materialValueRs: new Prisma.Decimal(r.materialValue).toFixed(2),
          extraChargesRs: extraDec.toFixed(2),
          taxRs: new Prisma.Decimal(r.taxAmount).toFixed(2),
          totalCostRs: totalCost.toFixed(2),
          paidAmountRs: paidDec.toFixed(2),
          payableDueRs: payableDueDec.toFixed(2),
          status: r.purchaseInvoice?.status || r.status,
        };
      });

      const monthReceipts = customerPayments.filter(
        (p) => p.paymentDate >= startUtc && p.paymentDate <= endUtc
      );
      const paymentReceipts = monthReceipts.map((p) => ({
        date: p.paymentDate.toISOString().slice(0, 10),
        paymentNumber: p.paymentNumber,
        customerName: p.customer?.name || "Customer",
        paymentMethod: p.paymentMethod,
        transactionRef: p.transactionRef || "",
        amountRs: new Prisma.Decimal(p.amountReceived).toFixed(2),
      }));

      const customerCreditSummary = customers
        .map((c) => {
          const custInvs = invoices.filter((i) => i.customerId === c.id);
          const custPays = customerPayments.filter((p) => p.customerId === c.id);
          const custRets = salesReturns.filter((r) => r.customerId === c.id);

          const priorInvs = custInvs
            .filter((i) => i.createdAt < startUtc)
            .reduce((s, i) => s.plus(i.totalAmount), new Prisma.Decimal(0));
          const priorPays = custPays
            .filter((p) => p.paymentDate < startUtc)
            .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0));
          const priorRets = custRets
            .filter((r) => r.createdAt < startUtc)
            .reduce((s, r) => s.plus(r.totalCreditAmount), new Prisma.Decimal(0));
          const openingDue = new Prisma.Decimal(c.openingBalance)
            .plus(priorInvs)
            .minus(priorPays)
            .minus(priorRets);

          const monthSales = custInvs
            .filter((i) => i.createdAt >= startUtc && i.createdAt <= endUtc)
            .reduce((s, i) => s.plus(i.totalAmount), new Prisma.Decimal(0));
          const monthCash = custPays
            .filter(
              (p) =>
                p.paymentDate >= startUtc &&
                p.paymentDate <= endUtc &&
                p.paymentMethod === "CASH"
            )
            .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0));
          const monthBankUpi = custPays
            .filter(
              (p) =>
                p.paymentDate >= startUtc &&
                p.paymentDate <= endUtc &&
                p.paymentMethod !== "CASH"
            )
            .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0));
          const monthRets = custRets
            .filter((r) => r.createdAt >= startUtc && r.createdAt <= endUtc)
            .reduce((s, r) => s.plus(r.totalCreditAmount), new Prisma.Decimal(0));

          const monthTotalPaid = monthCash.plus(monthBankUpi);
          const closingDue = openingDue
            .plus(monthSales)
            .minus(monthTotalPaid)
            .minus(monthRets);

          return {
            code: c.code,
            name: c.businessName || c.name,
            phone: c.phone || "",
            openingDueRs: openingDue.toFixed(2),
            monthSalesRs: monthSales.toFixed(2),
            monthCashPaidRs: monthCash.toFixed(2),
            monthBankUpiPaidRs: monthBankUpi.toFixed(2),
            monthTotalPaidRs: monthTotalPaid.toFixed(2),
            closingDueRs: closingDue.toFixed(2),
          };
        })
        .filter(
          (row) =>
            Number(row.monthSalesRs) !== 0 ||
            Number(row.monthTotalPaidRs) !== 0 ||
            Math.abs(Number(row.closingDueRs)) > 0.009
        );

      const monthSupplierPayments = supplierPayments.filter(
        (p) => p.paymentDate >= startUtc && p.paymentDate <= endUtc
      );

      const supplierCreditSummary = suppliers
        .map((s) => {
          const supInvs = purchaseInvoices.filter((p) => p.supplierId === s.id);
          const supPays = supplierPayments.filter((p) => p.supplierId === s.id);
          const supRets = purchaseReturns.filter((r) => r.supplierId === s.id);
          const monthPurchases = supInvs
            .filter((p) => p.invoiceDate >= startUtc && p.invoiceDate <= endUtc)
            .reduce((acc, p) => acc.plus(p.totalAmount), new Prisma.Decimal(0));
          const monthPaid = monthSupplierPayments
            .filter((p) => p.supplierId === s.id)
            .reduce((acc, p) => acc.plus(p.amount), new Prisma.Decimal(0));
          const totalInvoicedToEnd = supInvs.reduce(
            (acc, p) => acc.plus(p.totalAmount),
            new Prisma.Decimal(0)
          );
          const totalPaidToEnd = supPays.reduce(
            (acc, p) => acc.plus(p.amount),
            new Prisma.Decimal(0)
          );
          const totalReturnsToEnd = supRets.reduce(
            (acc, r) => acc.plus(r.creditNoteAmount),
            new Prisma.Decimal(0)
          );
          const closingPayable = new Prisma.Decimal(s.openingBalance ?? 0)
            .plus(totalInvoicedToEnd)
            .minus(totalPaidToEnd)
            .minus(totalReturnsToEnd);
          return {
            code: s.code,
            name: s.name,
            phone: s.phone || "",
            monthPurchasesRs: monthPurchases.toFixed(2),
            monthPaidRs: monthPaid.toFixed(2),
            closingPayableDueRs: Prisma.Decimal.max(
              new Prisma.Decimal(0),
              closingPayable
            ).toFixed(2),
          };
        })
        .filter(
          (row) =>
            Number(row.monthPurchasesRs) !== 0 ||
            Number(row.monthPaidRs) !== 0 ||
            Number(row.closingPayableDueRs) > 0
        );

      const sumDec = (vals: string[]) =>
        vals.reduce((acc, v) => acc.plus(v || 0), new Prisma.Decimal(0));

      const salesTaxableRs = sumDec(salesRecords.map((r) => r.subtotalRs));
      const salesGstRs = sumDec(salesRecords.map((r) => r.gstRs));
      const salesTotalRs = sumDec(salesRecords.map((r) => r.totalAmountRs));
      const cashCollectedRs = monthReceipts
        .filter((p) => p.paymentMethod === "CASH")
        .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0));
      const bankUpiCollectedRs = monthReceipts
        .filter((p) => p.paymentMethod !== "CASH")
        .reduce((s, p) => s.plus(p.amountReceived), new Prisma.Decimal(0));
      const totalCollectedRs = cashCollectedRs.plus(bankUpiCollectedRs);

      const purchasesMaterialRs = sumDec(purchaseRecords.map((r) => r.materialValueRs));
      const purchasesTotalCostRs = sumDec(purchaseRecords.map((r) => r.totalCostRs));
      const supplierPaidInMonthRs = monthSupplierPayments.reduce(
        (s, p) => s.plus(p.amount),
        new Prisma.Decimal(0)
      );

      const totalCustomerCreditDueRs = customerCreditSummary.reduce((s, r) => {
        const val = new Prisma.Decimal(r.closingDueRs);
        return val.gt(0) ? s.plus(val) : s;
      }, new Prisma.Decimal(0));
      const totalSupplierPayableDueRs = sumDec(
        supplierCreditSummary.map((r) => r.closingPayableDueRs)
      );

      return {
        month,
        monthLabel,
        dateFrom,
        dateTo,
        firm,
        summary: {
          salesCount: salesRecords.length,
          salesTaxableRs: salesTaxableRs.toFixed(2),
          salesGstRs: salesGstRs.toFixed(2),
          salesTotalRs: salesTotalRs.toFixed(2),
          collectionsCount: paymentReceipts.length,
          cashCollectedRs: cashCollectedRs.toFixed(2),
          bankUpiCollectedRs: bankUpiCollectedRs.toFixed(2),
          totalCollectedRs: totalCollectedRs.toFixed(2),
          purchasesCount: purchaseRecords.length,
          purchasesMaterialRs: purchasesMaterialRs.toFixed(2),
          purchasesTotalCostRs: purchasesTotalCostRs.toFixed(2),
          supplierPaidInMonthRs: supplierPaidInMonthRs.toFixed(2),
          totalCustomerCreditDueRs: totalCustomerCreditDueRs.toFixed(2),
          totalSupplierPayableDueRs: totalSupplierPayableDueRs.toFixed(2),
        },
        salesRecords,
        purchaseRecords,
        customerCreditSummary,
        paymentReceipts,
        supplierCreditSummary,
      };
    });
  }

  async listAuditLogs(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const logs = await tx.auditLog.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
        take: 150,
      });
      const actorIds = Array.from(
        new Set(logs.map((l) => l.actorId).filter((id): id is string => Boolean(id)))
      );
      const users =
        actorIds.length > 0
          ? await tx.user.findMany({
              where: { organizationId, id: { in: actorIds } },
              select: { id: true, email: true, fullName: true },
            })
          : [];
      const uMap = new Map(users.map((u) => [u.id, u]));
      return logs.map((l) => ({
        ...l,
        actor: l.actorId ? uMap.get(l.actorId) ?? null : null,
      }));
    });
  }
}
