import { describe, expect, it, vi } from "vitest";
import { HrService } from "../hr/hr.service";
import { OutboxService } from "../outbox/outbox.service";
import { FleetService } from "./fleet.service";

describe("Phase 5 Fleet, Machinery & HR Attendance", () => {
  it("FleetService.checkAndEmitAlerts enqueues and publishes maintenance & expiry alerts post-commit", async () => {
    const outbox = {
      enqueueInTx: vi
        .fn()
        .mockResolvedValueOnce("ev-m1")
        .mockResolvedValueOnce("ev-v1"),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          machinery: {
            findMany: vi.fn().mockResolvedValue([{ id: "m1", code: "CR-01" }]),
          },
          vehicle: {
            findMany: vi
              .fn()
              .mockResolvedValue([{ id: "v1", registrationNo: "KA01AB1234" }]),
          },
        })
      ),
    } as never;

    const fleet = new FleetService(prisma, outbox);
    const res = await fleet.checkAndEmitAlerts("org1", 7);

    expect(res).toEqual({ dueMachineryCount: 1, expiringVehiclesCount: 1 });
    expect(outbox.publishAfterCommit).toHaveBeenCalledWith("org1", [
      "ev-m1",
      "ev-v1",
    ]);
  });

  it("HrService.markAttendance upserts employee attendance scoped to organization", async () => {
    const upsert = vi.fn().mockResolvedValue({
      id: "att-1",
      status: "PRESENT",
    });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          attendanceRecord: { upsert },
        })
      ),
    } as never;

    const hr = new HrService(prisma);
    const res = await hr.markAttendance(
      "org1",
      "emp-1",
      "2026-12-13",
      "PRESENT",
      "sup-1"
    );

    expect(res.status).toBe("PRESENT");
    expect(upsert).toHaveBeenCalled();
  });
});
