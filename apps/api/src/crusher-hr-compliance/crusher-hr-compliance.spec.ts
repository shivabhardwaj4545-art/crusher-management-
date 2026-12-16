import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  computeComplianceDocStatus,
  CrusherHrComplianceService,
} from "./crusher-hr-compliance.service";

describe("Crusher Phase 7: Employees, Advances, Payroll, Firm & Compliance", () => {
  it("getHrOverview masks confidential ID/bank fields unless caller has confidential HR permission", async () => {
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          employee: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "emp-1",
                employeeCode: "EMP-1",
                fullName: "Raju",
                roleTitle: "Driver",
                identityDocRef: "1234-5678-9012",
                bankAccountRef: "SBIN0009911",
              },
            ]),
          },
          attendanceRecord: { findMany: vi.fn().mockResolvedValue([]) },
          employeeAdvance: { findMany: vi.fn().mockResolvedValue([]) },
          salaryRecord: { findMany: vi.fn().mockResolvedValue([]) },
        })
      ),
    } as never;

    const svc = new CrusherHrComplianceService(prisma);
    const masked = await svc.getHrOverview("org-1", false);
    expect(masked.employees[0].identityDocRef).toBe("**********9012");
    expect(masked.employees[0].bankAccountRef).toBe("*******9911");

    const full = await svc.getHrOverview("org-1", true);
    expect(full.employees[0].identityDocRef).toBe("1234-5678-9012");
  });

  it("recordAndPaySalary adjusts open advances FIFO and links non-duplicated STAFF_SALARY expense", async () => {
    const advUpdate = vi.fn().mockResolvedValue({});
    const salCreate = vi.fn().mockResolvedValue({ id: "sal-1" });
    const expUpsert = vi.fn().mockResolvedValue({});

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          employee: {
            findFirst: vi.fn().mockResolvedValue({
              id: "emp-1",
              fullName: "Nagesh",
              crusherPlantId: "pl-1",
            }),
          },
          salaryRecord: {
            findUnique: vi.fn().mockResolvedValue(null),
            create: salCreate,
          },
          employeeAdvance: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "adv-1",
                amount: new Prisma.Decimal("5000"),
                recoveredAmount: new Prisma.Decimal("1000"),
              },
            ]),
            update: advUpdate,
          },
          expense: { upsert: expUpsert },
        })
      ),
    } as never;

    const svc = new CrusherHrComplianceService(prisma);
    await svc.recordAndPaySalary("org-1", "hr-1", {
      employeeId: "emp-1",
      salaryMonth: "2026-12",
      basicSalary: "24000",
      overtimeAmount: "1500",
      advanceAdjusted: "2000",
    });

    expect(advUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recoveredAmount: new Prisma.Decimal("3000"),
          status: "PARTIAL",
        }),
      })
    );
    expect(salCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          netSalary: new Prisma.Decimal("23500.00"),
          paidAmount: new Prisma.Decimal("23500.00"),
          paymentStatus: "PAID",
        }),
      })
    );
    expect(expUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId_sourceModule_sourceRecordId: expect.objectContaining({
            sourceModule: "STAFF_SALARY",
            sourceRecordId: "sal-1",
          }),
        }),
      })
    );
  });

  it("createComplianceDocument accepts permanent docs without expiryDate and evaluates statuses accurately", async () => {
    const docCreate = vi.fn().mockResolvedValue({ id: "doc-perm", expiryDate: null });
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({ complianceDocument: { create: docCreate } })
      ),
    } as never;

    const svc = new CrusherHrComplianceService(prisma);
    const created = await svc.createComplianceDocument("org-1", {
      categoryCode: "FIRM_REGISTRATION",
      title: "Firm Registration",
    });

    expect(created.expiryDate).toBeNull();
    expect(computeComplianceDocStatus(null, false, false)).toBe("PERMANENT");
    expect(computeComplianceDocStatus(new Date(Date.now() - 86_400_000), false, true)).toBe(
      "EXPIRED"
    );
    expect(computeComplianceDocStatus(new Date(Date.now() + 10 * 86_400_000), false, true)).toBe(
      "EXPIRING_SOON"
    );
    expect(computeComplianceDocStatus(new Date(Date.now() + 100 * 86_400_000), true, true)).toBe(
      "UNDER_RENEWAL"
    );
  });

  it("renewComplianceDocument records history, updates validity, and posts non-duplicated COMPLIANCE_RENEWAL expense", async () => {
    const renCreate = vi.fn().mockResolvedValue({ id: "ren-1" });
    const docUpdate = vi.fn().mockResolvedValue({ id: "doc-1" });
    const expUpsert = vi.fn().mockResolvedValue({});

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          complianceDocument: {
            findFirst: vi.fn().mockResolvedValue({
              id: "doc-1",
              crusherPlantId: "pl-1",
              categoryCode: "PCB_NOC",
              title: "PCB Consent",
              registrationNumber: "PCB-OLD",
              expiryDate: new Date("2026-12-01"),
              issueDate: new Date("2025-12-01"),
            }),
            update: docUpdate,
          },
          complianceDocumentRenewal: { create: renCreate },
          expense: { upsert: expUpsert },
        })
      ),
    } as never;

    const svc = new CrusherHrComplianceService(prisma);
    await svc.renewComplianceDocument("org-1", "comp-1", "doc-1", {
      newNumber: "PCB-NEW-2027",
      renewalDate: "2026-12-16",
      newExpiryDate: "2027-12-15",
      govtFee: "15000",
      serviceCharges: "2500",
    });

    expect(renCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          previousNumber: "PCB-OLD",
          newNumber: "PCB-NEW-2027",
          totalCost: new Prisma.Decimal("17500.00"),
        }),
      })
    );
    expect(expUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId_sourceModule_sourceRecordId: expect.objectContaining({
            sourceModule: "COMPLIANCE_RENEWAL",
            sourceRecordId: "ren-1",
          }),
        }),
      })
    );
  });

  it("recordRoyaltyTransit rejects duplicate challan numbers", async () => {
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          royaltyTransitRecord: { findUnique: vi.fn().mockResolvedValue({ id: "roy-1" }) },
        })
      ),
    } as never;

    const svc = new CrusherHrComplianceService(prisma);
    await expect(
      svc.recordRoyaltyTransit("org-1", "comp-1", {
        challanNumber: "RC-101",
        materialName: "Stone",
        quantity: "25",
        unitCode: "MT",
        issueDate: "2026-12-16",
      })
    ).rejects.toThrow(ConflictException);
  });
});
