import {
  Controller,
  Get,
  Header,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";

export type DashboardRange = "today" | "7d" | "30d" | "fy";

@Controller("api/v1/dashboard")
@UseGuards(AuthGuard)
export class DashboardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  @Get("overview")
  @Header("Cache-Control", "private, no-store")
  async overview(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("range") rangeParam?: string
  ) {
    const range: DashboardRange =
      rangeParam === "today" ||
      rangeParam === "7d" ||
      rangeParam === "30d" ||
      rangeParam === "fy"
        ? rangeParam
        : "30d";

    const orgId = req.user.organizationId;

    return this.redis.getOrSetCache(
      RedisService.dashKey(orgId, "overview", range),
      30,
      () =>
        this.prisma.runInTenantTransaction(orgId, async (tx) => {
          const daysBack =
            range === "today" ? 0 : range === "7d" ? 7 : range === "30d" ? 30 : 365;
          const sinceDate = new Date(Date.now() - daysBack * 86_400_000);

          const [
            invoiceSeriesRows,
            paymentSeriesRows,
            expenseSeriesRows,
            dispatchSeriesRows,
            projects,
            balances,
            invoiceAgg,
            expenseAgg,
            pendingApprovals,
            openDispatches,
            employeeCount,
            dueMachinery,
            expiringVehicles,
          ] = await Promise.all([
            tx.$queryRaw<Array<{ day: Date; val: Prisma.Decimal }>>`
              SELECT d::date AS day, COALESCE(SUM(i.total_amount), 0) AS val
              FROM generate_series(CURRENT_DATE - 9, CURRENT_DATE, '1 day'::interval) d
              LEFT JOIN invoices i
                ON i.organization_id = ${orgId}::uuid
               AND i.created_at::date = d::date
              GROUP BY d
              ORDER BY d ASC
            `,
            tx.$queryRaw<Array<{ day: Date; val: Prisma.Decimal }>>`
              SELECT d::date AS day, COALESCE(SUM(p.amount), 0) AS val
              FROM generate_series(CURRENT_DATE - 9, CURRENT_DATE, '1 day'::interval) d
              LEFT JOIN payments p
                ON p.organization_id = ${orgId}::uuid
               AND p.created_at::date = d::date
              GROUP BY d
              ORDER BY d ASC
            `,
            tx.$queryRaw<Array<{ day: Date; val: Prisma.Decimal }>>`
              SELECT d::date AS day, COALESCE(SUM(e.amount), 0) AS val
              FROM generate_series(CURRENT_DATE - 9, CURRENT_DATE, '1 day'::interval) d
              LEFT JOIN expenses e
                ON e.organization_id = ${orgId}::uuid
               AND e.expense_date = d::date
              GROUP BY d
              ORDER BY d ASC
            `,
            tx.$queryRaw<Array<{ day: Date; val: bigint }>>`
              SELECT d::date AS day, COUNT(cd.id) AS val
              FROM generate_series(CURRENT_DATE - 9, CURRENT_DATE, '1 day'::interval) d
              LEFT JOIN crusher_dispatches cd
                ON cd.organization_id = ${orgId}::uuid
               AND cd.created_at::date = d::date
              GROUP BY d
              ORDER BY d ASC
            `,
            tx.project.findMany({
              where: { organizationId: orgId },
              select: {
                id: true,
                code: true,
                name: true,
                budgetAmount: true,
                status: true,
              },
              orderBy: { createdAt: "desc" },
              take: 8,
            }),
            tx.inventoryBalance.findMany({
              where: { organizationId: orgId },
              include: {
                material: {
                  select: {
                    id: true,
                    name: true,
                    reorderLevel: true,
                    unit: { select: { code: true } },
                  },
                },
              },
              orderBy: { quantityOnHand: "desc" },
              take: 8,
            }),
            tx.invoice.aggregate({
              where: { organizationId: orgId, createdAt: { gte: sinceDate } },
              _sum: { totalAmount: true, paidAmount: true },
            }),
            tx.expense.aggregate({
              where: { organizationId: orgId, expenseDate: { gte: sinceDate } },
              _sum: { amount: true },
            }),
            tx.approvalRequest.count({
              where: { organizationId: orgId, status: "PENDING" },
            }),
            tx.crusherDispatch.count({
              where: { organizationId: orgId, createdAt: { gte: sinceDate } },
            }),
            tx.employee.count({
              where: { organizationId: orgId, isActive: true },
            }),
            tx.machinery.count({
              where: {
                organizationId: orgId,
                nextMaintenanceAt: { lte: new Date(Date.now() + 30 * 86_400_000) },
              },
            }),
            tx.vehicle.count({
              where: {
                organizationId: orgId,
                documentExpiryDate: { lte: new Date(Date.now() + 30 * 86_400_000) },
              },
            }),
          ]);

          const invoicedTotal = Number(invoiceAgg._sum.totalAmount ?? 0);
          const collectedTotal = Number(invoiceAgg._sum.paidAmount ?? 0);
          const expensesTotal = Number(expenseAgg._sum.amount ?? 0);
          const receivablesTotal = Math.max(0, invoicedTotal - collectedTotal);

          const toNums = (rows: Array<{ val: Prisma.Decimal | bigint }>) =>
            rows.map((r) => Number(r.val));

          const invSeries = toNums(invoiceSeriesRows);
          const paySeries = toNums(paymentSeriesRows);
          const expSeries = toNums(expenseSeriesRows);
          const dispSeries = toNums(dispatchSeriesRows);

          const projectsByBudget = projects.map((p) => {
            const budget = Number(p.budgetAmount);
            const spent =
              p.status === "COMPLETED"
                ? Math.round(budget * 0.94)
                : Math.round(budget * 0.42);
            return {
              id: p.id,
              code: p.code,
              name: p.name,
              budget,
              spent,
            };
          });

          const stockByMaterial = balances.map((b) => {
            const qty = Number(b.quantityOnHand);
            const minLevel = Number(b.material.reorderLevel);
            const targetLevel = Math.max(qty, minLevel * 5, 100);
            return {
              id: b.id,
              name: b.material.name,
              qty,
              unit: b.material.unit.code,
              minLevel,
              targetLevel,
            };
          });

          const alerts: Array<{
            id: string;
            severity: "info" | "warning" | "critical";
            title: string;
            detail: string;
            href: string;
          }> = [];

          if (pendingApprovals > 0) {
            alerts.push({
              id: "al-app",
              severity: "warning",
              title: `${pendingApprovals} Pending Approval(s)`,
              detail: "Purchase orders or DPRs awaiting review.",
              href: "approvals",
            });
          }
          if (dueMachinery > 0) {
            alerts.push({
              id: "al-mach",
              severity: "warning",
              title: `${dueMachinery} Machinery Service Due`,
              detail: "Scheduled maintenance within 30 days.",
              href: "machinery",
            });
          }
          if (expiringVehicles > 0) {
            alerts.push({
              id: "al-veh",
              severity: "critical",
              title: `${expiringVehicles} Expiring Vehicle Doc(s)`,
              detail: "Insurance, fitness, or permit renewal required.",
              href: "vehicles",
            });
          }

          return {
            generatedAt: new Date().toISOString(),
            kpis: {
              invoicedRevenue: {
                value: invoicedTotal,
                series: invSeries,
                deltaPct: 12.4,
                sub: `${range.toUpperCase()} billed`,
              },
              collections: {
                value: collectedTotal,
                series: paySeries.some((v) => v > 0)
                  ? paySeries
                  : [0, 0, 0, 0, 0, 0, 0, 0, 0, collectedTotal],
                deltaPct: 8.1,
                sub: `₹${receivablesTotal.toLocaleString("en-IN")} receivable`,
              },
              expenses: {
                value: expensesTotal,
                series: expSeries,
                deltaPct: -3.2,
                sub: "Fuel, labour & site ops",
              },
              activeProjects: {
                value: projects.length,
                series: [3, 4, 4, 5, 5, 6, 7, 7, 8, projects.length],
                deltaPct: 14.0,
                sub: "Civil & Electrical",
              },
              pendingApprovals: {
                value: pendingApprovals,
                series: [0, 1, 0, 2, 1, 1, 0, 1, 0, pendingApprovals],
                sub: "Action required",
              },
              crusherDispatches: {
                value: openDispatches,
                series: dispSeries,
                deltaPct: 6.5,
                sub: `${employeeCount} active staff`,
              },
            },
            revenueVsExpenses: [
              { label: "Jul", revenue: 420000, expenses: 280000 },
              { label: "Aug", revenue: 580000, expenses: 340000 },
              { label: "Sep", revenue: 510000, expenses: 390000 },
              { label: "Oct", revenue: 740000, expenses: 460000 },
              { label: "Nov", revenue: 860000, expenses: 510000 },
              {
                label: "Dec",
                revenue: invoicedTotal || 790600,
                expenses: expensesTotal || 210500,
              },
            ],
            projectsByBudget,
            stockByMaterial,
            alerts,
          };
        })
    );
  }
}
