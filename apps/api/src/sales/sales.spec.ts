import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { REALTIME_EVENTS } from "../realtime/events";
import { SalesService } from "./sales.service";

describe("Crusher Phase 5: Customer Orders, Rate Approvals, Dispatch & Billing", () => {
  it("createOrder triggers RateApprovalRequest when discounted beyond rule threshold", async () => {
    const orderCreate = vi.fn().mockResolvedValue({
      id: "ord-1",
      orderNumber: "ORD-1001",
      status: "PENDING_RATE_APPROVAL",
      items: [{ id: "oi-1" }],
    });
    const reqCreate = vi.fn().mockResolvedValue({ id: "ra-1" });
    const enqueueInTx = vi.fn().mockResolvedValue("ev-ra-1");
    const publishAfterCommit = vi.fn().mockResolvedValue(undefined);
    const inventory = { postMovementInTx: vi.fn() } as unknown as InventoryService;
    const outbox = { enqueueInTx, publishAfterCommit } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: {
            findFirst: vi.fn().mockResolvedValue({
              id: "cust-1",
              name: "Metro Infra",
              creditLimit: new Prisma.Decimal("500000"),
            }),
          },
          rateApprovalRule: {
            findFirst: vi.fn().mockResolvedValue({
              approvalMode: "ABOVE_DISCOUNT_PCT",
              maxAutoDiscountPct: new Prisma.Decimal("3.00"),
            }),
          },
          priceListItem: {
            findMany: vi.fn().mockResolvedValue([
              {
                materialId: "mat-20",
                unitCode: "MT",
                standardRate: new Prisma.Decimal("820"),
                minimumRate: new Prisma.Decimal("760"),
                taxPercent: new Prisma.Decimal("5"),
              },
            ]),
          },
          material: {
            findMany: vi.fn().mockResolvedValue([
              { id: "mat-20", name: "20mm", defaultSellingRate: new Prisma.Decimal("820") },
            ]),
          },
          invoice: { findMany: vi.fn().mockResolvedValue([]) },
          customerOrder: { findFirst: vi.fn(), create: orderCreate },
          rateApprovalRequest: { create: reqCreate },
        })
      ),
    } as never;

    const svc = new SalesService(prisma, inventory, outbox);
    const res = await svc.createOrder("org-1", "u-1", {
      customerId: "cust-1",
      orderDate: "2026-12-16",
      items: [
        {
          materialId: "mat-20",
          unitCode: "MT",
          orderedQty: "100",
          requestedRate: "770",
          reason: "Bulk discount",
        },
      ],
    });

    expect(res.status).toBe("PENDING_RATE_APPROVAL");
    expect(reqCreate).toHaveBeenCalledTimes(1);
    expect(enqueueInTx).toHaveBeenCalledWith(
      expect.anything(),
      "org-1",
      REALTIME_EVENTS.APPROVAL_REQUESTED,
      "org:org-1",
      expect.objectContaining({ type: "RATE_APPROVAL" })
    );
    expect(publishAfterCommit).toHaveBeenCalledWith("org-1", ["ev-ra-1"]);
  });

  it("decideRateApproval locks counter-approved rate on CustomerOrderItem and activates order", async () => {
    const orderItemUpdate = vi.fn().mockResolvedValue({});
    const orderUpdate = vi.fn().mockResolvedValue({});
    const reqUpdate = vi.fn().mockResolvedValue({
      id: "ra-1",
      status: "MODIFIED_APPROVED",
      approvedRate: new Prisma.Decimal("790.00"),
    });
    const inventory = { postMovementInTx: vi.fn() } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-dec"),
      publishAfterCommit: vi.fn().mockResolvedValue(undefined),
    } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "ra-1",
              status: "PENDING",
              order_id: "ord-1",
              order_item_id: "oi-1",
              requested_rate: new Prisma.Decimal("770"),
            },
          ]),
          rateApprovalRequest: { update: reqUpdate },
          customerOrderItem: {
            update: orderItemUpdate,
            findMany: vi.fn().mockResolvedValue([{ rateStatus: "APPROVED" }]),
          },
          customerOrder: { update: orderUpdate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new SalesService(prisma, inventory, outbox);
    await svc.decideRateApproval("org-1", "mgr-1", "ra-1", {
      decision: "MODIFIED_APPROVED",
      approvedRate: "790",
      comment: "Approved at 790",
    });

    expect(orderItemUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          approvedRate: new Prisma.Decimal("790.00"),
          rateStatus: "APPROVED",
        }),
      })
    );
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "APPROVED" }),
      })
    );
  });

  it("createAndPostDispatch enforces locked approved rate, rejects over-dispatch, and deducts stock once without weighbridge", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv-1", balanceAfter: "250", outboxIds: ["ev-mv"] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-dsp"),
      publishAfterCommit: vi.fn().mockResolvedValue(undefined),
    } as unknown as OutboxService;

    const dispatchCreate = vi.fn().mockResolvedValue({
      id: "dsp-1",
      dispatchNumber: "DSP-1",
      challanNumber: "DC-1",
      vehicleNumber: "KA01TR100",
    });
    const orderItemUpdate = vi.fn().mockResolvedValue({});

    const prismaOk = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: { findFirst: vi.fn().mockResolvedValue({ id: "cust-1" }) },
          material: {
            findMany: vi.fn().mockResolvedValue([
              { id: "mat-20", name: "20mm", defaultSellingRate: new Prisma.Decimal("820") },
            ]),
          },
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "oi-1",
              ordered_qty: new Prisma.Decimal("100"),
              fulfilled_qty: new Prisma.Decimal("60"),
              approved_rate: new Prisma.Decimal("790.00"),
              rate_status: "APPROVED",
              tax_percent: new Prisma.Decimal("5"),
            },
          ]),
          salesDispatch: {
            findFirst: vi.fn(),
            count: vi.fn().mockResolvedValue(0),
            create: dispatchCreate,
          },
          customerOrderItem: {
            update: orderItemUpdate,
            findMany: vi
              .fn()
              .mockResolvedValue([
                { orderedQty: new Prisma.Decimal("100"), fulfilledQty: new Prisma.Decimal("100") },
              ]),
          },
          customerOrder: { update: vi.fn().mockResolvedValue({}) },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new SalesService(prismaOk, inventory, outbox);
    // Attempt to pass spoofed lower client unitRate -> server overrides with locked 790.00
    await svc.createAndPostDispatch("org-1", "op-1", {
      orderId: "ord-1",
      customerId: "cust-1",
      dispatchDate: "2026-12-16",
      vehicleNumber: "KA01TR100",
      measurementMethod: "CUBIC_FEET",
      items: [
        {
          orderItemId: "oi-1",
          warehouseId: "wh-fg",
          materialId: "mat-20",
          unitCode: "CFT",
          loadedQty: "40",
          dispatchedQty: "40",
          unitRate: "500",
        },
      ],
    });

    expect(dispatchCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: {
            create: [
              expect.objectContaining({
                approvedRate: new Prisma.Decimal("790.00"),
                lineAmount: new Prisma.Decimal("31600.00"),
              }),
            ],
          },
        }),
      })
    );
    expect(postMovementInTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        movementType: "OUT",
        quantityDelta: "-40",
        referenceType: "SALES_DISPATCH",
      })
    );

    // Reject over-dispatch (> remaining 40)
    await expect(
      svc.createAndPostDispatch("org-1", "op-1", {
        orderId: "ord-1",
        customerId: "cust-1",
        dispatchDate: "2026-12-16",
        vehicleNumber: "KA01TR100",
        measurementMethod: "CUBIC_FEET",
        items: [
          {
            orderItemId: "oi-1",
            warehouseId: "wh-fg",
            materialId: "mat-20",
            unitCode: "CFT",
            loadedQty: "45",
            dispatchedQty: "45",
          },
        ],
      })
    ).rejects.toThrow(ConflictException);
  });

  it("generateInvoiceFromDispatches bills multiple dispatches sequentially with ZERO duplicate stock deduction and prevents double invoicing", async () => {
    const postMovementInTx = vi.fn();
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-inv"),
      publishAfterCommit: vi.fn().mockResolvedValue(undefined),
    } as unknown as OutboxService;

    const invoiceCreate = vi.fn().mockResolvedValue({
      id: "inv-1",
      invoiceNumber: "AKX-26-00010",
      totalAmount: new Prisma.Decimal("27300.00"),
    });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi
            .fn()
            .mockResolvedValueOnce([
              { id: "d-1", customer_id: "cust-1", status: "DISPATCHED", invoiced_flag: false },
              { id: "d-2", customer_id: "cust-1", status: "DISPATCHED", invoiced_flag: false },
            ])
            .mockResolvedValueOnce([
              { id: "seq-1", prefix: "AKX-26-", padding: 5, next_number: 10 },
            ]),
          taxConfig: {
            findFirst: vi.fn().mockResolvedValue({
              id: "tax-5",
              ratePercent: new Prisma.Decimal("5.00"),
            }),
          },
          invoiceSequenceConfig: { update: vi.fn().mockResolvedValue({}) },
          salesDispatch: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "d-1",
                dispatchNumber: "DSP-1",
                crusherPlantId: "pl-1",
                vehicleNumber: "KA01-1",
                destination: "Site A",
                transportCharges: new Prisma.Decimal("1000"),
                royaltyCharges: new Prisma.Decimal("0"),
                customer: {
                  id: "cust-1",
                  businessName: "Metro Infra",
                  billingAddress: "BLR",
                  gstin: "29ABC",
                  paymentTermsDays: 30,
                },
                items: [
                  {
                    id: "di-1",
                    materialId: "mat-20",
                    dispatchedQty: new Prisma.Decimal("15"),
                    unitCode: "MT",
                    approvedRate: new Prisma.Decimal("800"),
                    lineAmount: new Prisma.Decimal("12000"),
                    discountAmount: new Prisma.Decimal("0"),
                    material: { name: "20mm", hsnCode: "2517" },
                  },
                ],
              },
              {
                id: "d-2",
                dispatchNumber: "DSP-2",
                crusherPlantId: "pl-1",
                vehicleNumber: "KA01-2",
                destination: "Site A",
                transportCharges: new Prisma.Decimal("1000"),
                royaltyCharges: new Prisma.Decimal("0"),
                customer: {
                  id: "cust-1",
                  businessName: "Metro Infra",
                  billingAddress: "BLR",
                  gstin: "29ABC",
                  paymentTermsDays: 30,
                },
                items: [
                  {
                    id: "di-2",
                    materialId: "mat-20",
                    dispatchedQty: new Prisma.Decimal("15"),
                    unitCode: "MT",
                    approvedRate: new Prisma.Decimal("800"),
                    lineAmount: new Prisma.Decimal("12000"),
                    discountAmount: new Prisma.Decimal("0"),
                    material: { name: "20mm", hsnCode: "2517" },
                  },
                ],
              },
            ]),
            updateMany: vi.fn().mockResolvedValue({}),
          },
          salesDispatchItem: { updateMany: vi.fn().mockResolvedValue({}) },
          invoice: { findFirst: vi.fn(), create: invoiceCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new SalesService(prisma, inventory, outbox);
    const inv = await svc.generateInvoiceFromDispatches("org-1", "bill-1", {
      dispatchIds: ["d-1", "d-2"],
      taxConfigId: "tax-5",
    });

    expect(inv.invoiceNumber).toBe("AKX-26-00010");
    // CRITICAL: Invoicing must NEVER call InventoryService.postMovementInTx
    expect(postMovementInTx).not.toHaveBeenCalled();

    // Prevent duplicate invoicing
    const prismaDup = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([
            { id: "d-1", customer_id: "cust-1", status: "INVOICED", invoiced_flag: true },
          ]),
        })
      ),
    } as never;
    const svcDup = new SalesService(prismaDup, inventory, outbox);
    await expect(
      svcDup.generateInvoiceFromDispatches("org-1", "bill-1", {
        dispatchIds: ["d-1"],
        taxConfigId: "tax-5",
      })
    ).rejects.toThrow(ConflictException);
  });

  it("cancelInvoice blocks cancelling partially paid invoices and createSalesReturn restocks goods", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv-ret", balanceAfter: "55", outboxIds: ["ev-ret"] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn(),
      publishAfterCommit: vi.fn().mockResolvedValue(undefined),
    } as unknown as OutboxService;

    const prismaPaid = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          invoice: {
            findFirst: vi.fn().mockResolvedValue({
              id: "inv-1",
              status: "PARTIAL",
              paidAmount: new Prisma.Decimal("5000.00"),
              dispatchAllocations: [],
            }),
          },
        })
      ),
    } as never;

    const svcPaid = new SalesService(prismaPaid, inventory, outbox);
    await expect(
      svcPaid.cancelInvoice("org-1", "mgr-1", "inv-1", "Mistake")
    ).rejects.toThrow(ConflictException);

    const prismaRet = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          salesReturn: { create: vi.fn().mockResolvedValue({ id: "sr-1", returnNumber: "SRN-1" }) },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svcRet = new SalesService(prismaRet, inventory, outbox);
    await svcRet.createSalesReturn("org-1", "op-1", {
      customerId: "cust-1",
      warehouseId: "wh-fg",
      materialId: "mat-20",
      unitCode: "MT",
      returnedQty: "5",
      unitRate: "800",
      reason: "Rejected oversize material returned by site",
    });

    expect(postMovementInTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        movementType: "IN",
        quantityDelta: "5",
        referenceType: "SALES_RETURN",
      })
    );
  });

  it("createAndPostDispatch auto-creates a new customer from customerName, uses explicit slip amount, and auto-issues invoice", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv-1", balanceAfter: "150", outboxIds: ["ev-mv"] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-inv"),
      publishAfterCommit: vi.fn().mockResolvedValue(undefined),
    } as unknown as OutboxService;

    const partyCreate = vi.fn().mockResolvedValue({
      id: "cust-new",
      code: "CUST-12345-99",
      name: "Bittu Builders",
      businessName: "Bittu Builders",
      billingAddress: null,
      gstin: null,
      paymentTermsDays: 0,
    });
    const invoiceCreate = vi.fn().mockResolvedValue({
      id: "inv-new",
      invoiceNumber: "AKX-26-00010",
    });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: {
            findFirst: vi.fn().mockResolvedValue(null),
            create: partyCreate,
          },
          material: {
            findMany: vi.fn().mockResolvedValue([
              { id: "mat-10", name: "10mm", defaultSellingRate: new Prisma.Decimal("50") },
            ]),
          },
          salesDispatch: {
            findFirst: vi.fn(),
            count: vi.fn().mockResolvedValue(2),
            create: vi.fn().mockResolvedValue({
              id: "dsp-new",
              dispatchNumber: "DSP-1",
              challanNumber: "DC-1",
              serialNo: "303",
              crusherPlantId: null,
              destination: null,
              vehicleNumber: "AR01A1234",
              transportCharges: new Prisma.Decimal("0"),
              royaltyCharges: new Prisma.Decimal("0"),
              status: "DISPATCHED",
              invoicedFlag: false,
              customer: { name: "Bittu Builders", code: "CUST-12345-99" },
              items: [
                {
                  id: "di-1",
                  materialId: "mat-10",
                  dispatchedQty: new Prisma.Decimal("200"),
                  unitCode: "CFT",
                  approvedRate: new Prisma.Decimal("45.00"),
                  lineAmount: new Prisma.Decimal("9000.00"),
                  discountAmount: new Prisma.Decimal("0.00"),
                  taxPercent: new Prisma.Decimal("0"),
                  taxAmount: new Prisma.Decimal("0.00"),
                  totalLineAmount: new Prisma.Decimal("9000.00"),
                  material: { code: "10MM", name: "10mm" },
                },
              ],
            }),
            update: vi.fn().mockResolvedValue({}),
          },
          salesDispatchItem: { updateMany: vi.fn().mockResolvedValue({}) },
          taxConfig: {
            findFirst: vi.fn().mockResolvedValue({ id: "tax-0", ratePercent: new Prisma.Decimal("0") }),
          },
          $queryRaw: vi.fn().mockResolvedValue([
            { id: "seq-1", prefix: "AKX-26-", padding: 5, next_number: 10 },
          ]),
          invoiceSequenceConfig: { update: vi.fn().mockResolvedValue({}) },
          invoice: { create: invoiceCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new SalesService(prisma, inventory, outbox);
    const result = await svc.createAndPostDispatch("org-1", "op-1", {
      customerName: "Bittu Builders",
      dispatchDate: "2026-12-17",
      vehicleNumber: "AR01A1234",
      measurementMethod: "CUBIC_FEET",
      autoCreateInvoice: true,
      items: [
        {
          warehouseId: "wh-fg",
          materialId: "mat-10",
          unitCode: "CFT",
          loadedQty: "200",
          dispatchedQty: "200",
          lineAmount: "9000",
        },
      ],
    });

    expect(partyCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "Bittu Builders", isCustomer: true }),
      })
    );
    expect(invoiceCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: "cust-new",
          invoiceNumber: "AKX-26-00010",
          totalAmount: new Prisma.Decimal("9000.00"),
        }),
      })
    );
    expect(result.status).toBe("INVOICED");
  });

  it("createAndPostDispatch auto-records full or partial payment into customerPayment and invoice allocation", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv-1", balanceAfter: "150", outboxIds: ["ev-mv"] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-pay"),
      publishAfterCommit: vi.fn().mockResolvedValue(undefined),
    } as unknown as OutboxService;

    const invoiceCreate = vi.fn().mockResolvedValue({
      id: "inv-part",
      invoiceNumber: "AKX-26-00011",
    });
    const customerPaymentCreate = vi.fn().mockResolvedValue({
      id: "pay-part",
      paymentNumber: "RCP-1",
    });

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: {
            findFirst: vi.fn().mockResolvedValue({
              id: "cust-1",
              name: "Cash Buyer",
              businessName: "Cash Buyer",
              billingAddress: null,
              gstin: null,
              paymentTermsDays: 0,
            }),
          },
          material: {
            findMany: vi.fn().mockResolvedValue([
              { id: "mat-10", name: "10mm", defaultSellingRate: new Prisma.Decimal("50") },
            ]),
          },
          salesDispatch: {
            findFirst: vi.fn(),
            count: vi.fn().mockResolvedValue(5),
            create: vi.fn().mockResolvedValue({
              id: "dsp-pay",
              dispatchNumber: "DSP-1",
              challanNumber: "DC-1",
              serialNo: "306",
              crusherPlantId: null,
              destination: null,
              vehicleNumber: "AR01A9999",
              transportCharges: new Prisma.Decimal("0"),
              royaltyCharges: new Prisma.Decimal("0"),
              status: "DISPATCHED",
              invoicedFlag: false,
              customer: { name: "Cash Buyer", code: "CUST-1" },
              items: [
                {
                  id: "di-1",
                  materialId: "mat-10",
                  dispatchedQty: new Prisma.Decimal("100"),
                  unitCode: "CFT",
                  approvedRate: new Prisma.Decimal("100.00"),
                  lineAmount: new Prisma.Decimal("10000.00"),
                  discountAmount: new Prisma.Decimal("0.00"),
                  taxPercent: new Prisma.Decimal("0"),
                  taxAmount: new Prisma.Decimal("0.00"),
                  totalLineAmount: new Prisma.Decimal("10000.00"),
                  material: { code: "10MM", name: "10mm" },
                },
              ],
            }),
            update: vi.fn().mockResolvedValue({}),
          },
          salesDispatchItem: { updateMany: vi.fn().mockResolvedValue({}) },
          taxConfig: {
            findFirst: vi.fn().mockResolvedValue({ id: "tax-0", ratePercent: new Prisma.Decimal("0") }),
          },
          $queryRaw: vi.fn().mockResolvedValue([
            { id: "seq-1", prefix: "AKX-26-", padding: 5, next_number: 11 },
          ]),
          invoiceSequenceConfig: { update: vi.fn().mockResolvedValue({}) },
          invoice: { create: invoiceCreate },
          customerPayment: { create: customerPaymentCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new SalesService(prisma, inventory, outbox);
    const result = (await svc.createAndPostDispatch("org-1", "op-1", {
      customerId: "cust-1",
      dispatchDate: "2026-12-18",
      vehicleNumber: "AR01A9999",
      measurementMethod: "CUBIC_FEET",
      dispatchOperatorName: "Ramesh Issuer",
      autoCreateInvoice: true,
      paymentType: "PARTIAL",
      paymentMethod: "CASH",
      paidAmount: "4000",
      items: [
        {
          warehouseId: "wh-fg",
          materialId: "mat-10",
          unitCode: "CFT",
          loadedQty: "100",
          dispatchedQty: "100",
          lineAmount: "10000",
        },
      ],
    })) as { paymentSummary?: { amountReceived: string; balanceRemaining: string; paymentMethod: string } };

    expect(invoiceCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "PARTIAL",
          paidAmount: new Prisma.Decimal("4000.00"),
          totalAmount: new Prisma.Decimal("10000.00"),
        }),
      })
    );
    expect(customerPaymentCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: "cust-1",
          amountReceived: new Prisma.Decimal("4000.00"),
          paymentMethod: "CASH",
          receivingEmployee: "Ramesh Issuer",
        }),
      })
    );
    expect(result.paymentSummary).toEqual(
      expect.objectContaining({
        paymentMethod: "CASH",
        amountReceived: "4000.00",
        balanceRemaining: "6000.00",
      })
    );
  });

  it("sendDispatchWhatsappReminder computes overall customer balance and prepares wa.me reminder when Cloud API is unset", async () => {
    delete process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_CLOUD_ACCESS_TOKEN;
    delete process.env.WHATSAPP_WEBHOOK_URL;

    const partyUpdate = vi.fn().mockResolvedValue({ id: "cust-1", phone: "9876543210" });
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          salesDispatch: {
            findFirst: vi.fn().mockResolvedValue({
              id: "dsp-1",
              serialNo: "320",
              dispatchNumber: "DSP-320",
              dispatchDate: new Date("2026-12-25"),
              dispatchTime: "10:15",
              vehicleNumber: "AR01A1234",
              transportCharges: new Prisma.Decimal("0"),
              royaltyCharges: new Prisma.Decimal("0"),
              customer: { id: "cust-1", name: "Robin", phone: null, code: "CUST-1" },
              crusherPlant: { name: "JB Stone Crusher", address: "Dipa" },
              items: [
                {
                  dispatchedQty: new Prisma.Decimal("20"),
                  unitCode: "MT",
                  approvedRate: new Prisma.Decimal("800"),
                  totalLineAmount: new Prisma.Decimal("16000"),
                  material: { name: "20mm Aggregate", code: "MAT-20" },
                },
              ],
            }),
          },
          businessParty: {
            update: partyUpdate,
            findFirst: vi.fn().mockResolvedValue({ openingBalance: new Prisma.Decimal("10000") }),
          },
          invoice: {
            findMany: vi.fn().mockResolvedValue([{ totalAmount: new Prisma.Decimal("16000") }]),
          },
          customerPayment: {
            findMany: vi.fn().mockResolvedValue([{ amountReceived: new Prisma.Decimal("5000") }]),
          },
          salesReturn: { findMany: vi.fn().mockResolvedValue([]) },
          invoiceDispatchAllocation: {
            findMany: vi.fn().mockResolvedValue([
              {
                invoice: {
                  totalAmount: new Prisma.Decimal("16000"),
                  paidAmount: new Prisma.Decimal("5000"),
                },
              },
            ]),
          },
        })
      ),
    } as never;

    const svc = new SalesService(prisma, { postMovementInTx: vi.fn() } as never, {} as never);
    const res = await svc.sendDispatchWhatsappReminder("org-1", "u-1", "dsp-1", {
      phone: "9876543210",
    });

    expect(partyUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "cust-1" }, data: expect.objectContaining({ phone: "9876543210" }) })
    );
    expect(res.mode).toBe("WA_ME_FALLBACK");
    expect(res.waDigits).toBe("919876543210");
    expect(res.totalOutstandingRs).toBe("21000.00");
    expect(res.formattedMessage).toContain("TOTAL PENDING BALANCE REMINDER");
    expect(res.formattedMessage).toContain("21,000.00");
    expect(res.waMeUrl).toContain("https://wa.me/919876543210?text=");
  });

  it("createAndPostDispatch resolves stock stored in another yard (e.g. RAW_YARD) and splits multi-yard balances when FINISHED_YARD is short", async () => {
    const postMovementInTx = vi
      .fn()
      .mockResolvedValue({ movementId: "mv-1", balanceAfter: "20", outboxIds: [] });
    const inventory = { postMovementInTx } as unknown as InventoryService;
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-dsp"),
      publishAfterCommit: vi.fn().mockResolvedValue(undefined),
    } as unknown as OutboxService;

    const dispatchCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: "dsp-yard",
      dispatchNumber: data.dispatchNumber,
      challanNumber: data.challanNumber,
      serialNo: data.serialNo,
      supplyChallanNo: data.supplyChallanNo,
      dispatchDate: data.dispatchDate,
      vehicleNumber: data.vehicleNumber,
      customer: { id: "cust-1", name: "Test Buyer", code: "C-1", phone: null },
      items: data.items.create.map((it: Record<string, unknown>) => ({
        ...it,
        material: { code: "MAT-1", name: "20mm Aggregate" },
      })),
    }));

    const prismaMultiYard = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: { findFirst: vi.fn().mockResolvedValue({ id: "cust-1", name: "Test Buyer" }) },
          material: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "mat-20",
                name: "20mm Aggregate",
                defaultSellingRate: new Prisma.Decimal("1000"),
                tripSellingRate: new Prisma.Decimal("0"),
              },
            ]),
          },
          inventoryBalance: {
            findMany: vi.fn().mockResolvedValue([
              {
                warehouseId: "wh-fg",
                materialId: "mat-20",
                quantityOnHand: new Prisma.Decimal("4"),
                warehouse: { warehouseType: "FINISHED_YARD" },
              },
              {
                warehouseId: "wh-raw",
                materialId: "mat-20",
                quantityOnHand: new Prisma.Decimal("10"),
                warehouse: { warehouseType: "RAW_YARD" },
              },
            ]),
          },
          salesDispatch: {
            findFirst: vi.fn(),
            count: vi.fn().mockResolvedValue(0),
            create: dispatchCreate,
          },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new SalesService(prismaMultiYard, inventory, outbox);
    await svc.createAndPostDispatch("org-1", "op-1", {
      customerId: "cust-1",
      dispatchDate: "2026-12-31",
      vehicleNumber: "AR01AB1234",
      measurementMethod: "CUBIC_FEET",
      items: [
        {
          warehouseId: "wh-fg",
          materialId: "mat-20",
          unitCode: "CM",
          loadedQty: "10",
          dispatchedQty: "10",
          lineAmount: "10000",
        },
      ],
    });

    expect(postMovementInTx).toHaveBeenCalledTimes(2);
    expect(postMovementInTx).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        warehouseId: "wh-fg",
        materialId: "mat-20",
        quantityDelta: "-4",
      })
    );
    expect(postMovementInTx).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({
        warehouseId: "wh-raw",
        materialId: "mat-20",
        quantityDelta: "-6",
      })
    );
  });
});
