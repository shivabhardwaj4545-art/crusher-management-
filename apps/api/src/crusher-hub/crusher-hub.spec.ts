import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { REALTIME_EVENTS } from "../realtime/events";
import { CrusherHubService } from "./crusher-hub.service";

describe("Crusher Phase 8: Civil Transfers, GPS Telemetry, Reports & Executive Dashboard", () => {
  it("createAndDispatchCivilTransfer deducts Crusher stock via TRANSFER_OUT and defaults isInterEntitySale=false", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv-tr", balanceAfter: "200", outboxIds: ["ev-mv"] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const enqueueInTx = vi.fn().mockResolvedValue("ev-tr");
    const publishAfterCommit = vi.fn().mockResolvedValue(undefined);
    const outbox = { enqueueInTx, publishAfterCommit } as unknown as OutboxService;

    const transferCreate = vi.fn().mockResolvedValue({
      id: "tr-1",
      status: "IN_TRANSIT",
      isInterEntitySale: false,
      items: [{ materialId: "mat-20", dispatchedQty: new Prisma.Decimal("25") }],
    });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          department: {
            findFirst: vi
              .fn()
              .mockResolvedValueOnce({ id: "dept-crusher" })
              .mockResolvedValueOnce({ id: "dept-civil" }),
          },
          interDeptTransfer: { create: transferCreate },
        })
      ),
    } as never;

    const svc = new CrusherHubService(prisma, inventory, outbox);
    const res = await svc.createAndDispatchCivilTransfer("org-1", "u-1", {
      fromWarehouseId: "wh-crusher",
      toWarehouseId: "wh-civil",
      projectId: "proj-nh27",
      vehicleNumber: "KA01TR200",
      items: [{ materialId: "mat-20", quantity: "25", unitRate: "800" }],
    });

    expect(res.isInterEntitySale).toBe(false);
    expect(postMovementInTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        warehouseId: "wh-crusher",
        movementType: "TRANSFER_OUT",
        quantityDelta: "-25",
      })
    );
    expect(enqueueInTx).toHaveBeenCalledWith(
      expect.anything(),
      "org-1",
      REALTIME_EVENTS.TRANSFER_STATUS_CHANGED,
      "org:org-1",
      expect.objectContaining({ status: "IN_TRANSIT" })
    );
    expect(publishAfterCommit).toHaveBeenCalledWith("org-1", ["ev-mv", "ev-tr"]);
  });

  it("receiveCivilTransferWithVariance credits Civil store, returns rejected qty to Crusher, and rejects excess", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv", balanceAfter: "22", outboxIds: ["ev-1"] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-done"),
      publishAfterCommit: vi.fn().mockResolvedValue(undefined),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          interDeptTransfer: {
            findFirst: vi.fn().mockResolvedValue({
              id: "tr-1",
              status: "IN_TRANSIT",
              fromWarehouseId: "wh-crusher",
              toWarehouseId: "wh-civil",
              items: [
                {
                  id: "ti-1",
                  materialId: "mat-20",
                  requestedQty: new Prisma.Decimal("25"),
                },
              ],
            }),
            update: vi.fn().mockResolvedValue({ id: "tr-1", status: "RECEIVED" }),
          },
          interDeptTransferItem: { update: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new CrusherHubService(prisma, inventory, outbox);
    await svc.receiveCivilTransferWithVariance("org-1", "u-site", "tr-1", {
      items: [
        {
          itemId: "ti-1",
          receivedQty: "22",
          transitLossQty: "1",
          rejectedQty: "2",
        },
      ],
    });

    expect(postMovementInTx).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        warehouseId: "wh-civil",
        movementType: "TRANSFER_IN",
        quantityDelta: "22",
      })
    );
    expect(postMovementInTx).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({
        warehouseId: "wh-crusher",
        movementType: "TRANSFER_IN",
        quantityDelta: "2",
        referenceType: "INTER_DEPT_TRANSFER_RETURN",
      })
    );

    await expect(
      svc.receiveCivilTransferWithVariance("org-1", "u-site", "tr-1", {
        items: [{ itemId: "ti-1", receivedQty: "30" }],
      })
    ).rejects.toThrow(ConflictException);
  });

  it("ingestGpsPing marks demo mode telemetry clearly and updates device status to ONLINE", async () => {
    const locCreate = vi.fn().mockResolvedValue({});
    const devUpdate = vi.fn().mockResolvedValue({ id: "dev-1", connectivityStatus: "ONLINE" });
    const inventory = { postMovementInTx: vi.fn() } as unknown as InventoryService;
    const outbox = { enqueueInTx: vi.fn(), publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          gpsDevice: {
            findFirst: vi.fn().mockResolvedValue({
              id: "dev-1",
              provider: { isDemoMode: true },
            }),
            update: devUpdate,
          },
          gpsLocationRecord: { create: locCreate },
        })
      ),
    } as never;

    const svc = new CrusherHubService(prisma, inventory, outbox);
    await svc.ingestGpsPing("org-1", {
      deviceId: "dev-1",
      latitude: "27.8825",
      longitude: "94.5521",
      speedKmh: "42",
      locationName: "Dipa Quarry Gate",
    });

    expect(locCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isDemoData: true }),
      })
    );
    expect(devUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          connectivityStatus: "ONLINE",
          isDemoData: true,
        }),
      })
    );
  });

  it("exportReportCsv escapes commas/quotes cleanly for SALES suite", async () => {
    const inventory = { postMovementInTx: vi.fn() } as unknown as InventoryService;
    const outbox = { enqueueInTx: vi.fn(), publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          salesDispatch: {
            findMany: vi.fn().mockResolvedValue([
              {
                serialNo: "301",
                dispatchNumber: "DSP-1",
                supplyChallanNo: "SC-301",
                challanNumber: "DC-1",
                dispatchDate: new Date("2026-12-16"),
                vehicleNumber: "AR-01-4411",
                transportCharges: new Prisma.Decimal("500"),
                status: "DISPATCHED",
                customer: { name: "Metro, Infra Corp" },
                items: [
                  {
                    dispatchedQty: new Prisma.Decimal("20"),
                    unitCode: "MT",
                    totalLineAmount: new Prisma.Decimal("16000"),
                    material: { name: "20mm Aggregate" },
                  },
                ],
              },
            ]),
          },
        })
      ),
    } as never;

    const svc = new CrusherHubService(prisma, inventory, outbox);
    const out = await svc.exportReportCsv("org-1", "SALES");

    expect(out.filename).toContain("crusher_sales_report_");
    expect(out.csv).toContain('"Metro, Infra Corp"');
    expect(out.csv).toContain("301,DSP-1,SC-301,2026-12-16");
    expect(out.csv).toContain("16500.00");
  });
});
