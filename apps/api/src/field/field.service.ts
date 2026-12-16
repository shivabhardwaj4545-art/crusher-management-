import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";
import { REALTIME_EVENTS } from "../realtime/events";

@Injectable()
export class FieldService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService
  ) {}

  listAssignedProjects(organizationId: string, userId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.project.findMany({
        where: {
          organizationId,
          status: "ACTIVE",
          assignments: { some: { userId } },
        },
        select: {
          id: true,
          code: true,
          name: true,
          status: true,
          startDate: true,
          deadlineDate: true,
          location: true,
          description: true,
          department: { select: { id: true, code: true, name: true } },
          _count: { select: { dprs: true } },
        },
        orderBy: [{ deadlineDate: "asc" }, { createdAt: "desc" }],
        take: 100,
      })
    );
  }

  listRawMaterials(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.material.findMany({
        where: { organizationId },
        select: {
          id: true,
          code: true,
          name: true,
          unit: { select: { code: true, name: true } },
        },
        orderBy: { name: "asc" },
        take: 200,
      })
    );
  }

  async listProjectUpdates(
    organizationId: string,
    userId: string,
    projectId: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const assignment = await tx.projectAssignment.findFirst({
        where: { organizationId, projectId, userId },
        select: { id: true },
      });
      if (!assignment) {
        throw new ForbiddenException("You are not assigned to this project");
      }

      return tx.dailyProgressReport.findMany({
        where: { organizationId, projectId },
        select: {
          id: true,
          reportDate: true,
          status: true,
          workSummary: true,
          tomorrowPlan: true,
          otherDetails: true,
          labourCount: true,
          createdAt: true,
          submittedBy: { select: { id: true, fullName: true, email: true } },
          usages: {
            select: {
              id: true,
              materialId: true,
              materialName: true,
              unitLabel: true,
              quantityUsed: true,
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
        take: 50,
      });
    });
  }

  async submitProjectUpdate(
    organizationId: string,
    userId: string,
    projectId: string,
    input: {
      reportDate: string;
      labourCount: number;
      workSummary: string;
      tomorrowPlan?: string;
      otherDetails?: string;
      materialsUsed: Array<{
        materialId?: string;
        materialName?: string;
        unitLabel?: string;
        quantityUsed: string;
      }>;
    }
  ) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const project = await tx.project.findFirst({
          where: { id: projectId, organizationId },
          select: {
            id: true,
            status: true,
            defaultWarehouseId: true,
          },
        });
        if (!project) {
          throw new NotFoundException("Project not found");
        }
        if (project.status !== "ACTIVE") {
          throw new BadRequestException(
            "Daily updates can only be submitted for ongoing projects"
          );
        }

        const assignment = await tx.projectAssignment.findFirst({
          where: { organizationId, projectId, userId },
          select: { id: true },
        });
        if (!assignment) {
          throw new ForbiddenException("You are not assigned to this project");
        }

        const cleanUsages = input.materialsUsed
          .map((m) => ({
            materialId: m.materialId || undefined,
            materialName: m.materialName?.trim() || undefined,
            unitLabel: m.unitLabel?.trim() || undefined,
            qty: new Prisma.Decimal(m.quantityUsed || "0"),
          }))
          .filter((m) => m.qty.gt(0) && (m.materialId || m.materialName));

        const dpr = await tx.dailyProgressReport.create({
          data: {
            organizationId,
            projectId: project.id,
            warehouseId: project.defaultWarehouseId,
            reportDate: new Date(input.reportDate),
            status: "SUBMITTED",
            workSummary: input.workSummary.trim(),
            tomorrowPlan: input.tomorrowPlan?.trim() || null,
            otherDetails: input.otherDetails?.trim() || null,
            labourCount: input.labourCount,
            submittedById: userId,
            usages: {
              create: cleanUsages.map((u) => ({
                organizationId,
                materialId: u.materialId,
                materialName: u.materialName,
                unitLabel: u.unitLabel,
                quantityUsed: u.qty,
              })),
            },
          },
          include: {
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
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.DPR_SUBMITTED,
          `org:${organizationId}`,
          { dprId: dpr.id, projectId: project.id }
        );

        return { dpr, outboxIds: [evId] };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.dpr;
  }
}
