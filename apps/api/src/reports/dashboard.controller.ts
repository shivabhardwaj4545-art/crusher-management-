import {
  Controller,
  Get,
  Header,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { Prisma } from "@prisma/client";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CRUSHER_ROLE_DEFINITIONS } from "../crusher-config/crusher-rbac.constants";
import { PrismaService } from "../prisma/prisma.service";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";

export type DashboardRange = "today" | "7d" | "30d" | "fy";

@Controller("api/v1/dashboard")
@UseGuards(AuthGuard, PermissionsGuard)
export class DashboardController {
  constructor(private readonly prisma: PrismaService) { }

  @Get("overview")
  @RequirePermission("dashboard", "read")
  @Header("Cache-Control", "private, no-store")
  async overview(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("range") _rangeParam?: string
  ) {
    const orgId = req.user.organizationId;

    return this.prisma.runInTenantTransaction(orgId, async (tx) => {
      const todayStr = new Date().toISOString().slice(0, 10);
      const todayDate = new Date(todayStr);
      const crusherRoleCodes = CRUSHER_ROLE_DEFINITIONS.map((r) => r.code);

      const [
        departments,
        projects,
        employeeLogins,
        recentDprs,
        todayDprs,
        crusherSourcingRecent,
        crusherProductionRecent,
        crusherDispatchesRecent,
        crusherPaymentsToday,
        crusherAttendanceToday,
        crusherBalances,
        crusherFuelTanks,
        crusherInvoices,
        crusherCustomerPaymentsAll,
        crusherSalesReturns,
        crusherCustomers,
      ] = await Promise.all([
        tx.department.findMany({
          where: { organizationId: orgId },
          select: { id: true, code: true, name: true },
          orderBy: { code: "asc" },
        }),
        tx.project.findMany({
          where: { organizationId: orgId },
          include: {
            department: { select: { id: true, code: true, name: true } },
            _count: { select: { assignments: true, dprs: true } },
          },
          orderBy: [{ deadlineDate: "asc" }, { createdAt: "desc" }],
          take: 150,
        }),
        tx.user.findMany({
          where: {
            organizationId: orgId,
            isActive: true,
            roleAssignments: {
              some: {
                role: { code: { in: ["SITE_EMPLOYEE", ...crusherRoleCodes] } },
              },
            },
          },
          select: {
            id: true,
            roleAssignments: {
              select: {
                role: { select: { code: true } },
                department: { select: { code: true } },
              },
            },
          },
        }),
        tx.dailyProgressReport.findMany({
          where: { organizationId: orgId },
          include: {
            project: {
              select: {
                id: true,
                code: true,
                name: true,
                department: { select: { code: true, name: true } },
              },
            },
            submittedBy: { select: { id: true, fullName: true, email: true } },
            usages: {
              include: {
                material: {
                  select: {
                    code: true,
                    name: true,
                    unit: { select: { code: true } },
                  },
                },
              },
            },
          },
          orderBy: [{ reportDate: "desc" }, { createdAt: "desc" }],
          take: 15,
        }),
        tx.dailyProgressReport.findMany({
          where: {
            organizationId: orgId,
            reportDate: todayDate,
          },
          select: {
            id: true,
            labourCount: true,
            project: { select: { department: { select: { code: true } } } },
          },
        }),
        tx.sourcingRecord.findMany({
          where: { organizationId: orgId, status: { not: "CANCELLED" } },
          include: {
            items: { select: { receivedQty: true } },
            supplier: { select: { name: true } },
            source: { select: { name: true } },
          },
          orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
          take: 25,
        }),
        tx.crusherProductionBatch.findMany({
          where: { organizationId: orgId, status: "INVENTORY_POSTED" },
          include: {
            outputs: { select: { quantityProduced: true } },
          },
          orderBy: [{ productionDate: "desc" }, { createdAt: "desc" }],
          take: 25,
        }),
        tx.salesDispatch.findMany({
          where: { organizationId: orgId, status: { not: "CANCELLED" } },
          include: {
            customer: { select: { name: true } },
            items: { select: { dispatchedQty: true, totalLineAmount: true } },
          },
          orderBy: [{ dispatchDate: "desc" }, { createdAt: "desc" }],
          take: 25,
        }),
        tx.customerPayment.findMany({
          where: {
            organizationId: orgId,
            status: "POSTED",
            paymentDate: todayDate,
          },
          select: { amountReceived: true },
        }),
        tx.attendanceRecord.count({
          where: {
            organizationId: orgId,
            workDate: todayDate,
            status: { in: ["PRESENT", "HALF_DAY", "OVERTIME", "LATE"] },
          },
        }),
        tx.inventoryBalance.findMany({
          where: { organizationId: orgId },
          include: { material: { select: { classification: true } } },
        }),
        tx.fuelTank.findMany({
          where: { organizationId: orgId, isActive: true },
          select: { currentBalance: true },
        }),
        tx.invoice.findMany({
          where: {
            organizationId: orgId,
            status: { not: "CANCELLED" },
            customerId: { not: null },
          },
          select: { totalAmount: true, paidAmount: true },
        }),
        tx.customerPayment.findMany({
          where: { organizationId: orgId, status: "POSTED" },
          select: { amountReceived: true },
        }),
        tx.salesReturn.findMany({
          where: { organizationId: orgId },
          select: { totalCreditAmount: true },
        }),
        tx.businessParty.findMany({
          where: { organizationId: orgId, isCustomer: true, isActive: true },
          select: { openingBalance: true },
        }),
      ]);

      const crusherRoleSet = new Set(crusherRoleCodes);
      const crusherTodaySourcing = crusherSourcingRecent.filter(
        (r) => r.purchaseDate.toISOString().slice(0, 10) === todayStr
      );
      const crusherTodayProduction = crusherProductionRecent.filter(
        (b) => b.productionDate.toISOString().slice(0, 10) === todayStr
      );
      const crusherTodayDispatches = crusherDispatchesRecent.filter(
        (d) => d.dispatchDate.toISOString().slice(0, 10) === todayStr
      );

      const crusherSalesTodayRs = crusherTodayDispatches.reduce(
        (sum, d) =>
          sum
            .plus(d.items.reduce((ls, i) => ls.plus(i.totalLineAmount), new Prisma.Decimal(0)))
            .plus(d.transportCharges)
            .plus(d.royaltyCharges ?? 0),
        new Prisma.Decimal(0)
      );
      const crusherCollectionsTodayRs = crusherPaymentsToday.reduce(
        (sum, p) => sum.plus(p.amountReceived),
        new Prisma.Decimal(0)
      );
      const crusherPurchasesTodayRs = crusherTodaySourcing.reduce(
        (sum, r) => sum.plus(r.totalAcquisitionCost),
        new Prisma.Decimal(0)
      );
      const crusherProductionTodayQty = crusherTodayProduction.reduce(
        (sum, b) =>
          sum.plus(b.outputs.reduce((os, o) => os.plus(o.quantityProduced), new Prisma.Decimal(0))),
        new Prisma.Decimal(0)
      );
      const crusherRawStockQty = crusherBalances
        .filter((b) => b.material.classification === "RAW_MATERIAL")
        .reduce((sum, b) => sum.plus(b.quantityOnHand), new Prisma.Decimal(0));
      const crusherFinishedStockQty = crusherBalances
        .filter((b) => b.material.classification === "FINISHED_GOOD")
        .reduce((sum, b) => sum.plus(b.quantityOnHand), new Prisma.Decimal(0));
      const crusherDieselAvailableL = crusherFuelTanks.reduce(
        (sum, t) => sum.plus(t.currentBalance),
        new Prisma.Decimal(0)
      );
      const crusherCustomerOpening = crusherCustomers.reduce(
        (sum, c) => sum.plus(c.openingBalance),
        new Prisma.Decimal(0)
      );
      const crusherTotalInvoiced = crusherInvoices.reduce(
        (sum, inv) => sum.plus(inv.totalAmount),
        new Prisma.Decimal(0)
      );
      const crusherTotalPayments = crusherCustomerPaymentsAll.reduce(
        (sum, p) => sum.plus(p.amountReceived),
        new Prisma.Decimal(0)
      );
      const crusherTotalReturns = crusherSalesReturns.reduce(
        (sum, r) => sum.plus(r.totalCreditAmount),
        new Prisma.Decimal(0)
      );
      const crusherReceivableRs = crusherCustomerOpening
        .plus(crusherTotalInvoiced)
        .minus(crusherTotalPayments)
        .minus(crusherTotalReturns);
      const crusherUpdatesTodayCount =
        crusherTodayDispatches.length +
        crusherTodayProduction.length +
        crusherTodaySourcing.length +
        crusherPaymentsToday.length;
      const crusherWorkersTodayCount = crusherAttendanceToday;

      const deptOrder = ["CIVIL", "ELECTRICAL", "CRUSHER"];
      const sortedDepts = [...departments].sort((a, b) => {
        const ai = deptOrder.indexOf(a.code);
        const bi = deptOrder.indexOf(b.code);
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      });

      const departmentsOverview = sortedDepts.map((dept) => {
        const deptProjects = projects.filter(
          (p) => p.department.code === dept.code
        );
        const ongoing = deptProjects.filter((p) => p.status === "ACTIVE");
        const completed = deptProjects.filter((p) => p.status === "COMPLETED");
        const empCount = employeeLogins.filter((u) =>
          u.roleAssignments.some(
            (r) =>
              r.department?.code === dept.code ||
              (dept.code === "CRUSHER" && crusherRoleSet.has(r.role.code))
          )
        ).length;
        const deptTodayDprs = todayDprs.filter(
          (d) => d.project.department.code === dept.code
        );
        const dprWorkersToday = deptTodayDprs.reduce(
          (sum, d) => sum + d.labourCount,
          0
        );
        const updatesTodayCount =
          dept.code === "CRUSHER"
            ? deptTodayDprs.length + crusherUpdatesTodayCount
            : deptTodayDprs.length;
        const workersTodayCount =
          dept.code === "CRUSHER"
            ? dprWorkersToday + crusherWorkersTodayCount
            : dprWorkersToday;

        return {
          id: dept.id,
          code: dept.code,
          name: dept.name,
          totalProjectsCount: deptProjects.length,
          ongoingProjectsCount: ongoing.length,
          completedProjectsCount: completed.length,
          employeeLoginsCount: empCount,
          updatesTodayCount,
          workersTodayCount,
          ongoingProjects: ongoing.slice(0, 4).map((p) => ({
            id: p.id,
            code: p.code,
            name: p.name,
            status: p.status,
            startDate: p.startDate,
            deadlineDate: p.deadlineDate,
            location: p.location,
            assignedCount: p._count.assignments,
            updatesCount: p._count.dprs,
          })),
        };
      });

      const ongoingProjectsTotal = projects.filter(
        (p) => p.status === "ACTIVE"
      ).length;
      const completedProjectsTotal = projects.filter(
        (p) => p.status === "COMPLETED"
      ).length;
      const workersTodayTotal =
        todayDprs.reduce((sum, d) => sum + d.labourCount, 0) +
        crusherWorkersTodayCount;
      const pendingReviews = recentDprs.filter(
        (d) => d.status === "SUBMITTED"
      ).length;

      const crusherRecentActivity = [
        ...crusherDispatchesRecent.slice(0, 4).map((d) => {
          const qty = d.items.reduce((s, i) => s + Number(i.dispatchedQty), 0);
          const amt =
            d.items.reduce((s, i) => s + Number(i.totalLineAmount), 0) +
            Number(d.transportCharges);
          return {
            module: "Sales & Dispatch",
            title: `Slip #${d.serialNo ?? d.dispatchNumber} • ${d.customer?.name ?? "Customer"}`,
            detail: `${d.vehicleNumber} • ${qty.toFixed(1)} qty`,
            amountRs: amt.toFixed(2),
            date: d.dispatchDate.toISOString().slice(0, 10),
            href: "/crusher/dispatches",
          };
        }),
        ...crusherProductionRecent.slice(0, 4).map((b) => {
          const outQty = b.outputs.reduce((s, o) => s + Number(o.quantityProduced), 0);
          return {
            module: "Production",
            title: `${b.batchNumber} (${b.shift})`,
            detail: `${outQty.toFixed(1)} qty produced • ${b.labourCount} staff`,
            amountRs: Number(b.totalBatchCost ?? 0).toFixed(2),
            date: b.productionDate.toISOString().slice(0, 10),
            href: "/crusher/production",
          };
        }),
        ...crusherSourcingRecent.slice(0, 4).map((r) => {
          const recQty = r.items.reduce((s, i) => s + Number(i.receivedQty), 0);
          const srcName = r.supplier?.name ?? r.source?.name ?? r.sourcingMode;
          return {
            module: "Procurement & Sourcing",
            title: `${r.sourcingMode === "OWN_SOURCE" ? "Own Source" : "Purchase"} • ${srcName}`,
            detail: `${recQty.toFixed(1)} qty received`,
            amountRs: Number(r.totalAcquisitionCost).toFixed(2),
            date: r.purchaseDate.toISOString().slice(0, 10),
            href: "/crusher/purchases",
          };
        }),
      ]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 8);

      return {
        generatedAt: new Date().toISOString(),
        summary: {
          totalProjects: projects.length,
          ongoingProjects: ongoingProjectsTotal,
          completedProjects: completedProjectsTotal,
          employeeLogins: employeeLogins.length,
          updatesToday: todayDprs.length + crusherUpdatesTodayCount,
          workersToday: workersTodayTotal,
          pendingReviews,
        },
        departmentsOverview,
        recentUpdates: recentDprs,
        crusherLive: {
          salesTodayRs: crusherSalesTodayRs.toFixed(2),
          collectionsTodayRs: crusherCollectionsTodayRs.toFixed(2),
          purchasesTodayRs: crusherPurchasesTodayRs.toFixed(2),
          productionTodayQty: crusherProductionTodayQty.toFixed(2),
          dispatchesTodayCount: crusherTodayDispatches.length,
          rawStockQty: crusherRawStockQty.toFixed(2),
          finishedStockQty: crusherFinishedStockQty.toFixed(2),
          dieselAvailableL: crusherDieselAvailableL.toFixed(2),
          receivableRs: crusherReceivableRs.toFixed(2),
          staffPresentToday: crusherWorkersTodayCount,
          recentActivity: crusherRecentActivity,
        },
      };
    });
  }
}
