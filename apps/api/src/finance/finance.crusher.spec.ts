import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { ApprovalsService } from "../approvals/approvals.service";
import { CrusherService } from "../crusher/crusher.service";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { ProcurementService } from "../procurement/procurement.service";
import { RedisService } from "../redis/redis.service";
import { FinanceService } from "./finance.service";

describe("Phase 4 Crusher, Procurement, Finance & Approvals", () => {
  it("CrusherService computes net weight, deducts stock, and emits outbox events post-commit", async () => {
    const postMovementInTx = vi.fn().mockResolvedValue({
      movementId: "mv-1",
      balanceAfter: "80.0000",
      outboxIds: ["ev-mv"],
    });
    const outbox = {
      enqueueInTx: vi
        .fn()
        .mockResolvedValueOnce("ev-weigh")
        .mockResolvedValueOnce("ev-disp"),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          weighbridgeTicket: {
            findFirst: vi.fn().mockResolvedValue({
              id: "tk-1",
              warehouseId: "wh-1",
              materialId: "mat-1",
              tareWeight: new Prisma.Decimal("10.0000"),
              status: "WEIGH_IN",
            }),
            update: vi.fn().mockResolvedValue({
              id: "tk-1",
              netWeight: new Prisma.Decimal("20.0000"),
              status: "COMPLETED",
            }),
          },
          crusherDispatch: {
            create: vi.fn().mockResolvedValue({ id: "disp-1", status: "POSTED" }),
          },
        })
      ),
    } as never;

    const crusher = new CrusherService(
      prisma,
      { postMovementInTx } as unknown as InventoryService,
      outbox
    );

    const res = await crusher.completeWeighOutAndDispatch("org1", "tk-1", "op1", {
      grossWeight: "30.0000",
      customerName: "Apex Infra",
      unitRate: "750.00",
    });

    expect(res.dispatch.status).toBe("POSTED");
    expect(postMovementInTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ referenceType: "CRUSHER_DISPATCH" })
    );
    expect(outbox.publishAfterCommit).toHaveBeenCalledWith("org1", [
      "ev-mv",
      "ev-weigh",
      "ev-disp",
    ]);
  });

  it("ProcurementService.receiveGoods posts IN movement and marks PO RECEIVED", async () => {
    const postMovementInTx = vi.fn().mockResolvedValue({
      movementId: "mv-grn",
      balanceAfter: "50.0000",
      outboxIds: ["ev-grn"],
    });
    const outbox = {
      enqueueInTx: vi.fn(),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const poUpdate = vi.fn().mockResolvedValue({});
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          purchaseOrder: {
            findFirst: vi.fn().mockResolvedValue({
              id: "po-1",
              materialId: "mat-1",
              orderedQty: new Prisma.Decimal("50.0000"),
              receivedQty: new Prisma.Decimal("0.0000"),
            }),
            update: poUpdate,
          },
          goodsReceiptNote: {
            create: vi.fn().mockResolvedValue({ id: "grn-1" }),
          },
        })
      ),
    } as never;

    const procurement = new ProcurementService(
      prisma,
      { postMovementInTx } as unknown as InventoryService,
      outbox
    );

    await procurement.receiveGoods("org1", "po-1", "u1", {
      warehouseId: "wh-1",
      receivedQty: "50.0000",
    });

    expect(poUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "RECEIVED" }),
      })
    );
    expect(outbox.publishAfterCommit).toHaveBeenCalledWith("org1", ["ev-grn"]);
  });

  it("FinanceService issues configurable-tax invoice and rejects payment overpayment", async () => {
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-fin"),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const prismaInvoice = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          invoice: {
            findFirst: vi.fn().mockResolvedValue(null),
            create: vi.fn().mockImplementation(({ data }) =>
              Promise.resolve({ id: "inv-1", ...data })
            ),
          },
          taxConfig: {
            findFirst: vi.fn().mockResolvedValue({
              id: "tax-1",
              ratePercent: new Prisma.Decimal("18.0000"),
            }),
          },
          $queryRaw: vi
            .fn()
            .mockResolvedValue([
              { id: "seq-1", prefix: "AKX-", padding: 5, next_number: 1 },
            ]),
          invoiceSequenceConfig: { update: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const finance = new FinanceService(
      prismaInvoice,
      outbox,
      {} as RedisService
    );
    const inv = await finance.issueInvoice("org1", "u1", {
      sequenceCode: "DEFAULT",
      taxConfigId: "tax-1",
      customerName: "Metro Builders",
      subtotal: "1000.00",
      idempotencyKey: "idem-inv-1",
    });

    expect(inv.invoiceNumber).toBe("AKX-00001");
    expect(new Prisma.Decimal(inv.totalAmount).toFixed(2)).toBe("1180.00");

    // Payment overpayment check
    const prismaOverpay = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          payment: { findFirst: vi.fn().mockResolvedValue(null) },
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "inv-1",
              total_amount: new Prisma.Decimal("1180.00"),
              paid_amount: new Prisma.Decimal("1000.00"),
            },
          ]),
        })
      ),
    } as never;

    const financeOverpay = new FinanceService(
      prismaOverpay,
      outbox,
      {} as RedisService
    );

    await expect(
      financeOverpay.recordPayment("org1", "inv-1", "u1", {
        amount: "200.00",
        method: "NEFT",
      })
    ).rejects.toThrow(ConflictException);
  });

  it("ApprovalsService evaluates configurable ApprovalRule thresholds", async () => {
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-app"),
      publishAfterCommit: vi.fn(),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          approvalRule: {
            findFirst: vi.fn().mockResolvedValue({
              id: "rule-1",
              minAmount: new Prisma.Decimal("5000.00"),
              requiredRoleCode: "OWNER",
            }),
          },
          approvalRequest: {
            create: vi.fn().mockImplementation(({ data }) =>
              Promise.resolve({ id: "app-1", ...data })
            ),
          },
        })
      ),
    } as never;

    const approvals = new ApprovalsService(prisma, outbox);
    const req = await approvals.requestApproval(
      "org1",
      "u1",
      "purchase_orders",
      "po-1",
      "12000.00"
    );

    expect(req.status).toBe("PENDING");
    expect(outbox.publishAfterCommit).toHaveBeenCalledWith("org1", ["ev-app"]);
  });
});
