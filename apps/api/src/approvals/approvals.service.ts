import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";
import { REALTIME_EVENTS } from "../realtime/events";

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService
  ) {}

  createRule(
    organizationId: string,
    resource: string,
    minAmount: string,
    requiredRoleCode: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.approvalRule.create({
        data: {
          organizationId,
          resource,
          minAmount: new Prisma.Decimal(minAmount),
          requiredRoleCode: requiredRoleCode.trim().toUpperCase(),
        },
      })
    );
  }

  listPending(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.approvalRequest.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  async requestApproval(
    organizationId: string,
    userId: string,
    resource: string,
    resourceId: string,
    amount: string
  ) {
    const decAmount = new Prisma.Decimal(amount);
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const matchingRule = await tx.approvalRule.findFirst({
          where: {
            organizationId,
            resource,
            isActive: true,
            minAmount: { lte: decAmount },
          },
          orderBy: { minAmount: "desc" },
        });

        const req = await tx.approvalRequest.create({
          data: {
            organizationId,
            resource,
            resourceId,
            amount: decAmount,
            status: matchingRule ? "PENDING" : "APPROVED",
            requestedById: userId,
            decidedAt: matchingRule ? null : new Date(),
          },
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          matchingRule
            ? REALTIME_EVENTS.APPROVAL_REQUESTED
            : REALTIME_EVENTS.APPROVAL_DECIDED,
          `org:${organizationId}`,
          { approvalId: req.id, resource, status: req.status }
        );

        return { req, outboxIds: [evId] };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.req;
  }

  async decideApproval(
    organizationId: string,
    approvalId: string,
    deciderId: string,
    decision: "APPROVED" | "REJECTED",
    remarks?: string
  ) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const existing = await tx.approvalRequest.findFirst({
          where: { id: approvalId, organizationId },
        });
        if (!existing) throw new NotFoundException("Approval request not found");
        if (existing.status !== "PENDING") {
          throw new BadRequestException("Approval request already decided");
        }

        const updated = await tx.approvalRequest.update({
          where: { id: existing.id },
          data: {
            status: decision,
            decidedById: deciderId,
            remarks,
            decidedAt: new Date(),
            version: { increment: 1 },
          },
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.APPROVAL_DECIDED,
          `org:${organizationId}`,
          { approvalId: updated.id, status: decision }
        );

        return { updated, outboxIds: [evId] };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.updated;
  }
}
