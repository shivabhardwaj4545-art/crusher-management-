import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";
import { REALTIME_EVENTS } from "../realtime/events";

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService
  ) {}

  listProjects(
    organizationId: string,
    departmentId?: string,
    departmentCode?: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.project.findMany({
        where: {
          organizationId,
          ...(departmentId ? { departmentId } : {}),
          ...(departmentCode
            ? { department: { code: departmentCode.toUpperCase() } }
            : {}),
        },
        include: {
          department: { select: { id: true, code: true, name: true } },
          branch: { select: { code: true, name: true } },
          assignments: {
            include: {
              user: { select: { id: true, fullName: true, email: true } },
            },
          },
          _count: { select: { boqItems: true, dprs: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  async createProject(
    organizationId: string,
    input: {
      departmentId?: string;
      departmentCode?: string;
      branchId?: string;
      code?: string;
      name: string;
      budgetAmount?: string;
      status?: string;
      startDate?: string;
      deadlineDate?: string;
      location?: string;
      description?: string;
      defaultWarehouseId?: string;
      assignedUserIds?: string[];
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const dept = input.departmentId
        ? await tx.department.findFirst({
            where: { id: input.departmentId, organizationId },
          })
        : input.departmentCode
          ? await tx.department.findFirst({
              where: {
                organizationId,
                code: input.departmentCode.trim().toUpperCase(),
              },
            })
          : null;
      if (!dept) {
        throw new BadRequestException("Valid department is required");
      }

      const branchId =
        input.branchId ??
        (
          await tx.branch.findFirst({
            where: { organizationId },
            select: { id: true },
          })
        )?.id;
      if (!branchId) {
        throw new BadRequestException("No branch found for organization");
      }

      const prefix = dept.code.slice(0, 3).toUpperCase();
      const autoCode = `${prefix}-${Math.floor(100 + Math.random() * 900)}`;
      const projectCode = (input.code?.trim() || autoCode).toUpperCase();

      const project = await tx.project.create({
        data: {
          organizationId,
          departmentId: dept.id,
          branchId,
          code: projectCode,
          name: input.name.trim(),
          status: input.status || "ACTIVE",
          startDate: input.startDate ? new Date(input.startDate) : null,
          deadlineDate: input.deadlineDate ? new Date(input.deadlineDate) : null,
          location: input.location?.trim() || null,
          description: input.description?.trim() || null,
          defaultWarehouseId: input.defaultWarehouseId || null,
          budgetAmount: new Prisma.Decimal(input.budgetAmount || "0"),
        },
      });

      if (input.assignedUserIds && input.assignedUserIds.length > 0) {
        const validUsers = await tx.user.findMany({
          where: { organizationId, id: { in: input.assignedUserIds } },
          select: { id: true },
        });
        if (validUsers.length > 0) {
          await tx.projectAssignment.createMany({
            data: validUsers.map((u) => ({
              organizationId,
              projectId: project.id,
              userId: u.id,
            })),
            skipDuplicates: true,
          });
        }
      }

      return project;
    });
  }

  async updateProject(
    organizationId: string,
    projectId: string,
    input: {
      name?: string;
      status?: string;
      startDate?: string | null;
      deadlineDate?: string | null;
      location?: string | null;
      description?: string | null;
      budgetAmount?: string;
      assignedUserIds?: string[];
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.project.findFirst({
        where: { id: projectId, organizationId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException("Project not found");

      const updated = await tx.project.update({
        where: { id: projectId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.startDate !== undefined
            ? { startDate: input.startDate ? new Date(input.startDate) : null }
            : {}),
          ...(input.deadlineDate !== undefined
            ? {
                deadlineDate: input.deadlineDate
                  ? new Date(input.deadlineDate)
                  : null,
              }
            : {}),
          ...(input.location !== undefined
            ? { location: input.location?.trim() || null }
            : {}),
          ...(input.description !== undefined
            ? { description: input.description?.trim() || null }
            : {}),
          ...(input.budgetAmount !== undefined
            ? { budgetAmount: new Prisma.Decimal(input.budgetAmount || "0") }
            : {}),
          version: { increment: 1 },
        },
      });

      if (input.assignedUserIds !== undefined) {
        await tx.projectAssignment.deleteMany({
          where: { organizationId, projectId },
        });
        if (input.assignedUserIds.length > 0) {
          const validUsers = await tx.user.findMany({
            where: { organizationId, id: { in: input.assignedUserIds } },
            select: { id: true },
          });
          if (validUsers.length > 0) {
            await tx.projectAssignment.createMany({
              data: validUsers.map((u) => ({
                organizationId,
                projectId,
                userId: u.id,
              })),
              skipDuplicates: true,
            });
          }
        }
      }

      return updated;
    });
  }

  addBoqItem(
    organizationId: string,
    projectId: string,
    unitId: string,
    itemCode: string,
    description: string,
    plannedQty: string,
    unitRate: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.boqItem.create({
        data: {
          organizationId,
          projectId,
          unitId,
          itemCode: itemCode.trim().toUpperCase(),
          description,
          plannedQty: new Prisma.Decimal(plannedQty),
          unitRate: new Prisma.Decimal(unitRate),
        },
      })
    );
  }

  listDprs(
    organizationId: string,
    projectId?: string,
    departmentCode?: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.dailyProgressReport.findMany({
        where: {
          organizationId,
          ...(projectId ? { projectId } : {}),
          ...(departmentCode
            ? { project: { department: { code: departmentCode.toUpperCase() } } }
            : {}),
        },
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
        take: 100,
      })
    );
  }

  async submitDpr(
    organizationId: string,
    userId: string,
    input: {
      projectId: string;
      warehouseId?: string;
      reportDate: string;
      workSummary: string;
      tomorrowPlan?: string;
      otherDetails?: string;
      labourCount: number;
      usages: Array<{
        materialId?: string;
        materialName?: string;
        unitLabel?: string;
        boqItemId?: string;
        quantityUsed: string;
      }>;
    }
  ) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const dpr = await tx.dailyProgressReport.create({
          data: {
            organizationId,
            projectId: input.projectId,
            warehouseId: input.warehouseId || null,
            reportDate: new Date(input.reportDate),
            status: "SUBMITTED",
            workSummary: input.workSummary,
            tomorrowPlan: input.tomorrowPlan?.trim() || null,
            otherDetails: input.otherDetails?.trim() || null,
            labourCount: input.labourCount,
            submittedById: userId,
            usages: {
              create: input.usages.map((u) => ({
                organizationId,
                materialId: u.materialId,
                materialName: u.materialName,
                unitLabel: u.unitLabel,
                boqItemId: u.boqItemId,
                quantityUsed: new Prisma.Decimal(u.quantityUsed),
              })),
            },
          },
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.DPR_SUBMITTED,
          `org:${organizationId}`,
          { dprId: dpr.id, projectId: input.projectId }
        );

        return { dpr, outboxIds: [evId] };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.dpr;
  }

  async approveDpr(organizationId: string, dprId: string, approverId: string) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const dpr = await tx.dailyProgressReport.findFirst({
          where: { id: dprId, organizationId },
          include: { usages: true },
        });

        if (!dpr) throw new NotFoundException("DPR not found");
        if (dpr.status !== "SUBMITTED") {
          throw new BadRequestException("Only SUBMITTED DPRs can be approved");
        }

        const outboxIds: string[] = [];

        for (const usage of dpr.usages) {
          if (dpr.warehouseId && usage.materialId) {
            const mv = await this.inventory.postMovementInTx(tx, {
              organizationId,
              warehouseId: dpr.warehouseId,
              materialId: usage.materialId,
              movementType: "OUT",
              quantityDelta: new Prisma.Decimal(usage.quantityUsed).neg(),
              referenceType: "DPR",
              referenceId: dpr.id,
              createdById: approverId,
            });
            outboxIds.push(...mv.outboxIds);
          }

          if (usage.boqItemId) {
            await tx.boqItem.update({
              where: { id: usage.boqItemId },
              data: {
                executedQty: { increment: usage.quantityUsed },
                version: { increment: 1 },
              },
            });
          }
        }

        const updated = await tx.dailyProgressReport.update({
          where: { id: dpr.id },
          data: {
            status: "APPROVED",
            approvedById: approverId,
            version: { increment: 1 },
          },
        });

        const reviewedEvId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.DPR_REVIEWED,
          `org:${organizationId}`,
          { dprId: dpr.id, status: "APPROVED" }
        );
        outboxIds.push(reviewedEvId);

        return { updated, outboxIds };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.updated;
  }
}
