import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { OutboxService } from "../outbox/outbox.service";
import { ProjectsService } from "../projects/projects.service";
import { RedisService } from "../redis/redis.service";
import { TransfersService } from "../transfers/transfers.service";
import { InventoryService } from "./inventory.service";

describe("Phase 3 Inventory, DPR & Inter-Dept Transfers", () => {
  it("InventoryService.postMovementInTx rejects negative stock and updates Decimal balance with FOR UPDATE", async () => {
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-1"),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;
    const redis = {} as RedisService;
    const service = new InventoryService({} as never, outbox, redis);

    const txInsufficient = {
      $queryRaw: vi
        .fn()
        .mockResolvedValue([
          { id: "bal-1", quantity_on_hand: new Prisma.Decimal("5.0000"), version: 1 },
        ]),
    };

    await expect(
      service.postMovementInTx(txInsufficient as never, {
        organizationId: "org1",
        warehouseId: "wh1",
        materialId: "mat1",
        movementType: "OUT",
        quantityDelta: "-6.0000",
        referenceType: "DPR",
        referenceId: "dpr1",
        createdById: "u1",
      })
    ).rejects.toThrow(ConflictException);

    const updateBalance = vi.fn().mockResolvedValue({});
    const createMovement = vi.fn().mockResolvedValue({ id: "mv-1" });
    const txValid = {
      $queryRaw: vi
        .fn()
        .mockResolvedValue([
          { id: "bal-1", quantity_on_hand: new Prisma.Decimal("10.5000"), version: 1 },
        ]),
      inventoryBalance: { update: updateBalance },
      inventoryMovement: { create: createMovement },
      material: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ reorderLevel: new Prisma.Decimal("8.0000") }),
      },
    };

    const res = await service.postMovementInTx(txValid as never, {
      organizationId: "org1",
      warehouseId: "wh1",
      materialId: "mat1",
      movementType: "OUT",
      quantityDelta: "-3.2500",
      referenceType: "DPR",
      referenceId: "dpr1",
      createdById: "u1",
    });

    expect(res.balanceAfter).toBe("7.2500");
    expect(res.outboxIds).toHaveLength(2); // movement.posted + low_stock
    expect(updateBalance).toHaveBeenCalled();
  });

  it("ProjectsService.approveDpr deducts stock, updates BOQ, and publishes post-commit", async () => {
    const postMovementInTx = vi.fn().mockResolvedValue({
      movementId: "mv-1",
      balanceAfter: "10.0000",
      outboxIds: ["ev-mv"],
    });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-dpr"),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const boqUpdate = vi.fn().mockResolvedValue({});
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          dailyProgressReport: {
            findFirst: vi.fn().mockResolvedValue({
              id: "dpr-1",
              warehouseId: "wh-1",
              status: "SUBMITTED",
              usages: [
                {
                  materialId: "mat-1",
                  boqItemId: "boq-1",
                  quantityUsed: new Prisma.Decimal("2.5000"),
                },
              ],
            }),
            update: vi.fn().mockResolvedValue({ id: "dpr-1", status: "APPROVED" }),
          },
          boqItem: { update: boqUpdate },
        })
      ),
    } as never;

    const projects = new ProjectsService(prisma, inventory, outbox);
    const updated = await projects.approveDpr("org1", "dpr-1", "mgr-1");

    expect(updated.status).toBe("APPROVED");
    expect(postMovementInTx).toHaveBeenCalledTimes(1);
    expect(boqUpdate).toHaveBeenCalledTimes(1);
    expect(outbox.publishAfterCommit).toHaveBeenCalledWith("org1", [
      "ev-mv",
      "ev-dpr",
    ]);
  });

  it("TransfersService.dispatchTransfer posts TRANSFER_OUT and publishes post-commit", async () => {
    const postMovementInTx = vi.fn().mockResolvedValue({
      movementId: "mv-tr",
      balanceAfter: "5.0000",
      outboxIds: ["ev-mv"],
    });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-tr"),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          interDeptTransfer: {
            findFirst: vi.fn().mockResolvedValue({
              id: "tr-1",
              fromWarehouseId: "wh-crusher",
              toWarehouseId: "wh-civil",
              status: "APPROVED",
              items: [
                {
                  id: "ti-1",
                  materialId: "mat-agg",
                  requestedQty: new Prisma.Decimal("15.0000"),
                },
              ],
            }),
            update: vi.fn().mockResolvedValue({ id: "tr-1", status: "IN_TRANSIT" }),
          },
        })
      ),
    } as never;

    const transfers = new TransfersService(prisma, inventory, outbox);
    const updated = await transfers.dispatchTransfer("org1", "tr-1", "store-1");

    expect(updated.status).toBe("IN_TRANSIT");
    expect(postMovementInTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ movementType: "TRANSFER_OUT" })
    );
    expect(outbox.publishAfterCommit).toHaveBeenCalledWith("org1", [
      "ev-mv",
      "ev-tr",
    ]);
  });
});
