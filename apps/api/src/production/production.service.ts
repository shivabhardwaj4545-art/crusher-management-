import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { resolveOrCreateMaterialInTx } from "../crusher-config/resolve-material.helper";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";

function dec(value: string | number | Prisma.Decimal | undefined | null): Prisma.Decimal {
  if (value === undefined || value === null || value === "") return new Prisma.Decimal(0);
  return new Prisma.Decimal(value);
}

const WEIGHT_TO_MT: Record<string, string> = {
  MT: "1",
  TON: "1",
  TONNE: "1",
  KG: "0.001",
  G: "0.000001",
  GM: "0.000001",
  GRAM: "0.000001",
};

@Injectable()
export class ProductionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService
  ) {}

  async getInventoryOverview(
    organizationId: string,
    classification?: "RAW_MATERIAL" | "FINISHED_GOOD",
    warehouseId?: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [balances, reservations, movements] = await Promise.all([
        tx.inventoryBalance.findMany({
          where: {
            organizationId,
            ...(warehouseId ? { warehouseId } : {}),
            material: {
              isActive: true,
              ...(classification ? { classification } : {}),
            },
          },
          include: {
            warehouse: { select: { id: true, code: true, name: true, warehouseType: true } },
            material: {
              select: {
                id: true,
                code: true,
                name: true,
                classification: true,
                reorderLevel: true,
                defaultPurchaseRate: true,
                defaultSellingRate: true,
                canConsumeInProd: true,
                canProduceInProd: true,
                canSell: true,
                unit: { select: { code: true, name: true } },
              },
            },
          },
          orderBy: [{ warehouse: { code: "asc" } }, { material: { code: "asc" } }],
        }),
        tx.stockReservation.findMany({
          where: {
            organizationId,
            status: { in: ["ACTIVE", "PARTIAL"] },
            ...(warehouseId ? { warehouseId } : {}),
          },
          select: {
            warehouseId: true,
            materialId: true,
            reservedQty: true,
            releasedQty: true,
          },
        }),
        tx.inventoryMovement.findMany({
          where: {
            organizationId,
            ...(warehouseId ? { warehouseId } : {}),
            ...(classification
              ? { material: { classification } }
              : {}),
          },
          include: {
            warehouse: { select: { code: true, name: true } },
            material: { select: { code: true, name: true, classification: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
      ]);

      const reservedMap = new Map<string, Prisma.Decimal>();
      for (const r of reservations) {
        const net = new Prisma.Decimal(r.reservedQty).minus(r.releasedQty);
        if (net.gt(0)) {
          const key = `${r.warehouseId}:${r.materialId}`;
          reservedMap.set(key, (reservedMap.get(key) ?? new Prisma.Decimal(0)).plus(net));
        }
      }

      const items = balances.map((b) => {
        const key = `${b.warehouseId}:${b.materialId}`;
        const onHand = new Prisma.Decimal(b.quantityOnHand);
        const reserved = reservedMap.get(key) ?? new Prisma.Decimal(0);
        const available = Prisma.Decimal.max(new Prisma.Decimal(0), onHand.minus(reserved));
        const rate =
          b.material.classification === "FINISHED_GOOD"
            ? new Prisma.Decimal(b.material.defaultSellingRate)
            : new Prisma.Decimal(b.material.defaultPurchaseRate);
        const estValue = onHand.mul(rate).toDecimalPlaces(2);
        const isLowStock = available.lte(b.material.reorderLevel);

        return {
          id: b.id,
          warehouseId: b.warehouseId,
          warehouse: b.warehouse,
          materialId: b.materialId,
          material: b.material,
          onHandQty: onHand.toFixed(4),
          reservedQty: reserved.toFixed(4),
          availableQty: available.toFixed(4),
          valuationRate: rate.toFixed(2),
          estimatedValuation: estValue.toFixed(2),
          isLowStock,
          updatedAt: b.updatedAt,
        };
      });

      const totals = {
        skuLocations: items.length,
        totalOnHandQty: items
          .reduce((s, r) => s.plus(r.onHandQty), new Prisma.Decimal(0))
          .toFixed(2),
        totalReservedQty: items
          .reduce((s, r) => s.plus(r.reservedQty), new Prisma.Decimal(0))
          .toFixed(2),
        totalAvailableQty: items
          .reduce((s, r) => s.plus(r.availableQty), new Prisma.Decimal(0))
          .toFixed(2),
        lowStockCount: items.filter((r) => r.isLowStock).length,
        totalValuationRs: items
          .reduce((s, r) => s.plus(r.estimatedValuation), new Prisma.Decimal(0))
          .toFixed(2),
      };

      return { totals, items, movements };
    });
  }

  async listReservations(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.stockReservation.findMany({
        where: { organizationId },
        include: {
          warehouse: { select: { code: true, name: true } },
          material: { select: { code: true, name: true, unit: { select: { code: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  async createReservation(
    organizationId: string,
    userId: string,
    input: {
      warehouseId: string;
      materialId: string;
      referenceType?: string;
      referenceId: string;
      reservedQty: string;
      expiresAt?: string;
      remarks?: string;
    }
  ) {
    const reqQty = dec(input.reservedQty);
    if (reqQty.lte(0)) {
      throw new BadRequestException("Reserved quantity must be positive");
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const balRows = await tx.$queryRaw<Array<{ quantity_on_hand: Prisma.Decimal }>>`
        SELECT quantity_on_hand
        FROM inventory_balances
        WHERE organization_id = ${organizationId}::uuid
          AND warehouse_id = ${input.warehouseId}::uuid
          AND material_id = ${input.materialId}::uuid
        FOR UPDATE
      `;
      const onHand =
        balRows.length > 0 ? new Prisma.Decimal(balRows[0].quantity_on_hand) : new Prisma.Decimal(0);

      const existing = await tx.stockReservation.findMany({
        where: {
          organizationId,
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          status: { in: ["ACTIVE", "PARTIAL"] },
        },
        select: { reservedQty: true, releasedQty: true },
      });
      const alreadyReserved = existing.reduce(
        (s, r) => s.plus(new Prisma.Decimal(r.reservedQty).minus(r.releasedQty)),
        new Prisma.Decimal(0)
      );
      const freeAvailable = onHand.minus(alreadyReserved);

      if (freeAvailable.lt(reqQty)) {
        throw new ConflictException(
          `Insufficient free stock to reserve: on-hand ${onHand.toFixed(
            2
          )}, reserved ${alreadyReserved.toFixed(2)}, free ${freeAvailable.toFixed(
            2
          )}, requested ${reqQty.toFixed(2)}`
        );
      }

      return tx.stockReservation.create({
        data: {
          organizationId,
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          referenceType: input.referenceType || "MANUAL",
          referenceId: input.referenceId.trim(),
          reservedQty: reqQty,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          remarks: input.remarks?.trim() || null,
          createdById: userId,
        },
      });
    });
  }

  async releaseReservation(
    organizationId: string,
    reservationId: string,
    status: "RELEASED" | "FULFILLED" | "CANCELLED"
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.stockReservation.findFirst({
        where: { id: reservationId, organizationId },
      });
      if (!existing) throw new NotFoundException("Stock reservation not found");
      if (existing.status === "RELEASED" || existing.status === "FULFILLED") {
        throw new ConflictException(`Reservation already closed (${existing.status})`);
      }

      return tx.stockReservation.update({
        where: { id: existing.id },
        data: {
          releasedQty: existing.reservedQty,
          status,
          version: { increment: 1 },
        },
      });
    });
  }

  async listStockAdjustments(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.stockAdjustment.findMany({
        where: { organizationId },
        include: {
          warehouse: { select: { code: true, name: true } },
          material: {
            select: { code: true, name: true, classification: true, unit: { select: { code: true } } },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  async createStockAdjustment(
    organizationId: string,
    userId: string,
    input: {
      warehouseId: string;
      materialId: string;
      adjustmentType: string;
      physicalQty: string;
      reason: string;
    }
  ) {
    const physical = dec(input.physicalQty);
    if (physical.lt(0)) {
      throw new BadRequestException("Physical quantity cannot be negative");
    }
    if (!input.reason?.trim()) {
      throw new BadRequestException("Mandatory reason is required for stock adjustment");
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const bal = await tx.inventoryBalance.findUnique({
        where: {
          organizationId_warehouseId_materialId: {
            organizationId,
            warehouseId: input.warehouseId,
            materialId: input.materialId,
          },
        },
        select: { quantityOnHand: true },
      });
      const systemQty = bal ? new Prisma.Decimal(bal.quantityOnHand) : new Prisma.Decimal(0);
      const deltaQty = physical.minus(systemQty);
      if (deltaQty.isZero()) {
        throw new BadRequestException("Physical quantity matches system balance (delta is zero)");
      }

      const adjustmentNumber = `ADJ-${Date.now().toString().slice(-6)}-${Math.floor(
        10 + Math.random() * 89
      )}`;

      return tx.stockAdjustment.create({
        data: {
          organizationId,
          adjustmentNumber,
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          adjustmentType: input.adjustmentType || "RECONCILIATION",
          systemQtySnapshot: systemQty,
          physicalQty: physical,
          deltaQty,
          reason: input.reason.trim(),
          status: "PENDING_APPROVAL",
          requestedById: userId,
        },
      });
    });
  }

  async decideStockAdjustment(
    organizationId: string,
    userId: string,
    adjustmentId: string,
    decision: "APPROVED" | "REJECTED",
    rejectionReason?: string
  ) {
    const result = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          status: string;
          warehouse_id: string;
          material_id: string;
          physical_qty: Prisma.Decimal;
        }>
      >`
        SELECT id, status, warehouse_id, material_id, physical_qty
        FROM stock_adjustments
        WHERE id = ${adjustmentId}::uuid
          AND organization_id = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (rows.length === 0) throw new NotFoundException("Stock adjustment not found");
      if (rows[0].status !== "PENDING_APPROVAL") {
        throw new ConflictException(`Adjustment already decided (${rows[0].status})`);
      }

      if (decision === "REJECTED") {
        const updated = await tx.stockAdjustment.update({
          where: { id: adjustmentId },
          data: {
            status: "REJECTED",
            approvedById: userId,
            approvedAt: new Date(),
            rejectionReason: rejectionReason?.trim() || "Rejected",
            version: { increment: 1 },
          },
        });
        return { updated, outboxIds: [] as string[] };
      }

      // Re-compute live delta against current FOR UPDATE inventory balance so concurrent receipts aren't overwritten
      const balRows = await tx.$queryRaw<Array<{ quantity_on_hand: Prisma.Decimal }>>`
        SELECT quantity_on_hand
        FROM inventory_balances
        WHERE organization_id = ${organizationId}::uuid
          AND warehouse_id = ${rows[0].warehouse_id}::uuid
          AND material_id = ${rows[0].material_id}::uuid
        FOR UPDATE
      `;
      const currentQty =
        balRows.length > 0 ? new Prisma.Decimal(balRows[0].quantity_on_hand) : new Prisma.Decimal(0);
      const targetPhysical = new Prisma.Decimal(rows[0].physical_qty);
      const delta = targetPhysical.minus(currentQty);
      if (delta.isZero()) {
        throw new ConflictException("Live stock already matches requested physical quantity");
      }

      const mv = await this.inventory.postMovementInTx(tx, {
        organizationId,
        warehouseId: rows[0].warehouse_id,
        materialId: rows[0].material_id,
        movementType: "ADJUSTMENT",
        quantityDelta: delta.toString(),
        referenceType: "STOCK_ADJUSTMENT",
        referenceId: adjustmentId,
        createdById: userId,
      });

      const updated = await tx.stockAdjustment.update({
        where: { id: adjustmentId },
        data: {
          status: "APPROVED",
          approvedById: userId,
          approvedAt: new Date(),
          deltaQty: delta,
          movementId: mv.movementId,
          version: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.stock_adjustment.approved",
          resource: "stock_adjustments",
          resourceId: adjustmentId,
          metadata: { delta: delta.toFixed(4), balanceAfter: mv.balanceAfter },
        },
      });

      return { updated, outboxIds: mv.outboxIds };
    });

    if (result.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    }
    return result.updated;
  }

  async listProductionOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const batches = await tx.crusherProductionBatch.findMany({
        where: { organizationId },
        include: {
          crusherPlant: { select: { id: true, code: true, name: true } },
          machinery: { select: { id: true, code: true, name: true } },
          inputs: {
            include: {
              warehouse: { select: { code: true, name: true } },
              material: { select: { code: true, name: true } },
            },
          },
          outputs: {
            include: {
              warehouse: { select: { code: true, name: true } },
              material: { select: { code: true, name: true } },
            },
          },
        },
        orderBy: [{ productionDate: "desc" }, { createdAt: "desc" }],
        take: 100,
      });

      const posted = batches.filter((b) => b.status === "INVENTORY_POSTED");
      const totalRunningHours = posted.reduce(
        (s, b) => s.plus(b.crusherRunningHours),
        new Prisma.Decimal(0)
      );
      const totalBatchCost = posted.reduce(
        (s, b) => s.plus(b.totalBatchCost),
        new Prisma.Decimal(0)
      );
      const weightBatches = posted.filter(
        (b) => !b.hasMixedUnits && b.totalInputWeightMt !== null && b.totalOutputWeightMt !== null
      );
      const totalInputMt = weightBatches.reduce(
        (s, b) => s.plus(b.totalInputWeightMt ?? 0),
        new Prisma.Decimal(0)
      );
      const totalOutputMt = weightBatches.reduce(
        (s, b) => s.plus(b.totalOutputWeightMt ?? 0),
        new Prisma.Decimal(0)
      );
      const avgYieldPct = totalInputMt.gt(0)
        ? totalOutputMt.div(totalInputMt).mul(100).toFixed(2)
        : null;
      const productionPerHourMt =
        totalRunningHours.gt(0) && totalOutputMt.gt(0)
          ? totalOutputMt.div(totalRunningHours).toFixed(2)
          : null;

      // Material-wise output aggregation
      const outputByMaterial = new Map<
        string,
        { code: string; name: string; unitCode: string; quantity: number; costRs: number }
      >();
      for (const b of posted) {
        for (const o of b.outputs) {
          const key = `${o.material.code}:${o.unitCode}`;
          const cur = outputByMaterial.get(key) ?? {
            code: o.material.code,
            name: o.material.name,
            unitCode: o.unitCode,
            quantity: 0,
            costRs: 0,
          };
          cur.quantity += Number(o.quantityProduced);
          cur.costRs += Number(o.allocatedTotalCost);
          outputByMaterial.set(key, cur);
        }
      }

      return {
        summary: {
          totalBatches: batches.length,
          postedBatches: posted.length,
          pendingApprovalBatches: batches.filter((b) =>
            ["DRAFT", "SUBMITTED", "REVIEWED", "APPROVED"].includes(b.status)
          ).length,
          totalRunningHours: totalRunningHours.toFixed(2),
          totalBatchCostRs: totalBatchCost.toFixed(2),
          totalInputWeightMt: totalInputMt.toFixed(2),
          totalOutputWeightMt: totalOutputMt.toFixed(2),
          avgYieldPercent: avgYieldPct,
          productionPerRunningHourMt: productionPerHourMt,
        },
        outputByMaterial: Array.from(outputByMaterial.values()),
        batches,
      };
    });
  }

  private resolveWeightMt(
    qty: Prisma.Decimal,
    unitCode: string,
    convFactorsToMt: Map<string, Prisma.Decimal>
  ): Prisma.Decimal | null {
    const code = unitCode.trim().toUpperCase();
    if (WEIGHT_TO_MT[code]) {
      return qty.mul(WEIGHT_TO_MT[code]);
    }
    const factor = convFactorsToMt.get(code);
    if (factor && factor.gt(0)) {
      return qty.mul(factor);
    }
    return null;
  }

  async createProductionBatch(
    organizationId: string,
    userId: string,
    input: {
      crusherPlantId?: string;
      machineryId?: string;
      cadence?: string;
      productionDate: string;
      shift?: string;
      supervisorName?: string;
      startTime?: string;
      endTime?: string;
      crusherRunningHours?: string;
      electricityKwh?: string;
      dgRunningHours?: string;
      dieselConsumedLitres?: string;
      labourCount?: number;
      labourCost?: string;
      utilityFuelCost?: string;
      machineryMaintCost?: string;
      costAllocationMethod?: string;
      downtimeMinutes?: number;
      breakdownReason?: string;
      qualityRemarks?: string;
      submitImmediately?: boolean;
      idempotencyKey?: string;
      inputs: Array<{
        warehouseId: string;
        materialId?: string;
        materialName?: string;
        unitCode: string;
        quantityConsumed: string;
        unitCost?: string;
      }>;
      outputs: Array<{
        warehouseId: string;
        materialId?: string;
        materialName?: string;
        unitCode: string;
        quantityProduced: string;
        isByProduct?: boolean;
        allocationSharePct?: string;
      }>;
    }
  ) {
    if (!input.inputs || input.inputs.length === 0) {
      throw new BadRequestException("At least one raw material input is required");
    }
    if (!input.outputs || input.outputs.length === 0) {
      throw new BadRequestException("At least one finished output is required");
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (input.idempotencyKey) {
        const dup = await tx.crusherProductionBatch.findFirst({
          where: { organizationId, idempotencyKey: input.idempotencyKey },
          include: { inputs: true, outputs: true },
        });
        if (dup) return dup;
      }

      const normalizedInputs: Array<{
        warehouseId: string;
        materialId: string;
        unitCode: string;
        quantityConsumed: string;
        unitCost?: string;
      }> = [];
      for (const inp of input.inputs) {
        let matId = inp.materialId;
        let unitCode = inp.unitCode;
        if (!matId && inp.materialName?.trim()) {
          const mat = await resolveOrCreateMaterialInTx(tx, organizationId, userId, {
            name: inp.materialName.trim(),
            unitCode,
            classification: "RAW_MATERIAL",
            canPurchase: true,
            canSell: true,
            canConsumeInProd: true,
          });
          matId = mat.id;
          unitCode = unitCode || mat.unit.code;
        }
        if (!matId) {
          throw new BadRequestException("Each production input must specify a material or materialName");
        }
        normalizedInputs.push({ ...inp, materialId: matId, unitCode });
      }

      const normalizedOutputs: Array<{
        warehouseId: string;
        materialId: string;
        unitCode: string;
        quantityProduced: string;
        isByProduct?: boolean;
        allocationSharePct?: string;
      }> = [];
      for (const out of input.outputs) {
        let matId = out.materialId;
        let unitCode = out.unitCode;
        if (!matId && out.materialName?.trim()) {
          const mat = await resolveOrCreateMaterialInTx(tx, organizationId, userId, {
            name: out.materialName.trim(),
            unitCode,
            classification: "FINISHED_GOOD",
            canPurchase: false,
            canSell: true,
            canProduceInProd: true,
          });
          matId = mat.id;
          unitCode = unitCode || mat.unit.code;
        }
        if (!matId) {
          throw new BadRequestException("Each production output must specify a material or materialName");
        }
        normalizedOutputs.push({ ...out, materialId: matId, unitCode });
      }

      const materialIds = Array.from(
        new Set([
          ...normalizedInputs.map((i) => i.materialId),
          ...normalizedOutputs.map((o) => o.materialId),
        ])
      );
      const [materials, conversions] = await Promise.all([
        tx.material.findMany({
          where: { organizationId, id: { in: materialIds } },
          select: {
            id: true,
            code: true,
            name: true,
            defaultPurchaseRate: true,
            defaultSellingRate: true,
            unit: { select: { code: true } },
          },
        }),
        tx.materialUnitConversion.findMany({
          where: { organizationId, materialId: { in: materialIds } },
          include: {
            fromUnit: { select: { code: true } },
            toUnit: { select: { code: true } },
          },
        }),
      ]);

      const matMap = new Map(materials.map((m) => [m.id, m]));
      const convMapByMat = new Map<string, Map<string, Prisma.Decimal>>();
      for (const c of conversions) {
        const inner = convMapByMat.get(c.materialId) ?? new Map<string, Prisma.Decimal>();
        const fromCode = c.fromUnit.code.toUpperCase();
        const toCode = c.toUnit.code.toUpperCase();
        if (WEIGHT_TO_MT[toCode]) {
          inner.set(fromCode, new Prisma.Decimal(c.conversionFactor).mul(WEIGHT_TO_MT[toCode]));
        } else if (WEIGHT_TO_MT[fromCode] && new Prisma.Decimal(c.conversionFactor).gt(0)) {
          inner.set(
            toCode,
            new Prisma.Decimal(1).div(c.conversionFactor).mul(WEIGHT_TO_MT[fromCode])
          );
        }
        convMapByMat.set(c.materialId, inner);
      }

      let hasMixedUnits = false;
      let totalInputMt = new Prisma.Decimal(0);
      let rawMaterialCost = new Prisma.Decimal(0);

      const preparedInputs = normalizedInputs.map((inp) => {
        const qty = dec(inp.quantityConsumed);
        if (qty.lte(0)) throw new BadRequestException("Input quantity must be positive");
        const mat = matMap.get(inp.materialId);
        if (!mat) throw new NotFoundException(`Input material ${inp.materialId} not found`);

        const unitCost =
          inp.unitCost !== undefined && inp.unitCost !== ""
            ? dec(inp.unitCost)
            : new Prisma.Decimal(mat.defaultPurchaseRate);
        const totalCost = qty.mul(unitCost).toDecimalPlaces(2);
        rawMaterialCost = rawMaterialCost.plus(totalCost);

        const weightMt = this.resolveWeightMt(
          qty,
          inp.unitCode,
          convMapByMat.get(inp.materialId) ?? new Map()
        );
        if (weightMt === null) {
          hasMixedUnits = true;
        } else {
          totalInputMt = totalInputMt.plus(weightMt);
        }

        return {
          organizationId,
          warehouseId: inp.warehouseId,
          materialId: inp.materialId,
          unitCode: inp.unitCode.trim().toUpperCase(),
          quantityConsumed: qty,
          unitCost,
          totalCost,
          weightMt,
        };
      });

      const labourCost = dec(input.labourCost).toDecimalPlaces(2);
      const utilityFuelCost = dec(input.utilityFuelCost).toDecimalPlaces(2);
      const machineryMaintCost = dec(input.machineryMaintCost).toDecimalPlaces(2);
      const totalBatchCost = rawMaterialCost
        .plus(labourCost)
        .plus(utilityFuelCost)
        .plus(machineryMaintCost)
        .toDecimalPlaces(2);

      let totalOutputMt = new Prisma.Decimal(0);
      const rawOutputs = normalizedOutputs.map((out) => {
        const qty = dec(out.quantityProduced);
        if (qty.lte(0)) throw new BadRequestException("Output quantity must be positive");
        const mat = matMap.get(out.materialId);
        if (!mat) throw new NotFoundException(`Output material ${out.materialId} not found`);

        const weightMt = this.resolveWeightMt(
          qty,
          out.unitCode,
          convMapByMat.get(out.materialId) ?? new Map()
        );
        if (weightMt === null) {
          hasMixedUnits = true;
        } else {
          totalOutputMt = totalOutputMt.plus(weightMt);
        }

        const marketVal = qty.mul(mat.defaultSellingRate);
        const manualPct = out.allocationSharePct ? dec(out.allocationSharePct) : new Prisma.Decimal(0);
        return {
          ...out,
          qty,
          weightMt,
          marketVal,
          manualPct,
          isByProduct: Boolean(out.isByProduct),
        };
      });

      const allUnitCodes = new Set(
        [...normalizedInputs, ...normalizedOutputs].map((x) => x.unitCode.trim().toUpperCase())
      );
      if (hasMixedUnits && allUnitCodes.size === 1) {
        hasMixedUnits = false;
        totalInputMt = preparedInputs.reduce(
          (s, i) => s.plus(i.quantityConsumed),
          new Prisma.Decimal(0)
        );
        totalOutputMt = rawOutputs.reduce(
          (s, o) => s.plus(o.qty),
          new Prisma.Decimal(0)
        );
      }

      // Cost allocation
      const method = input.costAllocationMethod || "PROPORTIONAL_OUTPUT_QTY";
      const mainOutputs = rawOutputs.some((o) => !o.isByProduct)
        ? rawOutputs.filter((o) => !o.isByProduct)
        : rawOutputs;

      let denom = new Prisma.Decimal(0);
      if (method === "MANUAL_WEIGHTS") {
        denom = rawOutputs.reduce((s, o) => s.plus(o.manualPct), new Prisma.Decimal(0));
      } else if (method === "MARKET_VALUE") {
        denom = mainOutputs.reduce((s, o) => s.plus(o.marketVal), new Prisma.Decimal(0));
      } else {
        denom = mainOutputs.reduce((s, o) => s.plus(o.qty), new Prisma.Decimal(0));
      }

      const preparedOutputs = rawOutputs.map((o) => {
        let sharePct = new Prisma.Decimal(0);
        if (denom.gt(0)) {
          if (method === "MANUAL_WEIGHTS") {
            sharePct = o.manualPct.div(denom).mul(100);
          } else if (
            !o.isByProduct ||
            mainOutputs.length === rawOutputs.length
          ) {
            const num = method === "MARKET_VALUE" ? o.marketVal : o.qty;
            sharePct = num.div(denom).mul(100);
          }
        }
        const allocatedTotalCost = totalBatchCost
          .mul(sharePct)
          .div(100)
          .toDecimalPlaces(2);
        const allocatedUnitCost = o.qty.gt(0)
          ? allocatedTotalCost.div(o.qty).toDecimalPlaces(2)
          : new Prisma.Decimal(0);

        return {
          organizationId,
          warehouseId: o.warehouseId,
          materialId: o.materialId,
          unitCode: o.unitCode.trim().toUpperCase(),
          quantityProduced: o.qty,
          isByProduct: o.isByProduct,
          allocationSharePct: sharePct.toDecimalPlaces(2),
          allocatedUnitCost,
          allocatedTotalCost,
          weightMt: o.weightMt,
        };
      });

      const yieldPercent =
        !hasMixedUnits && totalInputMt.gt(0)
          ? totalOutputMt.div(totalInputMt).mul(100).toDecimalPlaces(2)
          : null;
      const lossWeightMt =
        !hasMixedUnits && totalInputMt.gt(0)
          ? totalInputMt.minus(totalOutputMt).toDecimalPlaces(4)
          : null;

      const batchNumber = `PROD-${Date.now().toString().slice(-6)}-${Math.floor(
        10 + Math.random() * 89
      )}`;

      return tx.crusherProductionBatch.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          machineryId: input.machineryId || null,
          batchNumber,
          cadence: input.cadence || "DAILY",
          productionDate: new Date(input.productionDate),
          shift: input.shift || "DAY",
          supervisorName: input.supervisorName?.trim() || null,
          startTime: input.startTime || null,
          endTime: input.endTime || null,
          crusherRunningHours: dec(input.crusherRunningHours),
          electricityKwh: dec(input.electricityKwh),
          dgRunningHours: dec(input.dgRunningHours),
          dieselConsumedLitres: dec(input.dieselConsumedLitres),
          labourCount: input.labourCount ?? 0,
          labourCost,
          utilityFuelCost,
          machineryMaintCost,
          rawMaterialCost: rawMaterialCost.toDecimalPlaces(2),
          totalBatchCost,
          costAllocationMethod: method,
          downtimeMinutes: input.downtimeMinutes ?? 0,
          breakdownReason: input.breakdownReason?.trim() || null,
          qualityRemarks: input.qualityRemarks?.trim() || null,
          hasMixedUnits,
          totalInputWeightMt: hasMixedUnits ? null : totalInputMt,
          totalOutputWeightMt: hasMixedUnits ? null : totalOutputMt,
          lossWeightMt,
          yieldPercent,
          status: input.submitImmediately ? "SUBMITTED" : "DRAFT",
          idempotencyKey: input.idempotencyKey || null,
          createdById: userId,
          inputs: { create: preparedInputs },
          outputs: { create: preparedOutputs },
        },
        include: { inputs: true, outputs: true },
      });
    });
  }

  async transitionBatchStatus(
    organizationId: string,
    userId: string,
    batchId: string,
    nextStatus: "SUBMITTED" | "REVIEWED" | "APPROVED"
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const batch = await tx.crusherProductionBatch.findFirst({
        where: { id: batchId, organizationId },
      });
      if (!batch) throw new NotFoundException("Production batch not found");
      if (batch.status === "INVENTORY_POSTED" || batch.status === "REVERSED") {
        throw new ConflictException(`Cannot transition batch in ${batch.status} status`);
      }

      if (nextStatus === "SUBMITTED" && batch.status !== "DRAFT") {
        throw new ConflictException(`Only DRAFT batches can be submitted (current: ${batch.status})`);
      }
      if (nextStatus === "REVIEWED" && !["DRAFT", "SUBMITTED"].includes(batch.status)) {
        throw new ConflictException(`Cannot review batch in ${batch.status} status`);
      }
      if (nextStatus === "APPROVED" && !["DRAFT", "SUBMITTED", "REVIEWED"].includes(batch.status)) {
        throw new ConflictException(`Cannot approve batch in ${batch.status} status`);
      }

      return tx.crusherProductionBatch.update({
        where: { id: batch.id },
        data: {
          status: nextStatus,
          ...(nextStatus === "REVIEWED" ? { reviewedById: userId } : {}),
          ...(nextStatus === "APPROVED" ? { approvedById: userId } : {}),
          version: { increment: 1 },
        },
      });
    });
  }

  async postBatchToInventory(organizationId: string, userId: string, batchId: string) {
    const result = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id, status
        FROM crusher_production_batches
        WHERE id = ${batchId}::uuid
          AND organization_id = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException("Production batch not found");
      if (locked[0].status === "INVENTORY_POSTED") {
        throw new ConflictException("Production batch is already posted to inventory");
      }
      if (locked[0].status === "REVERSED") {
        throw new ConflictException("Reversed production batch cannot be re-posted");
      }
      if (locked[0].status !== "APPROVED") {
        throw new BadRequestException(
          `Batch must be APPROVED before inventory posting (current: ${locked[0].status})`
        );
      }

      const batch = await tx.crusherProductionBatch.findUnique({
        where: { id: batchId },
        include: { inputs: true, outputs: true },
      });
      if (!batch) throw new NotFoundException("Production batch not found");

      const allOutboxIds: string[] = [];

      for (const inp of batch.inputs) {
        const res = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: inp.warehouseId,
          materialId: inp.materialId,
          movementType: "OUT",
          quantityDelta: new Prisma.Decimal(inp.quantityConsumed).neg().toString(),
          referenceType: "CRUSHER_PRODUCTION_INPUT",
          referenceId: batch.id,
          createdById: userId,
        });
        allOutboxIds.push(...res.outboxIds);
      }

      for (const out of batch.outputs) {
        const res = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: out.warehouseId,
          materialId: out.materialId,
          movementType: "IN",
          quantityDelta: new Prisma.Decimal(out.quantityProduced).toString(),
          referenceType: "CRUSHER_PRODUCTION_OUTPUT",
          referenceId: batch.id,
          createdById: userId,
        });
        allOutboxIds.push(...res.outboxIds);
      }

      const updated = await tx.crusherProductionBatch.update({
        where: { id: batch.id },
        data: {
          status: "INVENTORY_POSTED",
          postedById: userId,
          postedAt: new Date(),
          version: { increment: 1 },
        },
        include: { inputs: true, outputs: true },
      });

      // Auto-link diesel consumption to FuelTank/FuelIssue & running hours to MachineryRunningLog
      const dieselQty = new Prisma.Decimal(batch.dieselConsumedLitres ?? 0);
      const runHours = new Prisma.Decimal(batch.crusherRunningHours ?? 0).plus(
        batch.dgRunningHours ?? 0
      );

      let targetMachine: { id: string; crusherPlantId: string | null } | null = null;
      if ((dieselQty.gt(0) || runHours.gt(0)) && tx.machinery) {
        if (batch.machineryId) {
          targetMachine = await tx.machinery.findFirst({
            where: { id: batch.machineryId, organizationId },
            select: { id: true, crusherPlantId: true },
          });
        } else {
          targetMachine = await tx.machinery.findFirst({
            where: {
              organizationId,
              status: { not: "RETIRED" },
              category: { in: ["CRUSHER", "DG_SET"] },
            },
            orderBy: { category: "asc" },
            select: { id: true, crusherPlantId: true },
          });
        }
      }

      if (dieselQty.gt(0) && tx.fuelTank && tx.fuelIssue) {
        const tank = await tx.fuelTank.findFirst({
          where: {
            organizationId,
            isActive: true,
            ...(batch.crusherPlantId ? { crusherPlantId: batch.crusherPlantId } : {}),
          },
          orderBy: { currentBalance: "desc" },
        });
        if (tank && new Prisma.Decimal(tank.currentBalance).gte(dieselQty)) {
          await tx.fuelTank.update({
            where: { id: tank.id },
            data: {
              currentBalance: { decrement: dieselQty },
              version: { increment: 1 },
            },
          });
          await tx.fuelIssue.create({
            data: {
              organizationId,
              issueNumber: `ISS-P-${batch.batchNumber}`,
              tankId: tank.id,
              targetType: "MACHINERY",
              machineryId: targetMachine?.id || null,
              operatorOrDriver: batch.supervisorName || null,
              issuedAt: batch.productionDate,
              quantityLitres: dieselQty,
              actualConsumed: dieselQty,
              remarks: `Auto from Production ${batch.batchNumber}`,
              idempotencyKey: `PROD-${batch.id}`,
              issuedById: userId,
            },
          });
        }
      }

      if (runHours.gt(0) && targetMachine && tx.machinery && tx.machineryRunningLog) {
        await tx.machinery.update({
          where: { id: targetMachine.id },
          data: {
            currentHourMeter: { increment: runHours },
            version: { increment: 1 },
          },
        });
        await tx.machineryRunningLog.create({
          data: {
            organizationId,
            machineryId: targetMachine.id,
            logDate: batch.productionDate,
            shift: batch.shift || "DAY",
            operatorName: batch.supervisorName || null,
            totalRunningHours: runHours,
            dieselIssuedLitres: dieselQty,
            reasonForOperation: `Auto from Production ${batch.batchNumber}`,
            createdById: userId,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.production.posted",
          resource: "crusher_production_batches",
          resourceId: batch.id,
          metadata: {
            batchNumber: batch.batchNumber,
            inputsCount: batch.inputs.length,
            outputsCount: batch.outputs.length,
          },
        },
      });

      return { updated, outboxIds: allOutboxIds };
    });

    if (result.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    }
    return result.updated;
  }

  async reverseBatch(
    organizationId: string,
    userId: string,
    batchId: string,
    reason: string
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException("Mandatory reversal reason is required");
    }

    const result = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id, status
        FROM crusher_production_batches
        WHERE id = ${batchId}::uuid
          AND organization_id = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException("Production batch not found");
      if (locked[0].status === "REVERSED") {
        throw new ConflictException("Production batch is already reversed");
      }
      if (locked[0].status !== "INVENTORY_POSTED") {
        throw new BadRequestException("Only INVENTORY_POSTED batches can be reversed");
      }

      const batch = await tx.crusherProductionBatch.findUnique({
        where: { id: batchId },
        include: { inputs: true, outputs: true },
      });
      if (!batch) throw new NotFoundException("Production batch not found");

      const allOutboxIds: string[] = [];

      // Restore consumed raw materials
      for (const inp of batch.inputs) {
        const res = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: inp.warehouseId,
          materialId: inp.materialId,
          movementType: "ADJUSTMENT",
          quantityDelta: new Prisma.Decimal(inp.quantityConsumed).toString(),
          referenceType: "CRUSHER_PRODUCTION_REVERSAL_IN",
          referenceId: batch.id,
          createdById: userId,
        });
        allOutboxIds.push(...res.outboxIds);
      }

      // Deduct produced finished goods (will throw ConflictException if already dispatched)
      for (const out of batch.outputs) {
        const res = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: out.warehouseId,
          materialId: out.materialId,
          movementType: "ADJUSTMENT",
          quantityDelta: new Prisma.Decimal(out.quantityProduced).neg().toString(),
          referenceType: "CRUSHER_PRODUCTION_REVERSAL_OUT",
          referenceId: batch.id,
          createdById: userId,
        });
        allOutboxIds.push(...res.outboxIds);
      }

      const updated = await tx.crusherProductionBatch.update({
        where: { id: batch.id },
        data: {
          status: "REVERSED",
          reversedById: userId,
          reversedAt: new Date(),
          reversalReason: reason.trim(),
          version: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.production.reversed",
          resource: "crusher_production_batches",
          resourceId: batch.id,
          metadata: { batchNumber: batch.batchNumber, reason: reason.trim() },
        },
      });

      return { updated, outboxIds: allOutboxIds };
    });

    if (result.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    }
    return result.updated;
  }
}
