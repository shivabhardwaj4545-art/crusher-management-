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
export class CrusherService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService
  ) {}

  listTickets(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.weighbridgeTicket.findMany({
        where: { organizationId },
        include: {
          warehouse: { select: { code: true, name: true } },
          material: { select: { code: true, name: true } },
          dispatch: true,
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  createWeighIn(
    organizationId: string,
    operatorId: string,
    input: {
      warehouseId: string;
      materialId: string;
      ticketNumber: string;
      vehicleNumber: string;
      tareWeight: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.weighbridgeTicket.create({
        data: {
          organizationId,
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          ticketNumber: input.ticketNumber.trim().toUpperCase(),
          vehicleNumber: input.vehicleNumber.trim().toUpperCase(),
          tareWeight: new Prisma.Decimal(input.tareWeight),
          status: "WEIGH_IN",
          operatorId,
        },
      })
    );
  }

  async completeWeighOutAndDispatch(
    organizationId: string,
    ticketId: string,
    actorId: string,
    input: {
      grossWeight: string;
      customerName: string;
      unitRate: string;
    }
  ) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const ticket = await tx.weighbridgeTicket.findFirst({
          where: { id: ticketId, organizationId },
        });
        if (!ticket) throw new NotFoundException("Weighbridge ticket not found");
        if (ticket.status !== "WEIGH_IN") {
          throw new BadRequestException("Ticket is already completed");
        }

        const gross = new Prisma.Decimal(input.grossWeight);
        const tare = new Prisma.Decimal(ticket.tareWeight);
        const net = gross.minus(tare);
        if (net.lte(0)) {
          throw new BadRequestException("Gross weight must exceed tare weight");
        }

        const updatedTicket = await tx.weighbridgeTicket.update({
          where: { id: ticket.id },
          data: {
            grossWeight: gross,
            netWeight: net,
            status: "COMPLETED",
            completedAt: new Date(),
            version: { increment: 1 },
          },
        });

        const mv = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: ticket.warehouseId,
          materialId: ticket.materialId,
          movementType: "OUT",
          quantityDelta: net.neg(),
          referenceType: "CRUSHER_DISPATCH",
          referenceId: ticket.id,
          createdById: actorId,
        });

        const dispatch = await tx.crusherDispatch.create({
          data: {
            organizationId,
            ticketId: ticket.id,
            warehouseId: ticket.warehouseId,
            materialId: ticket.materialId,
            customerName: input.customerName,
            quantity: net,
            unitRate: new Prisma.Decimal(input.unitRate),
            status: "POSTED",
            createdById: actorId,
          },
        });

        const weighEvId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.WEIGHMENT_COMPLETED,
          `org:${organizationId}`,
          { ticketId: updatedTicket.id, netWeight: net.toFixed(4) }
        );
        const dispatchEvId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.DISPATCH_STATUS_CHANGED,
          `org:${organizationId}`,
          { dispatchId: dispatch.id, status: "POSTED" }
        );

        return {
          ticket: updatedTicket,
          dispatch,
          outboxIds: [...mv.outboxIds, weighEvId, dispatchEvId],
        };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return { ticket: result.ticket, dispatch: result.dispatch };
  }
}
