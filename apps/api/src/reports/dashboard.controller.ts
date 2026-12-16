import {
  Controller,
  Get,
  Header,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { PrismaService } from "../prisma/prisma.service";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";

export type DashboardRange = "today" | "7d" | "30d" | "fy";

@Controller("api/v1/dashboard")
@UseGuards(AuthGuard, PermissionsGuard)
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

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

      const [departments, projects, employeeLogins, recentDprs, todayDprs] =
        await Promise.all([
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
                some: { role: { code: "SITE_EMPLOYEE" } },
              },
            },
            select: {
              id: true,
              roleAssignments: {
                select: { department: { select: { code: true } } },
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
        ]);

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
          u.roleAssignments.some((r) => r.department?.code === dept.code)
        ).length;
        const deptTodayDprs = todayDprs.filter(
          (d) => d.project.department.code === dept.code
        );
        const workersToday = deptTodayDprs.reduce(
          (sum, d) => sum + d.labourCount,
          0
        );

        return {
          id: dept.id,
          code: dept.code,
          name: dept.name,
          totalProjectsCount: deptProjects.length,
          ongoingProjectsCount: ongoing.length,
          completedProjectsCount: completed.length,
          employeeLoginsCount: empCount,
          updatesTodayCount: deptTodayDprs.length,
          workersTodayCount: workersToday,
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
      const workersTodayTotal = todayDprs.reduce(
        (sum, d) => sum + d.labourCount,
        0
      );
      const pendingReviews = recentDprs.filter(
        (d) => d.status === "SUBMITTED"
      ).length;

      return {
        generatedAt: new Date().toISOString(),
        summary: {
          totalProjects: projects.length,
          ongoingProjects: ongoingProjectsTotal,
          completedProjects: completedProjectsTotal,
          employeeLogins: employeeLogins.length,
          updatesToday: todayDprs.length,
          workersToday: workersTodayTotal,
          pendingReviews,
        },
        departmentsOverview,
        recentUpdates: recentDprs,
      };
    });
  }
}
