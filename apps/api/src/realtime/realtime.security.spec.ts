import jwt from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";
import { OutboxService } from "../outbox/outbox.service";
import { RedisService } from "../redis/redis.service";
import { REALTIME_EVENTS } from "./events";
import { RealtimeGateway } from "./realtime.gateway";

describe("Phase 2 Realtime, Outbox & Redis Cache-Aside", () => {
  it("RealtimeGateway disconnects unauthenticated sockets", async () => {
    const redis = { get: vi.fn() } as unknown as RedisService;
    const prisma = { runInTenantTransaction: vi.fn() } as never;
    const gateway = new RealtimeGateway(redis, prisma);

    const disconnect = vi.fn();
    const join = vi.fn();
    await gateway.handleConnection({
      handshake: { headers: {}, auth: {} },
      data: {},
      disconnect,
      join,
    } as never);

    expect(disconnect).toHaveBeenCalledWith(true);
    expect(join).not.toHaveBeenCalled();
  });

  it("RealtimeGateway joins server-assigned org/user/dept rooms and blocks arbitrary room joins", async () => {
    process.env.JWT_ACCESS_SECRET = "test-secret-key-min-32-chars-long";
    const token = jwt.sign(
      {
        userId: "u1",
        organizationId: "org1",
        email: "a@b.com",
        jti: "jti1",
        sessionId: "s1",
      },
      process.env.JWT_ACCESS_SECRET
    );

    const redis = { get: vi.fn().mockResolvedValue(null) } as unknown as RedisService;
    const prisma = {
      runInTenantTransaction: vi
        .fn()
        .mockResolvedValue([{ departmentId: "dept1", branchId: null }]),
    } as never;

    const gateway = new RealtimeGateway(redis, prisma);
    const join = vi.fn();
    const emit = vi.fn();
    const client = {
      id: "sock-1",
      handshake: { headers: { cookie: `aikodx_access=${token}` }, auth: {} },
      data: {},
      disconnect: vi.fn(),
      join,
      emit,
    };

    await gateway.handleConnection(client as never);
    expect(join).toHaveBeenCalledWith([
      "org:org1",
      "org:org1:user:u1",
      "org:org1:dept:dept1",
    ]);

    gateway.handleArbitraryRoomAttempt(client as never);
    expect(emit).toHaveBeenCalledWith("error", {
      code: "FORBIDDEN_ROOM_JOIN",
      message: "Rooms are server-assigned only",
    });
  });

  it("OutboxService publishes events only after commit", async () => {
    const emitToRoom = vi.fn();
    const gateway = { emitToRoom } as unknown as RealtimeGateway;
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          outboxEvent: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "ev1",
                room: "org:org1",
                eventType: REALTIME_EVENTS.INVOICE_ISSUED,
                payload: { invoiceId: "inv-123" },
              },
            ]),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          },
        })
      ),
    } as never;

    const outbox = new OutboxService(prisma, gateway);
    await outbox.publishAfterCommit("org1", ["ev1"]);
    expect(emitToRoom).toHaveBeenCalledWith(
      "org:org1",
      "invoice.issued",
      { invoiceId: "inv-123" }
    );
  });

  it("RedisService.getOrSetCache degrades gracefully to DB loader when Redis is down", async () => {
    delete process.env.REDIS_HOST;
    const redis = new RedisService();
    const loader = vi.fn().mockResolvedValue({ kpi: 42 });

    const res = await redis.getOrSetCache("org:1:dash:civil:abc", 60, loader);
    expect(res).toEqual({ kpi: 42 });
    expect(loader).toHaveBeenCalledTimes(1);
  });
});
