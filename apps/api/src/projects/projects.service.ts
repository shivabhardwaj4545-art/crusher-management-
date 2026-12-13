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

  listProjects(organizationId: string, departmentId?: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.project.findMany({
        where: {
          organizationId,
          ...(departmentId ? { departmentId } : {}),
        },
        include: {
          department: { select: { code: true, name: true } },
          branch: { select: { code: true, name: true } },
          _count: { select: { boqItems: true, dprs: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  createProject(
    organizationId: string,
    departmentId: string,
    branchId: string,
    code: string,
    name: string,
    budgetAmount: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.project.create({
        data: {
          organizationId,
          departmentId,
          branchId,
          code: code.trim().toUpperCase(),
          name,
          budgetAmount: new Prisma.Decimal(budgetAmount),
        },
      })
    );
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

  listDprs(organizationId: string, projectId?: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.dailyProgressReport.findMany({
        where: {
          organizationId,
          ...(projectId ? { projectId } : {}),
        },
        include: {
          project: { select: { code: true, name: true } },
          usages: {
            include: { material: { select: { code: true, name: true } } },
          },
        },
        orderBy: { reportDate: "desc" },
        take: 100,
      })
    );
  }

  async submitDpr(
    organizationId: string,
    userId: string,
    input: {
      projectId: string;
      warehouseId: string;
      reportDate: string;
      workSummary: string;
      labourCount: number;
      usages: Array<{
        materialId: string;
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
            warehouseId: input.warehouseId,
            reportDate: new Date(input.reportDate),
            status: "SUBMITTED",
            workSummary: input.workSummary,
            labourCount: input.labourCount,
            submittedById: userId,
            usages: {
              create: input.usages.map((u) => ({
                organizationId,
                materialId: u.materialId,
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
