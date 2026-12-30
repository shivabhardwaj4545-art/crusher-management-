import { Prisma } from "@prisma/client";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { CRUSHER_ROLE_DEFINITIONS } from "./crusher-rbac.constants";
import { CrusherConfigService } from "./crusher-config.service";
import { resolveOrCreateMaterialInTx } from "./resolve-material.helper";

describe("Crusher Phase 1: Foundation, Master Data & Role Matrix", () => {
  it("createPlant rejects duplicate plant code and creates plant with audit log", async () => {
    const prismaDup = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          crusherPlant: {
            findUnique: vi.fn().mockResolvedValue({ id: "pl-1" }),
          },
        })
      ),
    } as never;

    const svcDup = new CrusherConfigService(prismaDup);
    await expect(
      svcDup.createPlant("org-1", "u-1", {
        code: "CRU-PLANT-01",
        name: "Primary Plant",
      })
    ).rejects.toThrow(ConflictException);

    const auditCreate = vi.fn().mockResolvedValue({});
    const plantCreate = vi.fn().mockResolvedValue({
      id: "pl-2",
      code: "CRU-PLANT-02",
      name: "Secondary Plant",
    });

    const prismaOk = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          crusherPlant: {
            findUnique: vi.fn().mockResolvedValue(null),
            create: plantCreate,
          },
          branch: {
            findFirst: vi.fn().mockResolvedValue({ id: "br-1" }),
          },
          auditLog: {
            create: auditCreate,
          },
        })
      ),
    } as never;

    const svcOk = new CrusherConfigService(prismaOk);
    const created = await svcOk.createPlant("org-1", "u-1", {
      code: "cru-plant-02",
      name: "Secondary Plant",
    });

    expect(created.code).toBe("CRU-PLANT-02");
    expect(plantCreate).toHaveBeenCalled();
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "crusher.plant.created" }),
      })
    );
  });

  it("addUnitConversion rejects non-positive factor or same unit, and saves approved conversions", async () => {
    const svc = new CrusherConfigService({} as never);

    await expect(
      svc.addUnitConversion("org-1", "u-1", "mat-1", {
        fromUnitId: "u-mt",
        toUnitId: "u-kg",
        conversionFactor: "0",
      })
    ).rejects.toThrow(BadRequestException);

    await expect(
      svc.addUnitConversion("org-1", "u-1", "mat-1", {
        fromUnitId: "u-mt",
        toUnitId: "u-mt",
        conversionFactor: "1",
      })
    ).rejects.toThrow(BadRequestException);

    const convUpsert = vi.fn().mockResolvedValue({
      id: "conv-1",
      fromUnit: { code: "MT", name: "Metric Tonne" },
      toUnit: { code: "KG", name: "Kilogram" },
    });
    const auditCreate = vi.fn().mockResolvedValue({});

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          material: {
            findFirst: vi.fn().mockResolvedValue({ id: "mat-1", code: "AGG-20MM" }),
          },
          materialUnitConversion: { upsert: convUpsert },
          auditLog: { create: auditCreate },
        })
      ),
    } as never;

    const svcOk = new CrusherConfigService(prisma);
    const saved = await svcOk.addUnitConversion("org-1", "u-1", "mat-1", {
      fromUnitId: "u-mt",
      toUnitId: "u-kg",
      conversionFactor: "1000",
      densityNote: "Exact SI mass conversion",
    });

    expect(saved.id).toBe("conv-1");
    expect(convUpsert).toHaveBeenCalled();
    expect(auditCreate).toHaveBeenCalled();
  });

  it("createSource links raw materials and records audit trail", async () => {
    const linkCreateMany = vi.fn().mockResolvedValue({ count: 2 });
    const auditCreate = vi.fn().mockResolvedValue({});

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          materialSource: {
            findUnique: vi.fn().mockResolvedValue(null),
            create: vi.fn().mockResolvedValue({
              id: "src-1",
              code: "SRC-OWN-02",
              ownershipType: "OWNED",
            }),
          },
          material: {
            findMany: vi.fn().mockResolvedValue([{ id: "m-1" }, { id: "m-2" }]),
          },
          materialSourceItem: { createMany: linkCreateMany },
          auditLog: { create: auditCreate },
        })
      ),
    } as never;

    const svc = new CrusherConfigService(prisma);
    const src = await svc.createSource("org-1", "u-1", {
      code: "src-own-02",
      name: "Hilltop Quarry",
      ownershipType: "OWNED",
      materialIds: ["m-1", "m-2"],
    });

    expect(src.code).toBe("SRC-OWN-02");
    expect(linkCreateMany).toHaveBeenCalledTimes(1);
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "crusher.source.created" }),
      })
    );
  });

  it("Crusher role matrix enforces separation of duties (Auditor read-only, Billing cannot approve rates)", () => {
    const auditor = CRUSHER_ROLE_DEFINITIONS.find((r) => r.code === "AUDITOR");
    expect(auditor).toBeDefined();
    expect(auditor?.permissions.every((p) => p.action === "read")).toBe(true);

    const billing = CRUSHER_ROLE_DEFINITIONS.find(
      (r) => r.code === "BILLING_OPERATOR"
    );
    expect(billing).toBeDefined();
    expect(
      billing?.permissions.some((p) => p.resource === "rate_approvals")
    ).toBe(false);
    expect(
      billing?.permissions.some(
        (p) => p.resource === "billing" && p.action === "*"
      )
    ).toBe(false);

    const purchaseOp = CRUSHER_ROLE_DEFINITIONS.find(
      (r) => r.code === "PURCHASE_OPERATOR"
    );
    expect(
      purchaseOp?.permissions.some((p) => p.resource === "sources" && p.action === "manage")
    ).toBe(true);

    const prodSup = CRUSHER_ROLE_DEFINITIONS.find(
      (r) => r.code === "PRODUCTION_SUPERVISOR"
    );
    expect(
      prodSup?.permissions.some((p) => p.resource === "production" && p.action === "manage")
    ).toBe(true);
    expect(
      prodSup?.permissions.some((p) => p.resource === "hr" && p.action === "read")
    ).toBe(true);
  });

  it("resolveOrCreateMaterialInTx reuses existing material case-insensitively and auto-creates new typed materials", async () => {
    const matCreate = vi.fn().mockResolvedValue({
      id: "mat-new",
      code: "RIVER_SAND-123",
      name: "River Sand",
      classification: "RAW_MATERIAL",
      defaultPurchaseRate: new Prisma.Decimal("450"),
      defaultSellingRate: new Prisma.Decimal("0"),
      unit: { id: "u-cm", code: "CM", name: "Cubic Meter (CM)" },
    });
    const auditCreate = vi.fn().mockResolvedValue({});

    const created = await resolveOrCreateMaterialInTx(
      {
        material: { findFirst: vi.fn().mockResolvedValue(null), create: matCreate },
        unitOfMeasure: {
          findFirst: vi.fn().mockResolvedValue({ id: "u-cm", code: "CM", name: "Cubic Meter (CM)" }),
        },
        auditLog: { create: auditCreate },
      } as never,
      "org-1",
      "user-1",
      { name: "River Sand", unitCode: "CM", defaultPurchaseRate: "450" }
    );

    expect(created.id).toBe("mat-new");
    expect(matCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "River Sand",
          canPurchase: true,
          canSell: true,
        }),
      })
    );
    expect(auditCreate).toHaveBeenCalled();

    const matUpdate = vi.fn().mockResolvedValue({
      id: "mat-old",
      code: "SOLING",
      name: "Soling",
      classification: "RAW_MATERIAL",
      defaultPurchaseRate: new Prisma.Decimal("320"),
      defaultSellingRate: new Prisma.Decimal("500"),
      unit: { id: "u-cm", code: "CM", name: "Cubic Meter (CM)" },
    });
    const reused = await resolveOrCreateMaterialInTx(
      {
        material: {
          findFirst: vi.fn().mockResolvedValue({
            id: "mat-old",
            code: "SOLING",
            name: "Soling",
            classification: "RAW_MATERIAL",
            canPurchase: true,
            canSell: false,
            canConsumeInProd: true,
            canProduceInProd: false,
            isActive: true,
            defaultPurchaseRate: new Prisma.Decimal("0"),
            defaultSellingRate: new Prisma.Decimal("500"),
            unit: { id: "u-cm", code: "CM", name: "Cubic Meter (CM)" },
          }),
          update: matUpdate,
        },
      } as never,
      "org-1",
      "user-1",
      { name: "soling", canSell: true, defaultPurchaseRate: "320" }
    );

    expect(reused.id).toBe("mat-old");
    expect(matUpdate).toHaveBeenCalled();

    const matCreateTrip = vi.fn().mockResolvedValue({
      id: "mat-trip",
      code: "BOULDER-999",
      name: "Boulder",
      classification: "RAW_MATERIAL",
      defaultPurchaseRate: new Prisma.Decimal("0"),
      defaultSellingRate: new Prisma.Decimal("0"),
      tripPurchaseRate: new Prisma.Decimal("2400"),
      tripSellingRate: new Prisma.Decimal("0"),
      unit: { id: "u-trip", code: "TRIP", name: "Trip" },
    });
    const tripCreated = await resolveOrCreateMaterialInTx(
      {
        material: { findFirst: vi.fn().mockResolvedValue(null), create: matCreateTrip },
        unitOfMeasure: {
          findFirst: vi.fn().mockResolvedValue({ id: "u-trip", code: "TRIP", name: "Trip" }),
        },
        auditLog: { create: auditCreate },
      } as never,
      "org-1",
      "user-1",
      { name: "Boulder", unitCode: "TRIP", tripPurchaseRate: "2400" }
    );
    expect(tripCreated.id).toBe("mat-trip");
    expect(matCreateTrip).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          defaultPurchaseRate: new Prisma.Decimal("0"),
          tripPurchaseRate: new Prisma.Decimal("2400"),
        }),
      })
    );
  });

  it("resolveSafeBackupFilePath rejects path traversal and non-matching backup filenames", () => {
    const svc = new CrusherConfigService({} as never);
    expect(() => svc.resolveSafeBackupFilePath("../../etc/passwd")).toThrow(
      BadRequestException
    );
    expect(() => svc.resolveSafeBackupFilePath("random.sql")).toThrow(
      BadRequestException
    );
    const info = svc.listDatabaseBackups();
    expect(info.schedule).toContain("02:00 AM");
    expect(info.retentionDays).toBeGreaterThan(0);
  });
});
