import { BadRequestException, ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { OutboxService } from "../outbox/outbox.service";
import { parseUploadedBinaryFile } from "../documents/documents.service";
import { CrusherFinanceService } from "./crusher-finance.service";
import {
  parseMoney,
  parsePastDate,
  validateAndNormalizePastImport,
} from "./past-records-import.helper";

describe("Crusher Phase 6: Customer Payments, Ageing Ledger, Overheads & Costing", () => {
  it("collectCustomerPayment splits payment across multiple invoices, tracks unallocated advance, and blocks over-allocation", async () => {
    const invUpdate = vi.fn().mockResolvedValue({});
    const payCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: "cpay-1",
      ...data,
    }));
    const outbox = {
      enqueueInTx: vi.fn().mockResolvedValue("ev-cpay"),
      publishAfterCommit: vi.fn().mockResolvedValue(undefined),
    } as unknown as OutboxService;

    const prismaOk = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: {
            findFirst: vi.fn().mockResolvedValue({ id: "cust-1", name: "Metro" }),
          },
          $queryRaw: vi.fn().mockResolvedValue([
            {
              id: "inv-1",
              invoice_number: "AKX-1",
              customer_id: "cust-1",
              status: "ISSUED",
              total_amount: new Prisma.Decimal("10000"),
              paid_amount: new Prisma.Decimal("0"),
            },
            {
              id: "inv-2",
              invoice_number: "AKX-2",
              customer_id: "cust-1",
              status: "ISSUED",
              total_amount: new Prisma.Decimal("15000"),
              paid_amount: new Prisma.Decimal("5000"),
            },
          ]),
          invoice: { update: invUpdate },
          customerPayment: { findFirst: vi.fn(), create: payCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new CrusherFinanceService(prismaOk, outbox);
    await svc.collectCustomerPayment("org-1", "acc-1", {
      customerId: "cust-1",
      paymentDate: "2026-12-16",
      amountReceived: "20000",
      paymentMethod: "UPI",
      allocations: [
        { invoiceId: "inv-1", amount: "10000" },
        { invoiceId: "inv-2", amount: "6000" },
      ],
    });

    expect(invUpdate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          paidAmount: new Prisma.Decimal("10000.00"),
          status: "PAID",
        }),
      })
    );
    expect(invUpdate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          paidAmount: new Prisma.Decimal("11000.00"),
          status: "PARTIAL",
        }),
      })
    );
    expect(payCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          unallocatedAdvance: new Prisma.Decimal("4000.00"),
        }),
      })
    );

    // Reject allocating more than invoice remaining balance
    await expect(
      svc.collectCustomerPayment("org-1", "acc-1", {
        customerId: "cust-1",
        paymentDate: "2026-12-16",
        amountReceived: "25000",
        paymentMethod: "CASH",
        allocations: [{ invoiceId: "inv-2", amount: "12000" }],
      })
    ).rejects.toThrow(ConflictException);
  });

  it("reverseCustomerPayment restores invoice paid amounts and blocks double reversal", async () => {
    const invUpdate = vi.fn().mockResolvedValue({});
    const payUpdate = vi.fn().mockResolvedValue({ id: "cpay-1", status: "REVERSED" });
    const outbox = { enqueueInTx: vi.fn(), publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi
            .fn()
            .mockResolvedValueOnce([{ id: "cpay-1", status: "POSTED" }])
            .mockResolvedValueOnce([
              {
                id: "inv-1",
                total_amount: new Prisma.Decimal("10000"),
                paid_amount: new Prisma.Decimal("10000"),
              },
            ]),
          customerPaymentAllocation: {
            findMany: vi.fn().mockResolvedValue([
              { invoiceId: "inv-1", allocatedAmount: new Prisma.Decimal("10000") },
            ]),
          },
          invoice: { update: invUpdate },
          customerPayment: { update: payUpdate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new CrusherFinanceService(prisma, outbox);
    await svc.reverseCustomerPayment("org-1", "mgr-1", "cpay-1", "Cheque dishonoured");

    expect(invUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paidAmount: new Prisma.Decimal("0"),
          status: "ISSUED",
        }),
      })
    );

    const prismaAlreadyRev = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          $queryRaw: vi.fn().mockResolvedValue([{ id: "cpay-1", status: "REVERSED" }]),
        })
      ),
    } as never;
    const svcDup = new CrusherFinanceService(prismaAlreadyRev, outbox);
    await expect(
      svcDup.reverseCustomerPayment("org-1", "mgr-1", "cpay-1", "Retry")
    ).rejects.toThrow(ConflictException);
  });

  it("getCustomerLedgerAndAgeing calculates accurate balances and ageing buckets", async () => {
    const outbox = { enqueueInTx: vi.fn(), publishAfterCommit: vi.fn() } as unknown as OutboxService;
    const dayMs = 86_400_000;
    const now = Date.now();

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "c-1",
                code: "CUST-1",
                name: "Metro",
                creditLimit: new Prisma.Decimal("500000"),
                paymentTermsDays: 15,
                openingBalance: new Prisma.Decimal("10000"),
              },
            ]),
          },
          invoice: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "i-1",
                customerId: "c-1",
                totalAmount: new Prisma.Decimal("20000"),
                paidAmount: new Prisma.Decimal("5000"),
                createdAt: new Date(now - 35 * dayMs), // 20 days overdue (1-30d)
              },
              {
                id: "i-2",
                customerId: "c-1",
                totalAmount: new Prisma.Decimal("30000"),
                paidAmount: new Prisma.Decimal("0"),
                createdAt: new Date(now - 5 * dayMs), // current
              },
            ]),
          },
          customerPayment: {
            findMany: vi.fn().mockResolvedValue([
              {
                customerId: "c-1",
                amountReceived: new Prisma.Decimal("15000"),
                unallocatedAdvance: new Prisma.Decimal("10000"),
              },
            ]),
          },
          salesReturn: {
            findMany: vi.fn().mockResolvedValue([
              { customerId: "c-1", totalCreditAmount: new Prisma.Decimal("2000") },
            ]),
          },
        })
      ),
    } as never;

    const svc = new CrusherFinanceService(prisma, outbox);
    const ledger = await svc.getCustomerLedgerAndAgeing("org-1");

    // Outstanding = 10000 (open) + 50000 (invoiced) - 15000 (payments) - 2000 (credits) = 43000
    expect(ledger.ledgers[0].outstandingBalance).toBe("43000.00");
    expect(ledger.ledgers[0].ageing.current).toBe("30000.00");
    expect(ledger.ledgers[0].ageing.days1To30).toBe("15000.00");
  });

  it("recordCrusherExpense prevents standalone FUEL_CHARGES double-counting and computes electricity meter units", async () => {
    const expCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: "exp-1",
      ...data,
    }));
    const outbox = { enqueueInTx: vi.fn(), publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          expense: { findUnique: vi.fn(), create: expCreate },
          auditLog: { create: vi.fn().mockResolvedValue({}) },
        })
      ),
    } as never;

    const svc = new CrusherFinanceService(prisma, outbox);

    await expect(
      svc.recordCrusherExpense("org-1", "acc-1", {
        categoryCode: "FUEL_CHARGES",
        description: "Duplicate diesel bill",
        amount: "5000",
        expenseDate: "2026-12-16",
      })
    ).rejects.toThrow(BadRequestException);

    await svc.recordCrusherExpense("org-1", "acc-1", {
      categoryCode: "ELECTRICITY_BILL",
      description: "Feeder bill",
      amount: "42000",
      expenseDate: "2026-12-16",
      metadata: {
        meterNumber: "HT-01",
        previousReading: 1000,
        currentReading: 1650,
      },
    });

    expect(expCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          costBucket: "DIRECT_PRODUCTION",
          metadata: expect.objectContaining({ unitsConsumed: 650 }),
        }),
      })
    );
  });

  it("getCostAnalysisAndProfitability avoids fuel double-counting and tracks closing stock offset", async () => {
    const outbox = { enqueueInTx: vi.fn(), publishAfterCommit: vi.fn() } as unknown as OutboxService;

    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          sourcingRecord: {
            findMany: vi.fn().mockResolvedValue([
              { totalAcquisitionCost: new Prisma.Decimal("50000") },
            ]),
          },
          crusherProductionBatch: {
            findMany: vi.fn().mockResolvedValue([
              {
                rawMaterialCost: new Prisma.Decimal("30000"),
                labourCost: new Prisma.Decimal("5000"),
                utilityFuelCost: new Prisma.Decimal("4000"),
                machineryMaintCost: new Prisma.Decimal("1000"),
                outputs: [
                  {
                    material: { code: "AGG-20MM", name: "20mm" },
                    allocatedTotalCost: new Prisma.Decimal("40000"),
                    quantityProduced: new Prisma.Decimal("80"),
                  },
                ],
              },
            ]),
          },
          vehicleTrip: {
            findMany: vi.fn().mockResolvedValue([
              {
                loadingCharges: new Prisma.Decimal("500"),
                unloadingCharges: new Prisma.Decimal("0"),
                tollCharges: new Prisma.Decimal("200"),
                driverExpenses: new Prisma.Decimal("300"),
                vehicleRentalCost: new Prisma.Decimal("0"),
                otherExpenses: new Prisma.Decimal("0"),
              },
            ]),
          },
          fuelPurchase: {
            findMany: vi.fn().mockResolvedValue([
              { totalCost: new Prisma.Decimal("18000") },
            ]),
          },
          fuelIssue: {
            findMany: vi.fn().mockResolvedValue([
              { estimatedCost: new Prisma.Decimal("3000") },
            ]),
          },
          expense: {
            findMany: vi.fn().mockResolvedValue([
              {
                categoryCode: "LAND_LEASE",
                costBucket: "OVERHEAD",
                amount: new Prisma.Decimal("10000"),
              },
              {
                categoryCode: "FUEL_CHARGES",
                costBucket: "OVERHEAD",
                amount: new Prisma.Decimal("99999"), // must NOT be counted
              },
            ]),
          },
          salesDispatch: {
            findMany: vi.fn().mockResolvedValue([
              {
                invoicedFlag: true,
                transportCharges: new Prisma.Decimal("0"),
                customer: { code: "CUST-1", name: "Metro" },
                items: [
                  {
                    dispatchedQty: new Prisma.Decimal("60"),
                    lineAmount: new Prisma.Decimal("60000"),
                    material: { code: "AGG-20MM", name: "20mm" },
                  },
                ],
              },
            ]),
          },
          invoice: {
            findMany: vi.fn().mockResolvedValue([
              {
                subtotal: new Prisma.Decimal("60000"),
                transportCharges: new Prisma.Decimal("0"),
                royaltyCharges: new Prisma.Decimal("0"),
              },
            ]),
          },
          salesReturn: { findMany: vi.fn().mockResolvedValue([]) },
          inventoryBalance: {
            findMany: vi.fn().mockResolvedValue([
              {
                quantityOnHand: new Prisma.Decimal("20"),
                material: {
                  classification: "FINISHED_GOOD",
                  defaultPurchaseRate: new Prisma.Decimal("0"),
                  defaultSellingRate: new Prisma.Decimal("800"),
                },
              },
            ]),
          },
        })
      ),
    } as never;

    const svc = new CrusherFinanceService(prisma, outbox);
    const prof = await svc.getCostAnalysisAndProfitability("org-1");

    // Operating cost = 30000(raw) + 10000(conv) + 1000(trip) + 3000(fuel) + 10000(overhead) = 54000
    // (Notice 99999 FUEL_CHARGES is ignored and unsold 20 MT * 800 = 16000 is tracked separately!)
    expect(prof.summary.generalOverheadsRs).toBe("10000.00");
    expect(prof.summary.estimatedOperatingCostRs).toBe("54000.00");
    expect(prof.summary.estimatedOperatingMarginRs).toBe("6000.00");
    expect(prof.summary.closingInventoryValuationRs).toBe("16000.00");
  });

  it("sendCustomerBalanceReminder calculates exact balance, saves phone, and formats 1-click WhatsApp link", async () => {
    delete process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_CLOUD_ACCESS_TOKEN;
    delete process.env.WHATSAPP_WEBHOOK_URL;

    const partyUpdate = vi.fn().mockResolvedValue({ id: "c-1", phone: "9876543210" });
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          businessParty: {
            findFirst: vi.fn().mockResolvedValue({
              id: "c-1",
              code: "CUST-1",
              name: "Robin",
              phone: null,
              openingBalance: new Prisma.Decimal("5000"),
            }),
            update: partyUpdate,
          },
          invoice: {
            findMany: vi.fn().mockResolvedValue([{ totalAmount: new Prisma.Decimal("20000") }]),
          },
          customerPayment: {
            findMany: vi.fn().mockResolvedValue([{ amountReceived: new Prisma.Decimal("8000") }]),
          },
          salesReturn: { findMany: vi.fn().mockResolvedValue([]) },
        })
      ),
    } as never;

    const svc = new CrusherFinanceService(prisma, {} as never);
    const res = await svc.sendCustomerBalanceReminder("org-1", "u-1", "c-1", {
      phone: "9876543210",
    });

    expect(partyUpdate).toHaveBeenCalled();
    expect(res.totalOutstandingRs).toBe("17000.00");
    expect(res.waDigits).toBe("919876543210");
    expect(res.formattedMessage).toContain("PAYMENT BALANCE REMINDER");
    expect(res.formattedMessage).toContain("17,000.00");
    expect(res.waMeUrl).toContain("https://wa.me/919876543210?text=");
  });

  it("validateAndNormalizePastImport parses CSV & Excel TSV paste for customer balances, receipts, and past sales", () => {
    const custCsv = [
      "Customer Name,Phone,GSTIN,Default GST %,Opening Balance (Rs),Address",
      '"Raja Builders, Inc",9876543210,18AABCR1234F1Z5,5,"Rs. 12,500.50",Dipa',
      "Bad GST Party,9876500000,,40,500,Local",
    ].join("\n");

    const custRes = validateAndNormalizePastImport("CUSTOMER_BALANCES", custCsv);
    expect(custRes.rows).toHaveLength(2);
    expect(custRes.rows[0].ok).toBe(true);
    if (custRes.rows[0].data?.kind === "CUSTOMER_BALANCES") {
      expect(custRes.rows[0].data.name).toBe("Raja Builders, Inc");
      expect(custRes.rows[0].data.openingBalance.toFixed(2)).toBe("12500.50");
      expect(custRes.rows[0].data.defaultTaxPercent?.toFixed(0)).toBe("5");
    }
    expect(custRes.rows[1].ok).toBe(false);
    expect(custRes.rows[1].error).toContain("between 0 and 28");

    const salesTsv = [
      "Date\tCustomer Name\tMaterial\tQuantity\tUnit\tRate\tGST %\tPaid Amount\tPayment Mode",
      "15/11/2026\tAnil Boro\t20mm Aggregate\t10\tMT\t1000\t5\t4000\tUPI",
      "15/11/2026\tOverpaid\tDust\t1\tMT\t100\t0\t500\tCASH",
    ].join("\n");

    const salesRes = validateAndNormalizePastImport("PAST_SALES", salesTsv);
    expect(salesRes.rows[0].ok).toBe(true);
    if (salesRes.rows[0].data?.kind === "PAST_SALES") {
      expect(salesRes.rows[0].data.dateStr).toBe("2026-11-15");
      expect(salesRes.rows[0].data.subtotal.toFixed(2)).toBe("10000.00");
      expect(salesRes.rows[0].data.taxAmount.toFixed(2)).toBe("500.00");
      expect(salesRes.rows[0].data.totalAmount.toFixed(2)).toBe("10500.00");
      expect(salesRes.rows[0].data.paidAmount.toFixed(2)).toBe("4000.00");
      expect(salesRes.rows[0].data.paymentMethod).toBe("UPI");
    }
    expect(salesRes.rows[1].ok).toBe(false);
    expect(salesRes.rows[1].error).toContain("Paid Amount");

    expect(parsePastDate("23-12-2026").toISOString().slice(0, 10)).toBe("2026-12-23");
    expect(parseMoney("₹1,25,000").toFixed(2)).toBe("125000.00");
  });

  it("parseUploadedBinaryFile validates PDF magic bytes and rejects mismatched extensions or spoofed bytes", () => {
    const validPdfB64 = Buffer.from("%PDF-1.4\n%test\n", "utf8").toString("base64");
    const parsed = parseUploadedBinaryFile({
      fileName: "old_ledger.pdf",
      fileMimeType: "application/pdf",
      fileDataBase64: validPdfB64,
    });
    expect(parsed.fileName).toBe("old_ledger.pdf");
    expect(parsed.fileSizeBytes).toBeGreaterThan(5);

    const fakePdfB64 = Buffer.from("not-really-a-pdf", "utf8").toString("base64");
    expect(() =>
      parseUploadedBinaryFile({
        fileName: "spoof.pdf",
        fileMimeType: "application/pdf",
        fileDataBase64: fakePdfB64,
      })
    ).toThrow(BadRequestException);
  });

  it("listExpensesOverview computes employee out-of-pocket receivables and advance balances vs Owner", async () => {
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          crusherExpenseCategory: { findMany: vi.fn().mockResolvedValue([]) },
          expense: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "exp-1",
                approvalStatus: "APPROVED",
                costBucket: "OVERHEAD",
                amount: new Prisma.Decimal("5500"),
                paymentMethod: "ACCOUNT_PAY",
                expenseDate: new Date("2026-12-01"),
                createdAt: new Date("2026-12-01"),
                crusherPlant: null,
                metadata: {
                  paidByType: "EMPLOYEE",
                  paidByName: "Rohit",
                  paidByEmployeeId: "emp-rohit",
                  payMode: "Account Pay",
                },
              },
              {
                id: "exp-2",
                approvalStatus: "APPROVED",
                costBucket: "OVERHEAD",
                amount: new Prisma.Decimal("2500"),
                paymentMethod: "CASH",
                expenseDate: new Date("2026-12-02"),
                createdAt: new Date("2026-12-02"),
                crusherPlant: null,
                metadata: {
                  paidByType: "EMPLOYEE",
                  paidByName: "Bajarangi",
                  paidByEmployeeId: "emp-baj",
                  payMode: "Cash Pay",
                },
              },
            ]),
          },
          employee: {
            findMany: vi.fn().mockResolvedValue([
              { id: "emp-rohit", employeeCode: "EMP-1", fullName: "Rohit", roleTitle: "Supervisor" },
              { id: "emp-baj", employeeCode: "EMP-2", fullName: "Bajarangi", roleTitle: "Operator" },
            ]),
          },
          configSetting: {
            findMany: vi.fn().mockResolvedValue([
              {
                key: "set-1",
                createdAt: new Date("2026-12-01"),
                value: {
                  personName: "Bajarangi",
                  employeeId: "emp-baj",
                  direction: "GIVEN_BY_OWNER",
                  amount: "10000",
                  settlementDate: "2026-12-01",
                  paymentMethod: "CASH",
                },
              },
            ]),
          },
        })
      ),
    } as never;

    const svc = new CrusherFinanceService(prisma, {} as never);
    const overview = await svc.listExpensesOverview("org-1");

    expect(overview.totalExpenditure).toBe("8000.00");
    expect(overview.totalOwedToEmployees).toBe("5500.00");
    expect(overview.totalOwedByEmployees).toBe("7500.00");

    const rohit = overview.spenderBalances.find((s) => s.personName === "Rohit");
    const bajarangi = overview.spenderBalances.find((s) => s.personName === "Bajarangi");
    expect(rohit?.status).toBe("TO_RECEIVE_FROM_OWNER");
    expect(rohit?.signedNetBalance).toBe("5500.00");
    expect(bajarangi?.status).toBe("OWES_TO_OWNER");
    expect(bajarangi?.signedNetBalance).toBe("-7500.00");
  });
});
