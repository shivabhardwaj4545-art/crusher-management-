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
export class TransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService
  ) {}

  listTransfers(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.interDeptTransfer.findMany({
        where: { organizationId },
        include: {
          fromDept: { select: { code: true, name: true } },
          toDept: { select: { code: true, name: true } },
          fromWarehouse: { select: { code: true, name: true } },
          toWarehouse: { select: { code: true, name: true } },
          items: {
            include: { material: { select: { code: true, name: true } } },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  async createTransfer(
    organizationId: string,
    userId: string,
    input: {
      fromDeptId: string;
      toDeptId: string;
      fromWarehouseId: string;
      toWarehouseId: string;
      items: Array<{ materialId: string; requestedQty: string }>;
    }
  ) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const transfer = await tx.interDeptTransfer.create({
          data: {
            organizationId,
            fromDeptId: input.fromDeptId,
            toDeptId: input.toDeptId,
            fromWarehouseId: input.fromWarehouseId,
            toWarehouseId: input.toWarehouseId,
            status: "REQUESTED",
            requestedById: userId,
            items: {
              create: input.items.map((item) => ({
                organizationId,
                materialId: item.materialId,
                requestedQty: new Prisma.Decimal(item.requestedQty),
              })),
            },
          },
          include: { items: true },
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.TRANSFER_STATUS_CHANGED,
          `org:${organizationId}`,
          { transferId: transfer.id, status: "REQUESTED" }
        );

        return { transfer, outboxIds: [evId] };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.transfer;
  }

  async approveTransfer(
    organizationId: string,
    transferId: string,
    approverId: string
  ) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const transfer = await tx.interDeptTransfer.findFirst({
          where: { id: transferId, organizationId },
        });
        if (!transfer) throw new NotFoundException("Transfer not found");
        if (transfer.status !== "REQUESTED") {
          throw new BadRequestException("Transfer must be in REQUESTED status");
        }

        const updated = await tx.interDeptTransfer.update({
          where: { id: transfer.id },
          data: {
            status: "APPROVED",
            approvedById: approverId,
            version: { increment: 1 },
          },
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.TRANSFER_STATUS_CHANGED,
          `org:${organizationId}`,
          { transferId: transfer.id, status: "APPROVED" }
        );

        return { updated, outboxIds: [evId] };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.updated;
  }

  async dispatchTransfer(
    organizationId: string,
    transferId: string,
    actorId: string
  ) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const transfer = await tx.interDeptTransfer.findFirst({
          where: { id: transferId, organizationId },
          include: { items: true },
        });
        if (!transfer) throw new NotFoundException("Transfer not found");
        if (transfer.status !== "APPROVED") {
          throw new BadRequestException("Transfer must be APPROVED to dispatch");
        }

        const outboxIds: string[] = [];
        for (const item of transfer.items) {
          const mv = await this.inventory.postMovementInTx(tx, {
            organizationId,
            warehouseId: transfer.fromWarehouseId,
            materialId: item.materialId,
            movementType: "TRANSFER_OUT",
            quantityDelta: new Prisma.Decimal(item.requestedQty).neg(),
            referenceType: "INTER_DEPT_TRANSFER",
            referenceId: transfer.id,
            createdById: actorId,
          });
          outboxIds.push(...mv.outboxIds);
        }

        const updated = await tx.interDeptTransfer.update({
          where: { id: transfer.id },
          data: { status: "IN_TRANSIT", version: { increment: 1 } },
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.TRANSFER_STATUS_CHANGED,
          `org:${organizationId}`,
          { transferId: transfer.id, status: "IN_TRANSIT" }
        );
        outboxIds.push(evId);

        return { updated, outboxIds };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.updated;
  }

  async receiveTransfer(
    organizationId: string,
    transferId: string,
    actorId: string
  ) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const transfer = await tx.interDeptTransfer.findFirst({
          where: { id: transferId, organizationId },
          include: { items: true },
        });
        if (!transfer) throw new NotFoundException("Transfer not found");
        if (transfer.status !== "IN_TRANSIT") {
          throw new BadRequestException("Transfer must be IN_TRANSIT to receive");
        }

        const outboxIds: string[] = [];
        for (const item of transfer.items) {
          await tx.interDeptTransferItem.update({
            where: { id: item.id },
            data: { receivedQty: item.requestedQty },
          });

          const mv = await this.inventory.postMovementInTx(tx, {
            organizationId,
            warehouseId: transfer.toWarehouseId,
            materialId: item.materialId,
            movementType: "TRANSFER_IN",
            quantityDelta: item.requestedQty,
            referenceType: "INTER_DEPT_TRANSFER",
            referenceId: transfer.id,
            createdById: actorId,
          });
          outboxIds.push(...mv.outboxIds);
        }

        const updated = await tx.interDeptTransfer.update({
          where: { id: transfer.id },
          data: { status: "RECEIVED", version: { increment: 1 } },
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.TRANSFER_STATUS_CHANGED,
          `org:${organizationId}`,
          { transferId: transfer.id, status: "RECEIVED" }
        );
        outboxIds.push(evId);

        return { updated, outboxIds };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.updated;
  }
}
