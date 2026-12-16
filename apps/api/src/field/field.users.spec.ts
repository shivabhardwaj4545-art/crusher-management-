import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { OutboxService } from "../outbox/outbox.service";
import { RedisService } from "../redis/redis.service";
import { UsersService } from "../users/users.service";
import { FieldService } from "./field.service";

describe("Employee Credentials & Isolated Field Portal", () => {
  it("FieldService.submitProjectUpdate blocks employees not assigned to the project", async () => {
    const outbox = {
      enqueueInTx: vi.fn(),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          project: {
            findFirst: vi.fn().mockResolvedValue({
              id: "proj-1",
              status: "ACTIVE",
              defaultWarehouseId: null,
            }),
          },
          projectAssignment: {
            findFirst: vi.fn().mockResolvedValue(null),
          },
        })
      ),
    } as never;

    const service = new FieldService(prisma, outbox);

    await expect(
      service.submitProjectUpdate("org-1", "emp-1", "proj-1", {
        reportDate: "2026-12-16",
        labourCount: 12,
        workSummary: "Footing excavation done",
        tomorrowPlan: "PCC pour",
        materialsUsed: [],
      })
    ).rejects.toThrow(ForbiddenException);
  });

  it("FieldService.submitProjectUpdate saves daily update with cement & custom raw materials", async () => {
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-1"),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const createDpr = vi.fn().mockResolvedValue({
      id: "dpr-1",
      status: "SUBMITTED",
      usages: [],
    });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          project: {
            findFirst: vi.fn().mockResolvedValue({
              id: "proj-1",
              status: "ACTIVE",
              defaultWarehouseId: "wh-1",
            }),
          },
          projectAssignment: {
            findFirst: vi.fn().mockResolvedValue({ id: "assign-1" }),
          },
          dailyProgressReport: {
            create: createDpr,
          },
        })
      ),
    } as never;

    const service = new FieldService(prisma, outbox);
    const created = await service.submitProjectUpdate("org-1", "emp-1", "proj-1", {
      reportDate: "2026-12-16",
      labourCount: 18,
      workSummary: "Column concreting completed on Grid A",
      tomorrowPlan: "Curing and shuttering for Grid B",
      otherDetails: "Mixer serviced in afternoon",
      materialsUsed: [
        { materialId: "mat-cem", materialName: "Cement", unitLabel: "BAG", quantityUsed: "45" },
        { materialName: "River Sand", unitLabel: "MT", quantityUsed: "6.5" },
      ],
    });

    expect(created.id).toBe("dpr-1");
    expect(createDpr).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          labourCount: 18,
          workSummary: "Column concreting completed on Grid A",
          tomorrowPlan: "Curing and shuttering for Grid B",
          otherDetails: "Mixer serviced in afternoon",
        }),
      })
    );
    expect(outbox.publishAfterCommit).toHaveBeenCalledWith("org-1", ["ev-1"]);
  });

  it("UsersService.updateEmployeeLogin revokes sessions when deactivating an employee", async () => {
    const redis = { set: vi.fn() } as unknown as RedisService;
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          user: {
            findFirst: vi.fn().mockResolvedValue({
              id: "emp-1",
              roleAssignments: [{ role: { code: "SITE_EMPLOYEE" } }],
            }),
            update: vi.fn().mockResolvedValue({
              id: "emp-1",
              email: "ramesh.civil",
              fullName: "Ramesh Kumar",
              isActive: false,
            }),
          },
          userSession: {
            findMany: vi.fn().mockResolvedValue([{ jti: "jti-1" }]),
            updateMany,
          },
          auditLog: {
            create: vi.fn().mockResolvedValue({}),
          },
        })
      ),
    } as never;

    const service = new UsersService(prisma, redis);
    const res = await service.updateEmployeeLogin("org-1", "admin-1", "emp-1", {
      isActive: false,
    });

    expect(res.isActive).toBe(false);
    expect(updateMany).toHaveBeenCalled();
    expect(redis.set).toHaveBeenCalledWith(
      "sess:revoked:jti-1",
      "1",
      expect.any(Number)
    );
  });
});
