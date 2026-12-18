import { BadRequestException, ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { ProductionService } from "./production.service";

describe("Crusher Phase 4: Production, Yield, Cost Allocation, Adjustments & Reservations", () => {
  it("createProductionBatch calculates compatible MT yield and proportional joint cost allocation", async () => {
    const batchCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: "batch-1",
      ...data,
    }));
    const inventory = { postMovementInTx: vi.fn() } as unknown as InventoryService;
    const outbox = { publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          crusherProductionBatch: { findFirst: vi.fn(), create: batchCreate },
          material: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "mat-raw",
                code: "RAW-STONE",
                name: "Raw Stone",
                defaultPurchaseRate: new Prisma.Decimal("300.00"),
                defaultSellingRate: new Prisma.Decimal("0"),
                unit: { code: "MT" },
              },
              {
                id: "mat-20",
                code: "AGG-20MM",
                name: "20mm Aggregate",
                defaultPurchaseRate: new Prisma.Decimal("0"),
                defaultSellingRate: new Prisma.Decimal("820"),
                unit: { code: "MT" },
              },
              {
                id: "mat-dust",
                code: "FG-DUST",
                name: "Dust",
                defaultPurchaseRate: new Prisma.Decimal("0"),
                defaultSellingRate: new Prisma.Decimal("500"),
                unit: { code: "MT" },
              },
            ]),
          },
          materialUnitConversion: { findMany: vi.fn().mockResolvedValue([]) },
        })
      ),
    } as never;

    const svc = new ProductionService(prisma, inventory, outbox);
    await svc.createProductionBatch("org-1", "u-1", {
      productionDate: "2026-12-16",
      labourCost: "4000",
      utilityFuelCost: "6000",
      machineryMaintCost: "0",
      inputs: [
        {
          warehouseId: "wh-raw",
          materialId: "mat-raw",
          unitCode: "MT",
          quantityConsumed: "100",
        },
      ],
      outputs: [
        {
          warehouseId: "wh-fg",
          materialId: "mat-20",
          unitCode: "MT",
          quantityProduced: "80",
          isByProduct: false,
        },
        {
          warehouseId: "wh-fg",
          materialId: "mat-dust",
          unitCode: "MT",
          quantityProduced: "15",
          isByProduct: true,
        },
      ],
    });

    // Total cost = 100*300 + 4000 + 6000 = 40,000; Output = 95 MT / 100 MT => 95.00% yield
    expect(batchCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          hasMixedUnits: false,
          totalInputWeightMt: new Prisma.Decimal("100"),
          totalOutputWeightMt: new Prisma.Decimal("95"),
          lossWeightMt: new Prisma.Decimal("5"),
          yieldPercent: new Prisma.Decimal("95.00"),
          rawMaterialCost: new Prisma.Decimal("30000.00"),
          totalBatchCost: new Prisma.Decimal("40000.00"),
        }),
      })
    );
  });

  it("createProductionBatch suppresses mass yield when weight (MT) and volume (CFT) units are mixed without density conversion", async () => {
    const batchCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: "batch-mix",
      ...data,
    }));
    const inventory = { postMovementInTx: vi.fn() } as unknown as InventoryService;
    const outbox = { publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          crusherProductionBatch: { findFirst: vi.fn(), create: batchCreate },
          material: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "mat-raw",
                code: "RAW-STONE",
                name: "Raw Stone",
                defaultPurchaseRate: new Prisma.Decimal("300.00"),
                defaultSellingRate: new Prisma.Decimal("0"),
                unit: { code: "MT" },
              },
              {
                id: "mat-sand",
                code: "FG-SAND",
                name: "Sand",
                defaultPurchaseRate: new Prisma.Decimal("0"),
                defaultSellingRate: new Prisma.Decimal("900"),
                unit: { code: "CFT" },
              },
            ]),
          },
          materialUnitConversion: { findMany: vi.fn().mockResolvedValue([]) },
        })
      ),
    } as never;

    const svc = new ProductionService(prisma, inventory, outbox);
    await svc.createProductionBatch("org-1", "u-1", {
      productionDate: "2026-12-16",
      inputs: [
        {
          warehouseId: "wh-raw",
          materialId: "mat-raw",
          unitCode: "MT",
          quantityConsumed: "50",
        },
      ],
      outputs: [
        {
          warehouseId: "wh-fg",
          materialId: "mat-sand",
          unitCode: "CFT",
          quantityProduced: "1100",
        },
      ],
    });

    expect(batchCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          hasMixedUnits: true,
          yieldPercent: null,
          totalOutputWeightMt: null,
        }),
      })
    );
  });

  it("postBatchToInventory deducts inputs, credits outputs atomically, and blocks duplicate posting", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv", balanceAfter: "100", outboxIds: ["ev-1"] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const publishAfterCommit = vi.fn().mockResolvedValue(undefined);
    const outbox = { publishAfterCommit } as unknown as OutboxService;

    const batchUpdate = vi.fn().mockResolvedValue({ id: "b-1", status: "INVENTORY_POSTED" });

    const prismaApproved = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([{ id: "b-1", status: "APPROVED" }]),
          crusherProductionBatch: {
            findUnique: vi.fn().mockResolvedValue({
              id: "b-1",
              batchNumber: "PROD-001",
              inputs: [
                {
                  warehouseId: "wh-raw",
                  materialId: "mat-raw",
                  quantityConsumed: new Prisma.Decimal("100"),
                },
              ],
              outputs: [
                {
                  warehouseId: "wh-fg",
                  materialId: "mat-20",
                  quantityProduced: new Prisma.Decimal("60"),
                },
                {
                  warehouseId: "wh-fg",
                  materialId: "mat-10",
                  quantityProduced: new Prisma.Decimal("35"),
                },
              ],
            }),
            update: batchUpdate,
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new ProductionService(prismaApproved, inventory, outbox);
    await svc.postBatchToInventory("org-1", "u-1", "b-1");

    expect(postMovementInTx).toHaveBeenCalledTimes(3);
    expect(postMovementInTx).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        movementType: "OUT",
        quantityDelta: "-100",
        referenceType: "CRUSHER_PRODUCTION_INPUT",
      })
    );
    expect(postMovementInTx).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({
        movementType: "IN",
        quantityDelta: "60",
        referenceType: "CRUSHER_PRODUCTION_OUTPUT",
      })
    );
    expect(publishAfterCommit).toHaveBeenCalledWith("org-1", ["ev-1", "ev-1", "ev-1"]);

    // Duplicate post rejection
    const prismaAlreadyPosted = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([{ id: "b-1", status: "INVENTORY_POSTED" }]),
        })
      ),
    } as never;
    const svcDup = new ProductionService(prismaAlreadyPosted, inventory, outbox);
    await expect(svcDup.postBatchToInventory("org-1", "u-1", "b-1")).rejects.toThrow(
      ConflictException
    );
  });

  it("postBatchToInventory propagates ConflictException on insufficient raw material stock", async () => {
    const postMovementInTx = vi
      .fn()
      .mockRejectedValue(new ConflictException("Insufficient stock: available 20, requested change -100"));
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = { publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([{ id: "b-1", status: "APPROVED" }]),
          crusherProductionBatch: {
            findUnique: vi.fn().mockResolvedValue({
              id: "b-1",
              batchNumber: "PROD-001",
              inputs: [
                {
                  warehouseId: "wh-raw",
                  materialId: "mat-raw",
                  quantityConsumed: new Prisma.Decimal("100"),
                },
              ],
              outputs: [],
            }),
          },
        })
      ),
    } as never;

    const svc = new ProductionService(prisma, inventory, outbox);
    await expect(svc.postBatchToInventory("org-1", "u-1", "b-1")).rejects.toThrow(
      ConflictException
    );
  });

  it("reverseBatch restores consumed raw materials, deducts outputs, and enforces mandatory reason", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv", balanceAfter: "50", outboxIds: ["ev-rev"] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const publishAfterCommit = vi.fn().mockResolvedValue(undefined);
    const outbox = { publishAfterCommit } as unknown as OutboxService;

    const batchUpdate = vi.fn().mockResolvedValue({ id: "b-1", status: "REVERSED" });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([{ id: "b-1", status: "INVENTORY_POSTED" }]),
          crusherProductionBatch: {
            findUnique: vi.fn().mockResolvedValue({
              id: "b-1",
              batchNumber: "PROD-001",
              inputs: [
                {
                  warehouseId: "wh-raw",
                  materialId: "mat-raw",
                  quantityConsumed: new Prisma.Decimal("50"),
                },
              ],
              outputs: [
                {
                  warehouseId: "wh-fg",
                  materialId: "mat-20",
                  quantityProduced: new Prisma.Decimal("48"),
                },
              ],
            }),
            update: batchUpdate,
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new ProductionService(prisma, inventory, outbox);
    await expect(svc.reverseBatch("org-1", "u-1", "b-1", "   ")).rejects.toThrow(
      BadRequestException
    );

    await svc.reverseBatch("org-1", "u-1", "b-1", "Duplicate entry recorded for Day shift");
    expect(postMovementInTx).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        movementType: "ADJUSTMENT",
        quantityDelta: "50",
        referenceType: "CRUSHER_PRODUCTION_REVERSAL_IN",
      })
    );
    expect(postMovementInTx).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({
        movementType: "ADJUSTMENT",
        quantityDelta: "-48",
        referenceType: "CRUSHER_PRODUCTION_REVERSAL_OUT",
      })
    );
    expect(publishAfterCommit).toHaveBeenCalledWith("org-1", ["ev-rev", "ev-rev"]);
  });

  it("decideStockAdjustment posts atomic ADJUSTMENT movement and blocks double approval", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv-adj", balanceAfter: "1785.0000", outboxIds: [] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = { publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const adjUpdate = vi.fn().mockResolvedValue({ id: "adj-1", status: "APPROVED" });

    const prismaPending = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi
            .fn()
            .mockResolvedValueOnce([
              {
                id: "adj-1",
                status: "PENDING_APPROVAL",
                warehouse_id: "wh-raw",
                material_id: "mat-raw",
                physical_qty: new Prisma.Decimal("1785"),
              },
            ])
            .mockResolvedValueOnce([{ quantity_on_hand: new Prisma.Decimal("1800") }]),
          stockAdjustment: { update: adjUpdate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new ProductionService(prismaPending, inventory, outbox);
    await svc.decideStockAdjustment("org-1", "u-1", "adj-1", "APPROVED");

    expect(postMovementInTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        movementType: "ADJUSTMENT",
        quantityDelta: "-15",
        referenceType: "STOCK_ADJUSTMENT",
      })
    );

    const prismaDecided = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([{ id: "adj-1", status: "APPROVED" }]),
        })
      ),
    } as never;
    const svcDup = new ProductionService(prismaDecided, inventory, outbox);
    await expect(svcDup.decideStockAdjustment("org-1", "u-1", "adj-1", "APPROVED")).rejects.toThrow(
      ConflictException
    );
  });

  it("createReservation rejects reserving more than free available stock (onHand - alreadyReserved)", async () => {
    const inventory = { postMovementInTx: vi.fn() } as unknown as InventoryService;
    const outbox = { publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([{ quantity_on_hand: new Prisma.Decimal("100") }]),
          stockReservation: {
            findMany: vi.fn().mockResolvedValue([
              { reservedQty: new Prisma.Decimal("70"), releasedQty: new Prisma.Decimal("0") },
            ]),
          },
        })
      ),
    } as never;

    const svc = new ProductionService(prisma, inventory, outbox);
    await expect(
      svc.createReservation("org-1", "u-1", {
        warehouseId: "wh-fg",
        materialId: "mat-20",
        referenceId: "ORD-102",
        reservedQty: "40",
      })
    ).rejects.toThrow(ConflictException);
  });

  it("postBatchToInventory deducts diesel from FuelTank and logs MachineryRunningLog when present", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv-1", balanceAfter: "100", outboxIds: [] });
    const tankUpdate = vi.fn().mockResolvedValue({});
    const fuelIssueCreate = vi.fn().mockResolvedValue({ id: "iss-1" });
    const machUpdate = vi.fn().mockResolvedValue({});
    const machLogCreate = vi.fn().mockResolvedValue({ id: "mlog-1" });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([{ id: "batch-1", status: "APPROVED" }]),
          crusherProductionBatch: {
            findUnique: vi.fn().mockResolvedValue({
              id: "batch-1",
              batchNumber: "PROD-1",
              crusherPlantId: "pl-1",
              machineryId: null,
              productionDate: new Date("2026-12-18"),
              shift: "DAY",
              supervisorName: "Rajesh Supervisor",
              crusherRunningHours: new Prisma.Decimal("8"),
              dgRunningHours: new Prisma.Decimal("0"),
              dieselConsumedLitres: new Prisma.Decimal("65"),
              inputs: [],
              outputs: [],
            }),
            update: vi.fn().mockResolvedValue({ id: "batch-1", status: "INVENTORY_POSTED" }),
          },
          machinery: {
            findFirst: vi.fn().mockResolvedValue({ id: "mach-1", crusherPlantId: "pl-1" }),
            update: machUpdate,
          },
          fuelTank: {
            findFirst: vi.fn().mockResolvedValue({
              id: "tank-1",
              currentBalance: new Prisma.Decimal("500"),
            }),
            update: tankUpdate,
          },
          fuelIssue: { create: fuelIssueCreate },
          machineryRunningLog: { create: machLogCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new ProductionService(
      prisma,
      { postMovementInTx } as never,
      { publishAfterCommit: vi.fn() } as never
    );
    await svc.postBatchToInventory("org-1", "u-1", "batch-1");

    expect(tankUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentBalance: { decrement: new Prisma.Decimal("65") },
        }),
      })
    );
    expect(fuelIssueCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tankId: "tank-1",
          machineryId: "mach-1",
          quantityLitres: new Prisma.Decimal("65"),
        }),
      })
    );
    expect(machLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          machineryId: "mach-1",
          totalRunningHours: new Prisma.Decimal("8"),
          dieselIssuedLitres: new Prisma.Decimal("65"),
        }),
      })
    );
  });
});
