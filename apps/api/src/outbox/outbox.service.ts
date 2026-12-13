import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { RealtimeEventType } from "../realtime/events";

@Injectable()
export class OutboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: RealtimeGateway
  ) {}

  /**
   * Enqueues an outbox event inside the active DB transaction.
   * Payload must contain minimal IDs/metadata only (never sensitive data).
   */
  async enqueueInTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    eventType: RealtimeEventType,
    room: string,
    payload: Prisma.InputJsonValue
  ): Promise<string> {
    const row = await tx.outboxEvent.create({
      data: {
        organizationId,
        eventType,
        room,
        payload,
      },
    });
    return row.id;
  }

  /**
   * Dispatches outbox events ONLY after the DB transaction has committed.
   */
  async publishAfterCommit(organizationId: string, eventIds: string[]) {
    if (eventIds.length === 0) return;

    const events = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const list = await tx.outboxEvent.findMany({
          where: {
            id: { in: eventIds },
            organizationId,
            publishedAt: null,
          },
        });

        if (list.length > 0) {
          await tx.outboxEvent.updateMany({
            where: { id: { in: list.map((e) => e.id) } },
            data: { publishedAt: new Date() },
          });
        }

        return list;
      }
    );

    for (const ev of events) {
      this.gateway.emitToRoom(
        ev.room,
        ev.eventType,
        (ev.payload as Record<string, unknown>) ?? {}
      );
    }
  }
}
