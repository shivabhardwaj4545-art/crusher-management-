import { BadRequestException, ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { SourcingService } from "./sourcing.service";

describe("Crusher Phase 2: Sourcing, Trips, Invoices & Supplier Ledger", () => {
  it("SUPPLIER_DELIVERY posts stock IN, computes acquisition cost, and creates supplier invoice", async () => {
    const postMovementInTx = vi.fn().mockResolvedValue({
      movementId: "mv-1",
      balanceAfter: "150.0000",
      outboxIds: ["ev-mv"],
    });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = { publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const sourcingCreate = vi.fn().mockResolvedValue({
      id: "src-rec-1",
      referenceNo: "SRC-1",
      sourcingMode: "SUPPLIER_DELIVERY",
      status: "RECEIVED",
      items: [],
      trip: null,
    });
    const invoiceCreate = vi.fn().mockResolvedValue({ id: "pinv-1" });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: { findFirst: vi.fn().mockResolvedValue({ id: "sup-1" }) },
          sourcingRecord: {
            findFirst: vi.fn().mockResolvedValue(null),
            create: sourcingCreate,
          },
          purchaseInvoice: {
            findUnique: vi.fn().mockResolvedValue(null),
            create: invoiceCreate,
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new SourcingService(prisma, inventory, outbox);
    const rec = await svc.createSourcingRecord("org-1", "u-1", {
      sourcingMode: "SUPPLIER_DELIVERY",
      procurementType: "RAW_STONE",
      supplierId: "sup-1",
      warehouseId: "wh-raw",
      purchaseDate: "2026-12-16",
      transportCharges: "3000",
      loadingCharges: "500",
      royaltyCharges: "1500",
      receiveImmediately: true,
      supplierInvoiceNo: "SUP-INV-101",
      items: [
        {
          materialId: "mat-stone",
          unitCode: "MT",
          orderedQty: "50",
          unitRate: "300",
        },
      ],
    });

    expect(rec.status).toBe("RECEIVED");
    expect(postMovementInTx).toHaveBeenCalledTimes(1);
    expect(sourcingCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          materialValue: new Prisma.Decimal("15000.00"),
          totalAcquisitionCost: new Prisma.Decimal("20000.00"),
        }),
      })
    );
    expect(invoiceCreate).toHaveBeenCalledTimes(1);
    expect(outbox.publishAfterCommit).toHaveBeenCalledWith("org-1", ["ev-mv"]);
  });

  it("SELF_PICKUP creates linked VehicleTrip and calculates distance & acquisition cost", async () => {
    const postMovementInTx = vi.fn().mockResolvedValue({
      movementId: "mv-2",
      balanceAfter: "24.0000",
      outboxIds: ["ev-mv2"],
    });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = { publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const tripCreate = vi.fn().mockResolvedValue({
      id: "trip-1",
      tripNumber: "TRP-1",
      distanceTravelled: new Prisma.Decimal("55"),
    });
    const sourcingCreate = vi.fn().mockResolvedValue({
      id: "src-rec-2",
      referenceNo: "SRC-2",
      tripId: "trip-1",
      status: "RECEIVED",
      items: [],
      trip: { id: "trip-1" },
    });
    const invoiceCreate = vi.fn().mockResolvedValue({ id: "pinv-2" });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: { findFirst: vi.fn().mockResolvedValue({ id: "sup-1" }) },
          vehicleTrip: { create: tripCreate },
          sourcingRecord: { create: sourcingCreate },
          purchaseInvoice: {
            findUnique: vi.fn().mockResolvedValue(null),
            create: invoiceCreate,
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new SourcingService(prisma, inventory, outbox);
    await svc.createSourcingRecord("org-1", "u-1", {
      sourcingMode: "SELF_PICKUP",
      procurementType: "SAND_GRAVEL",
      supplierId: "sup-1",
      warehouseId: "wh-raw",
      purchaseDate: "2026-12-16",
      vehicleNumber: "KA01AK1024",
      vehicleOwnership: "RENTED",
      startOdometer: "1000",
      endOdometer: "1055",
      vehicleRentalCost: "2000",
      tollCharges: "250",
      receiveImmediately: true,
      items: [
        {
          materialId: "mat-gravel",
          unitCode: "MT",
          orderedQty: "20",
          unitRate: "320",
        },
      ],
    });

    expect(tripCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tripPurpose: "SELF_PICKUP",
          distanceTravelled: new Prisma.Decimal("55"),
          vehicleRentalCost: new Prisma.Decimal("2000"),
        }),
      })
    );
    expect(sourcingCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tripId: "trip-1",
          totalAcquisitionCost: new Prisma.Decimal("8650.00"),
        }),
      })
    );
  });

  it("OWN_SOURCE forbids supplier invoices, tracks non-zero costs, and increments source extraction", async () => {
    const svcReject = new SourcingService({} as never, {} as never, {} as never);
    await expect(
      svcReject.createSourcingRecord("org-1", "u-1", {
        sourcingMode: "OWN_SOURCE",
        procurementType: "RAW_STONE",
        sourceId: "src-1",
        supplierInvoiceNo: "FAKE-INV",
        purchaseDate: "2026-12-16",
        items: [{ materialId: "m-1", unitCode: "MT", orderedQty: "10", unitRate: "0" }],
      })
    ).rejects.toThrow(BadRequestException);

    const postMovementInTx = vi.fn().mockResolvedValue({
      movementId: "mv-3",
      balanceAfter: "40.0000",
      outboxIds: [],
    });
    const sourceUpdate = vi.fn().mockResolvedValue({});
    const sourcingCreate = vi.fn().mockResolvedValue({
      id: "src-rec-3",
      status: "RECEIVED",
      items: [],
    });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          materialSource: {
            findFirst: vi.fn().mockResolvedValue({ id: "src-1", isActive: true }),
            update: sourceUpdate,
          },
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "src-1",
              extracted_to_date: new Prisma.Decimal("100"),
              approved_limit_qty: new Prisma.Decimal("500"),
            },
          ]),
          sourcingRecord: { create: sourcingCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svcOk = new SourcingService(
      prisma,
      { postMovementInTx } as unknown as InventoryService,
      { publishAfterCommit: vi.fn() } as unknown as OutboxService
    );
    await svcOk.createSourcingRecord("org-1", "u-1", {
      sourcingMode: "OWN_SOURCE",
      procurementType: "RAW_STONE",
      sourceId: "src-1",
      warehouseId: "wh-raw",
      purchaseDate: "2026-12-16",
      extractionExpenses: "3000",
      royaltyCharges: "2000",
      labourExpenses: "1200",
      receiveImmediately: true,
      items: [{ materialId: "m-1", unitCode: "MT", orderedQty: "40", unitRate: "0" }],
    });

    expect(sourceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          extractedToDate: new Prisma.Decimal("140"),
        }),
      })
    );
    expect(sourcingCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          totalAcquisitionCost: new Prisma.Decimal("6200.00"),
        }),
      })
    );
  });

  it("createPurchaseInvoice rejects duplicate supplier invoice numbers", async () => {
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          purchaseInvoice: {
            findUnique: vi.fn().mockResolvedValue({ id: "existing-inv" }),
          },
        })
      ),
    } as never;

    const svc = new SourcingService(prisma, {} as never, {} as never);
    await expect(
      svc.createPurchaseInvoice("org-1", "u-1", {
        supplierId: "sup-1",
        invoiceNumber: "INV-2026-01",
        invoiceDate: "2026-12-16",
        subtotal: "10000",
      })
    ).rejects.toThrow(ConflictException);
  });

  it("recordSupplierPayment prevents over-allocation against invoice balance", async () => {
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: { findFirst: vi.fn().mockResolvedValue({ id: "sup-1" }) },
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "inv-1",
              supplier_id: "sup-1",
              total_amount: new Prisma.Decimal("10000.00"),
              paid_amount: new Prisma.Decimal("7000.00"),
              credited_amount: new Prisma.Decimal("0.00"),
            },
          ]),
        })
      ),
    } as never;

    const svc = new SourcingService(prisma, {} as never, {} as never);
    await expect(
      svc.recordSupplierPayment("org-1", "u-1", {
        supplierId: "sup-1",
        paymentDate: "2026-12-16",
        amount: "4000",
        method: "BANK_TRANSFER",
        allocations: [{ invoiceId: "inv-1", amount: "4000" }],
      })
    ).rejects.toThrow(ConflictException);
  });

  it("createSourcingRecord auto-creates supplier from supplierName and records partial payment immediately", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv-1", balanceAfter: "100", outboxIds: [] });
    const partyCreate = vi.fn().mockResolvedValue({ id: "sup-new", name: "Hill Stone Quarry" });
    const invCreate = vi.fn().mockResolvedValue({ id: "pinv-1" });
    const invUpdate = vi.fn().mockResolvedValue({});
    const payCreate = vi.fn().mockResolvedValue({ id: "spay-1" });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: {
            findFirst: vi.fn().mockResolvedValue(null),
            create: partyCreate,
          },
          sourcingRecord: {
            create: vi.fn().mockResolvedValue({
              id: "src-new",
              referenceNo: "SRC-1",
              sourcingMode: "SUPPLIER_DELIVERY",
              status: "RECEIVED",
              totalAcquisitionCost: new Prisma.Decimal("5000.00"),
            }),
          },
          purchaseInvoice: {
            findUnique: vi.fn().mockResolvedValue(null),
            create: invCreate,
            update: invUpdate,
          },
          supplierPayment: { create: payCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new SourcingService(
      prisma,
      { postMovementInTx } as never,
      { publishAfterCommit: vi.fn() } as never
    );
    await svc.createSourcingRecord("org-1", "u-1", {
      sourcingMode: "SUPPLIER_DELIVERY",
      procurementType: "RAW_STONE",
      supplierName: "Hill Stone Quarry",
      warehouseId: "wh-raw",
      purchaseDate: "2026-12-18",
      receiveImmediately: true,
      paymentType: "PARTIAL",
      paymentMethod: "CASH",
      paidAmount: "2000",
      items: [
        {
          materialId: "mat-raw",
          unitCode: "MT",
          orderedQty: "10",
          receivedQty: "10",
          unitRate: "500",
        },
      ],
    });

    expect(partyCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "Hill Stone Quarry", isSupplier: true }),
      })
    );
    expect(invUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paidAmount: new Prisma.Decimal("2000.00"),
          status: "PARTIAL",
        }),
      })
    );
    expect(payCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          supplierId: "sup-new",
          amount: new Prisma.Decimal("2000.00"),
          method: "CASH",
        }),
      })
    );
  });

  it("getOverview summarizes Own Source vs Party (Supplier Dropped and Self Dropped)", async () => {
    const sampleRecords = [
      {
        id: "r-1",
        referenceNo: "SRC-OWN-1",
        sourcingMode: "OWN_SOURCE",
        procurementType: "RAW_STONE",
        status: "RECEIVED",
        purchaseDate: new Date("2026-12-30T00:00:00.000Z"),
        totalAcquisitionCost: new Prisma.Decimal("0.00"),
        items: [{ unitCode: "CM", orderedQty: new Prisma.Decimal("40"), receivedQty: new Prisma.Decimal("40") }],
      },
      {
        id: "r-2",
        referenceNo: "SRC-SUP-1",
        sourcingMode: "SUPPLIER_DELIVERY",
        procurementType: "RAW_STONE",
        status: "RECEIVED",
        purchaseDate: new Date("2026-12-30T00:00:00.000Z"),
        totalAcquisitionCost: new Prisma.Decimal("25000.00"),
        items: [{ unitCode: "CM", orderedQty: new Prisma.Decimal("25"), receivedQty: new Prisma.Decimal("25") }],
      },
      {
        id: "r-3",
        referenceNo: "SRC-SELF-1",
        sourcingMode: "SELF_PICKUP",
        procurementType: "RAW_STONE",
        status: "RECEIVED",
        purchaseDate: new Date("2026-12-29T00:00:00.000Z"),
        totalAcquisitionCost: new Prisma.Decimal("12000.00"),
        items: [{ unitCode: "TRIP", orderedQty: new Prisma.Decimal("3"), receivedQty: new Prisma.Decimal("3") }],
      },
    ];

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          sourcingRecord: {
            findMany: vi
              .fn()
              .mockResolvedValueOnce(sampleRecords)
              .mockResolvedValueOnce(sampleRecords),
          },
          purchaseInvoice: { findMany: vi.fn().mockResolvedValue([]) },
          supplierPayment: { findMany: vi.fn().mockResolvedValue([]) },
          purchaseReturn: { findMany: vi.fn().mockResolvedValue([]) },
        })
      ),
    } as never;

    const svc = new SourcingService(
      prisma,
      {} as never,
      { publishAfterCommit: vi.fn() } as never
    );

    const overview = await svc.getOverview("org-1");
    expect(overview.summary.breakdown.ownSource).toEqual({
      count: 1,
      totalQty: "40.00",
      byUnit: { CM: "40.00" },
      totalCost: "0.00",
    });
    expect(overview.summary.breakdown.partyTotal).toEqual({
      count: 2,
      totalQty: "28.00",
      byUnit: { CM: "25.00", TRIP: "3.00" },
      totalCost: "37000.00",
    });
    expect(overview.summary.breakdown.supplierDropped).toEqual({
      count: 1,
      totalQty: "25.00",
      byUnit: { CM: "25.00" },
      totalCost: "25000.00",
    });
    expect(overview.summary.breakdown.selfDropped).toEqual({
      count: 1,
      totalQty: "3.00",
      byUnit: { TRIP: "3.00" },
      totalCost: "12000.00",
    });
  });
});
