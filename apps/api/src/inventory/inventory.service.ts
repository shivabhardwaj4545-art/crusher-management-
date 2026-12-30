import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";
import { REALTIME_EVENTS } from "../realtime/events";
import { RedisService } from "../redis/redis.service";

export type MovementType =
  | "IN"
  | "OUT"
  | "TRANSFER_IN"
  | "TRANSFER_OUT"
  | "ADJUSTMENT";

export interface PostMovementParams {
  organizationId: string;
  warehouseId: string;
  materialId: string;
  movementType: MovementType;
  quantityDelta: string | number | Prisma.Decimal;
  referenceType: string;
  referenceId: string;
  createdById: string;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly redis: RedisService
  ) {}

  /**
   * Authoritative stock ledger mutation. Must be called inside a tenant-scoped
   * Prisma transaction. Acquires a PostgreSQL FOR UPDATE row lock on
   * inventory_balances and uses Decimal arithmetic to prevent race conditions.
   */
  async postMovementInTx(
    tx: Prisma.TransactionClient,
    params: PostMovementParams
  ): Promise<{ movementId: string; balanceAfter: string; outboxIds: string[] }> {
    const delta = new Prisma.Decimal(params.quantityDelta);
    if (delta.isZero()) {
      throw new BadRequestException("Movement quantityDelta cannot be zero");
    }

    // Lock existing balance row if present
    const lockedRows = await tx.$queryRaw<
      Array<{ id: string; quantity_on_hand: Prisma.Decimal; version: number }>
    >`
      SELECT id, quantity_on_hand, version
      FROM inventory_balances
      WHERE organization_id = ${params.organizationId}::uuid
        AND warehouse_id = ${params.warehouseId}::uuid
        AND material_id = ${params.materialId}::uuid
      FOR UPDATE
    `;

    let currentQty = new Prisma.Decimal(0);
    let balanceId: string | null = null;

    if (lockedRows.length > 0) {
      currentQty = new Prisma.Decimal(lockedRows[0].quantity_on_hand);
      balanceId = lockedRows[0].id;
    }

    const nextQty = currentQty.plus(delta);
    if (nextQty.isNegative()) {
      throw new ConflictException(
        `Insufficient stock: available ${currentQty.toFixed(4)}, requested change ${delta.toFixed(4)}`
      );
    }

    if (balanceId) {
      await tx.inventoryBalance.update({
        where: { id: balanceId },
        data: {
          quantityOnHand: nextQty,
          version: { increment: 1 },
        },
      });
    } else {
      await tx.inventoryBalance.create({
        data: {
          organizationId: params.organizationId,
          warehouseId: params.warehouseId,
          materialId: params.materialId,
          quantityOnHand: nextQty,
        },
      });
    }

    const movement = await tx.inventoryMovement.create({
      data: {
        organizationId: params.organizationId,
        warehouseId: params.warehouseId,
        materialId: params.materialId,
        movementType: params.movementType,
        quantityDelta: delta,
        balanceAfter: nextQty,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        createdById: params.createdById,
      },
    });

    const outboxIds: string[] = [];
    const postedEvId = await this.outbox.enqueueInTx(
      tx,
      params.organizationId,
      REALTIME_EVENTS.INVENTORY_MOVEMENT_POSTED,
      `org:${params.organizationId}`,
      {
        movementId: movement.id,
        warehouseId: params.warehouseId,
        materialId: params.materialId,
      }
    );
    outboxIds.push(postedEvId);

    const material = await tx.material.findUnique({
      where: { id: params.materialId },
      select: { reorderLevel: true },
    });

    if (material && nextQty.lte(new Prisma.Decimal(material.reorderLevel))) {
      const lowEvId = await this.outbox.enqueueInTx(
        tx,
        params.organizationId,
        REALTIME_EVENTS.INVENTORY_LOW_STOCK,
        `org:${params.organizationId}`,
        {
          warehouseId: params.warehouseId,
          materialId: params.materialId,
          balanceAfter: nextQty.toFixed(4),
        }
      );
      outboxIds.push(lowEvId);
    }

    return {
      movementId: movement.id,
      balanceAfter: nextQty.toFixed(4),
      outboxIds,
    };
  }

  async listBalances(organizationId: string, warehouseId?: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.inventoryBalance.findMany({
        where: {
          organizationId,
          ...(warehouseId ? { warehouseId } : {}),
        },
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          material: {
            select: {
              id: true,
              code: true,
              name: true,
              reorderLevel: true,
              unit: { select: { code: true } },
            },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      })
    );
  }

  async listMovements(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.inventoryMovement.findMany({
        where: { organizationId },
        include: {
          warehouse: { select: { code: true, name: true } },
          material: { select: { code: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  async listMasterUnits(organizationId: string) {
    return this.redis.getOrSetCache(
      RedisService.masterKey(organizationId, "units"),
      300,
      () =>
        this.prisma.runInTenantTransaction(organizationId, (tx) =>
          tx.unitOfMeasure.findMany({
            where: { organizationId, code: { in: ["CM", "TRIP"] } },
            orderBy: { code: "asc" },
          })
        )
    );
  }

  listWarehouses(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.warehouse.findMany({
        where: { organizationId },
        orderBy: { code: "asc" },
      })
    );
  }

  listMaterials(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.material.findMany({
        where: { organizationId, isActive: true },
        include: { unit: { select: { code: true } } },
        orderBy: { code: "asc" },
      })
    );
  }

  async createUnit(organizationId: string, code: string, name: string) {
    const unit = await this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.unitOfMeasure.create({
        data: { organizationId, code: code.trim().toUpperCase(), name },
      })
    );
    await this.redis.del(RedisService.masterKey(organizationId, "units"));
    return unit;
  }

  async createWarehouse(
    organizationId: string,
    branchId: string,
    code: string,
    name: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.warehouse.create({
        data: {
          organizationId,
          branchId,
          code: code.trim().toUpperCase(),
          name,
        },
      })
    );
  }

  async createMaterial(
    organizationId: string,
    unitId: string,
    code: string,
    name: string,
    reorderLevel: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.material.create({
        data: {
          organizationId,
          unitId,
          code: code.trim().toUpperCase(),
          name,
          reorderLevel: new Prisma.Decimal(reorderLevel),
        },
      })
    );
  }

  async postStandaloneMovement(params: PostMovementParams) {
    const result = await this.prisma.runInTenantTransaction(
      params.organizationId,
      (tx) => this.postMovementInTx(tx, params)
    );
    await this.outbox.publishAfterCommit(
      params.organizationId,
      result.outboxIds
    );
    return result;
  }
}
