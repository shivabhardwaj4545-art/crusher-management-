import { BadRequestException, ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  CrusherFleetService,
  computeDocExpiryStatus,
  parseVehicleDocFile,
} from "../crusher-fleet/crusher-fleet.service";
import { OutboxService } from "../outbox/outbox.service";
import { REALTIME_EVENTS } from "../realtime/events";
import { FuelService } from "./fuel.service";

describe("Crusher Phase 3: Fuel, Vehicles, Trips, Machinery & Maintenance", () => {
  it("FuelService.recordFuelPurchase increments BULK_TANK balance and creates audit log", async () => {
    const tankUpdate = vi.fn().mockResolvedValue({});
    const purchaseCreate = vi.fn().mockResolvedValue({
      id: "fp-1",
      purchaseMode: "BULK_TANK",
      quantityLitres: new Prisma.Decimal("2000"),
      totalCost: new Prisma.Decimal("182000.00"),
    });
    const outbox = {
      enqueueInTx: vi.fn(),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "tank-1",
              current_balance: new Prisma.Decimal("500"),
              capacity_litres: new Prisma.Decimal("10000"),
            },
          ]),
          fuelTank: { update: tankUpdate },
          fuelPurchase: { findFirst: vi.fn(), create: purchaseCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new FuelService(prisma, outbox);
    const created = await svc.recordFuelPurchase("org-1", "u-1", {
      purchaseMode: "BULK_TANK",
      tankId: "tank-1",
      supplierName: "IOCL Bulk Depot",
      purchaseDate: "2026-12-16",
      quantityLitres: "2000",
      ratePerLitre: "91.00",
    });

    expect(created.id).toBe("fp-1");
    expect(tankUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentBalance: new Prisma.Decimal("2500"),
        }),
      })
    );
    expect(purchaseCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          totalCost: new Prisma.Decimal("182000.00"),
        }),
      })
    );
  });

  it("FuelService.issueFuel rejects insufficient tank balance with ConflictException", async () => {
    const outbox = {
      enqueueInTx: vi.fn(),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "tank-1",
              code: "TANK-MAIN",
              current_balance: new Prisma.Decimal("80"),
              min_stock_threshold: new Prisma.Decimal("200"),
            },
          ]),
        })
      ),
    } as never;

    const svc = new FuelService(prisma, outbox);
    await expect(
      svc.issueFuel("org-1", "u-1", {
        tankId: "tank-1",
        targetType: "VEHICLE",
        vehicleId: "veh-1",
        quantityLitres: "120",
      })
    ).rejects.toThrow(ConflictException);
  });

  it("FuelService.issueFuel deducts stock, flags abnormal consumption, and emits INVENTORY_LOW_STOCK", async () => {
    const tankUpdate = vi.fn().mockResolvedValue({});
    const issueCreate = vi.fn().mockResolvedValue({
      id: "fi-1",
      issueNumber: "FI-123456-10",
      abnormalFlag: true,
    });
    const enqueueInTx = vi.fn().mockResolvedValue("out-low-1");
    const publishAfterCommit = vi.fn().mockResolvedValue(undefined);
    const outbox = { enqueueInTx, publishAfterCommit } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "tank-1",
              code: "TANK-MAIN",
              current_balance: new Prisma.Decimal("500"),
              min_stock_threshold: new Prisma.Decimal("200"),
            },
          ]),
          fuelTank: { update: tankUpdate },
          fuelIssue: { findFirst: vi.fn(), create: issueCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new FuelService(prisma, outbox);
    const issued = await svc.issueFuel("org-1", "u-1", {
      tankId: "tank-1",
      targetType: "MACHINERY",
      machineryId: "mach-dg1",
      quantityLitres: "350",
      hourMeterReading: "1420",
    });

    expect(issued.id).toBe("fi-1");
    expect(tankUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentBalance: new Prisma.Decimal("150"),
        }),
      })
    );
    expect(issueCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          abnormalFlag: true,
        }),
      })
    );
    expect(enqueueInTx).toHaveBeenCalledWith(
      expect.anything(),
      "org-1",
      REALTIME_EVENTS.INVENTORY_LOW_STOCK,
      "org:org-1",
      expect.objectContaining({ balanceAfter: "150.00" })
    );
    expect(publishAfterCommit).toHaveBeenCalledWith("org-1", ["out-low-1"]);
  });

  it("FuelService.reconcileTank records physical discrepancy and adjusts tank balance", async () => {
    const tankUpdate = vi.fn().mockResolvedValue({});
    const reconcileCreate = vi.fn().mockResolvedValue({
      id: "rec-1",
      bookStockLitres: new Prisma.Decimal("1200"),
      physicalLitres: new Prisma.Decimal("1175"),
      discrepancyLitres: new Prisma.Decimal("-25"),
    });
    const outbox = { enqueueInTx: vi.fn(), publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([
            { id: "tank-1", current_balance: new Prisma.Decimal("1200") },
          ]),
          fuelTank: { update: tankUpdate },
          fuelReconciliation: { create: reconcileCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new FuelService(prisma, outbox);
    await svc.reconcileTank("org-1", "u-1", {
      tankId: "tank-1",
      reconcileDate: "2026-12-16",
      physicalLitres: "1175",
      reason: "Dipstick variance check",
    });

    expect(tankUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentBalance: new Prisma.Decimal("1175"),
        }),
      })
    );
    expect(reconcileCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          discrepancyLitres: new Prisma.Decimal("-25"),
        }),
      })
    );
  });

  it("CrusherFleetService.transitionTrip blocks completed trip edits and negative odometer delta", async () => {
    const prismaCompleted = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          vehicleTrip: {
            findFirst: vi.fn().mockResolvedValue({ id: "t-1", status: "COMPLETED" }),
          },
        })
      ),
    } as never;

    const svcCompleted = new CrusherFleetService(prismaCompleted);
    await expect(
      svcCompleted.transitionTrip("org-1", "u-1", "t-1", { status: "IN_TRANSIT" })
    ).rejects.toThrow(BadRequestException);

    const prismaNegOdo = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          vehicleTrip: {
            findFirst: vi.fn().mockResolvedValue({
              id: "t-2",
              status: "IN_TRANSIT",
              startOdometer: new Prisma.Decimal("15000"),
              endOdometer: null,
              distanceTravelled: null,
              vehicleId: "veh-1",
            }),
          },
        })
      ),
    } as never;

    const svcNegOdo = new CrusherFleetService(prismaNegOdo);
    await expect(
      svcNegOdo.transitionTrip("org-1", "u-1", "t-2", {
        status: "COMPLETED",
        endOdometer: "14950",
      })
    ).rejects.toThrow(BadRequestException);
  });

  it("CrusherFleetService.logMachineryRunning computes hour meter difference and rejects reverse readings", async () => {
    const logCreate = vi.fn().mockResolvedValue({ id: "mlog-1" });
    const machUpdate = vi.fn().mockResolvedValue({});

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          machinery: {
            findFirst: vi.fn().mockResolvedValue({ id: "mach-exc1" }),
            update: machUpdate,
          },
          machineryRunningLog: { create: logCreate },
        })
      ),
    } as never;

    const svc = new CrusherFleetService(prisma);
    await svc.logMachineryRunning("org-1", "u-1", {
      machineryId: "mach-exc1",
      logDate: "2026-12-16",
      startHourMeter: "1200.5",
      endHourMeter: "1208.0",
      dieselIssuedLitres: "95",
    });

    expect(logCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          totalRunningHours: new Prisma.Decimal("7.5"),
        }),
      })
    );
    expect(machUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentHourMeter: new Prisma.Decimal("1208"),
        }),
      })
    );

    await expect(
      svc.logMachineryRunning("org-1", "u-1", {
        machineryId: "mach-exc1",
        logDate: "2026-12-16",
        startHourMeter: "1210",
        endHourMeter: "1205",
      })
    ).rejects.toThrow(BadRequestException);
  });

  it("CrusherFleetService.recordMaintenance creates linked Expense without duplicate module tagging and evaluates doc expiry", async () => {
    const maintCreate = vi.fn().mockResolvedValue({ id: "maint-1" });
    const expenseCreate = vi.fn().mockResolvedValue({ id: "exp-1" });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          maintenanceRecord: { create: maintCreate },
          machinery: { update: vi.fn() },
          expense: { create: expenseCreate },
        })
      ),
    } as never;

    const svc = new CrusherFleetService(prisma);
    await svc.recordMaintenance("org-1", "u-1", {
      assetType: "VEHICLE",
      vehicleId: "veh-1",
      maintenanceType: "BREAKDOWN",
      reportedIssue: "Hydraulic pipe burst",
      serviceDate: "2026-12-16",
      sparePartsCost: "4500",
      labourCharges: "1500",
      otherCharges: "500",
    });

    expect(expenseCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: new Prisma.Decimal("6500.00"),
          costBucket: "TRANSPORTATION",
          sourceModule: "MAINTENANCE",
          sourceRecordId: "maint-1",
        }),
      })
    );

    const past = new Date(Date.now() - 5 * 86_400_000);
    const soon = new Date(Date.now() + 10 * 86_400_000);
    const far = new Date(Date.now() + 90 * 86_400_000);
    expect(computeDocExpiryStatus(past, false)).toBe("EXPIRED");
    expect(computeDocExpiryStatus(soon, false)).toBe("EXPIRING_SOON");
    expect(computeDocExpiryStatus(far, false)).toBe("VALID");
    expect(computeDocExpiryStatus(null, false)).toBe("NO_EXPIRY");
  });

  it("parseVehicleDocFile validates magic bytes and rejects mismatched file types", () => {
    const pdfBase64 = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n").toString("base64");
    const parsed = parseVehicleDocFile({
      fileName: "rc_scan.pdf",
      fileMimeType: "application/pdf",
      fileDataBase64: pdfBase64,
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.fileName).toBe("rc_scan.pdf");
    expect(parsed?.fileSizeBytes).toBeGreaterThan(0);

    // Reject spoofed extension/MIME (PNG header declared as PDF)
    const pngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");
    expect(() =>
      parseVehicleDocFile({
        fileName: "fake.pdf",
        fileMimeType: "application/pdf",
        fileDataBase64: pngBase64,
      })
    ).toThrow(BadRequestException);

    // Reject unsupported extension
    expect(() =>
      parseVehicleDocFile({
        fileName: "script.exe",
        fileMimeType: "application/pdf",
        fileDataBase64: pdfBase64,
      })
    ).toThrow(BadRequestException);
  });

  it("FuelService.createTank supports Petrol/Diesel auto-code, initial refill rate, and filledAt date/time", async () => {
    const tankCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: "tank-pet-1",
      ...data,
    }));
    const purchaseCreate = vi.fn().mockResolvedValue({ id: "fp-init-1" });
    const outbox = { enqueueInTx: vi.fn(), publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          fuelTank: {
            findUnique: vi.fn().mockResolvedValue(null),
            create: tankCreate,
          },
          fuelPurchase: { create: purchaseCreate },
        })
      ),
    } as never;

    const svc = new FuelService(prisma, outbox);
    const created = await svc.createTank(
      "org-1",
      {
        name: "Yard Petrol Tank",
        fuelType: "PETROL",
        openingBalance: "500",
        ratePerLitre: "96.50",
        filledAt: "2026-12-29T06:30:00.000Z",
      },
      "u-1"
    );

    expect(created.code).toMatch(/^PTR-YARDPE-\d{3}$/);
    expect(created.currentBalance).toEqual(new Prisma.Decimal("500"));
    expect(purchaseCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fuelType: "PETROL",
          quantityLitres: new Prisma.Decimal("500"),
          ratePerLitre: new Prisma.Decimal("96.50"),
          totalCost: new Prisma.Decimal("48250.00"),
        }),
      })
    );
  });

  it("FuelService.issueFuel deducts 20L from 3400L tank for typed MACHINERY name (JCB) and deleteFuelIssue restores balance", async () => {
    const tankUpdate = vi.fn().mockResolvedValue({});
    const machineryCreate = vi.fn().mockResolvedValue({ id: "mach-jcb" });
    const issueCreate = vi.fn().mockResolvedValue({
      id: "iss-jcb-1",
      issueNumber: "ISS-20270101-001",
      tankId: "tank-1",
      quantityLitres: new Prisma.Decimal("20"),
    });
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("evt-1"),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "tank-1",
              code: "DSL-MAIN",
              current_balance: new Prisma.Decimal("3400"),
              min_stock_threshold: new Prisma.Decimal("200"),
            },
          ]),
          machinery: {
            findFirst: vi.fn().mockResolvedValue(null),
            create: machineryCreate,
          },
          fuelTank: { update: tankUpdate },
          fuelIssue: { create: issueCreate, delete: vi.fn() },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new FuelService(prisma, outbox);
    const issued = await svc.issueFuel("org-1", "u-1", {
      tankId: "tank-1",
      targetType: "MACHINERY",
      targetName: "JCB",
      quantityLitres: "20",
    });

    expect(issued.id).toBe("iss-jcb-1");
    expect(machineryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "JCB", category: "EXCAVATOR" }),
      })
    );
    expect(tankUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentBalance: new Prisma.Decimal("3380"),
        }),
      })
    );

    const restoreTankUpdate = vi.fn().mockResolvedValue({});
    const restorePrisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          fuelIssue: {
            findFirst: vi.fn().mockResolvedValue({
              id: "iss-jcb-1",
              issueNumber: "ISS-20270101-001",
              tankId: "tank-1",
              quantityLitres: new Prisma.Decimal("20"),
            }),
            delete: vi.fn().mockResolvedValue({}),
          },
          $queryRaw: vi.fn().mockResolvedValue([
            { id: "tank-1", current_balance: new Prisma.Decimal("3380") },
          ]),
          fuelTank: { update: restoreTankUpdate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const restoreSvc = new FuelService(restorePrisma, outbox);
    const deleted = await restoreSvc.deleteFuelIssue("org-1", "u-owner", "iss-jcb-1");
    expect(deleted.deleted).toBe(true);
    expect(restoreTankUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentBalance: new Prisma.Decimal("3400"),
        }),
      })
    );
  });
});
