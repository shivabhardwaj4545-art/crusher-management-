import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";
import { REALTIME_EVENTS } from "../realtime/events";

@Injectable()
export class FleetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService
  ) {}

  listVehicles(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.vehicle.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  listMachinery(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.machinery.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  createVehicle(
    organizationId: string,
    registrationNo: string,
    model: string,
    documentExpiryDate?: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.vehicle.create({
        data: {
          organizationId,
          registrationNo: registrationNo.trim().toUpperCase(),
          model,
          documentExpiryDate: documentExpiryDate
            ? new Date(documentExpiryDate)
            : null,
        },
      })
    );
  }

  createMachinery(
    organizationId: string,
    code: string,
    name: string,
    nextMaintenanceAt?: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.machinery.create({
        data: {
          organizationId,
          code: code.trim().toUpperCase(),
          name,
          nextMaintenanceAt: nextMaintenanceAt
            ? new Date(nextMaintenanceAt)
            : null,
        },
      })
    );
  }

  logMaintenance(
    organizationId: string,
    machineryId: string,
    notes: string,
    cost: string,
    nextMaintenanceAt?: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const log = await tx.maintenanceLog.create({
        data: {
          organizationId,
          machineryId,
          notes,
          cost: new Prisma.Decimal(cost),
        },
      });
      if (nextMaintenanceAt) {
        await tx.machinery.update({
          where: { id: machineryId },
          data: {
            nextMaintenanceAt: new Date(nextMaintenanceAt),
            version: { increment: 1 },
          },
        });
      }
      return log;
    });
  }

  /** Scans for upcoming maintenance / vehicle document expiry and emits WS alerts */
  async checkAndEmitAlerts(organizationId: string, horizonDays = 7) {
    const cutoff = new Date(Date.now() + horizonDays * 86_400_000);
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const dueMachinery = await tx.machinery.findMany({
          where: { organizationId, nextMaintenanceAt: { lte: cutoff } },
          select: { id: true, code: true },
        });
        const expiringVehicles = await tx.vehicle.findMany({
          where: { organizationId, documentExpiryDate: { lte: cutoff } },
          select: { id: true, registrationNo: true },
        });

        const outboxIds: string[] = [];
        for (const m of dueMachinery) {
          outboxIds.push(
            await this.outbox.enqueueInTx(
              tx,
              organizationId,
              REALTIME_EVENTS.MACHINERY_MAINTENANCE_DUE,
              `org:${organizationId}`,
              { machineryId: m.id, code: m.code }
            )
          );
        }
        for (const v of expiringVehicles) {
          outboxIds.push(
            await this.outbox.enqueueInTx(
              tx,
              organizationId,
              REALTIME_EVENTS.VEHICLE_DOCUMENT_EXPIRING,
              `org:${organizationId}`,
              { vehicleId: v.id, registrationNo: v.registrationNo }
            )
          );
        }

        return {
          dueMachineryCount: dueMachinery.length,
          expiringVehiclesCount: expiringVehicles.length,
          outboxIds,
        };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return {
      dueMachineryCount: result.dueMachineryCount,
      expiringVehiclesCount: result.expiringVehiclesCount,
    };
  }
}
