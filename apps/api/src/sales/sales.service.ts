import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";
import { REALTIME_EVENTS } from "../realtime/events";
import {
  deliverWhatsappDocumentOrText,
  formatInrPlain,
  getWhatsappIntegrationStatus,
} from "../common/whatsapp.util";

function dec(value: string | number | Prisma.Decimal | undefined | null): Prisma.Decimal {
  if (value === undefined || value === null || value === "") return new Prisma.Decimal(0);
  return new Prisma.Decimal(value);
}

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService
  ) {}

  private async resolveOrCreateCustomerInTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    customerId?: string,
    customerName?: string,
    customerPhone?: string
  ) {
    const cleanPhone = customerPhone?.trim() || undefined;
    if (customerId?.trim()) {
      const customer = await tx.businessParty.findFirst({
        where: { id: customerId.trim(), organizationId, isCustomer: true },
      });
      if (!customer) throw new NotFoundException("Customer not found");
      if (cleanPhone && cleanPhone !== customer.phone && tx.businessParty.update) {
        return tx.businessParty.update({
          where: { id: customer.id },
          data: { phone: cleanPhone, version: { increment: 1 } },
        });
      }
      return customer;
    }

    const cleanName = customerName?.trim();
    if (!cleanName) {
      throw new BadRequestException("Customer selection or name is required");
    }

    const existing = await tx.businessParty.findFirst({
      where: {
        organizationId,
        name: { equals: cleanName, mode: "insensitive" },
      },
    });
    if (existing) {
      if (
        !existing.isCustomer ||
        !existing.isActive ||
        (cleanPhone && cleanPhone !== existing.phone)
      ) {
        return tx.businessParty.update({
          where: { id: existing.id },
          data: {
            isCustomer: true,
            isActive: true,
            ...(cleanPhone ? { phone: cleanPhone } : {}),
            version: { increment: 1 },
          },
        });
      }
      return existing;
    }

    const custCode = `CUST-${Date.now().toString().slice(-5)}-${Math.floor(10 + Math.random() * 89)}`;
    return tx.businessParty.create({
      data: {
        organizationId,
        code: custCode,
        name: cleanName,
        businessName: cleanName,
        phone: cleanPhone || null,
        partyCategory: "GENERAL",
        isCustomer: true,
        isSupplier: false,
        isActive: true,
      },
    });
  }

  private async computeCustomerOutstandingInTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    customerId: string
  ): Promise<Prisma.Decimal> {
    const [party, invRows, payRows, retRows] = await Promise.all([
      tx.businessParty?.findFirst
        ? tx.businessParty.findFirst({
            where: { id: customerId, organizationId },
            select: { openingBalance: true },
          })
        : null,
      tx.invoice?.findMany
        ? tx.invoice.findMany({
            where: { organizationId, customerId, status: { not: "CANCELLED" } },
            select: { totalAmount: true },
          })
        : [],
      tx.customerPayment?.findMany
        ? tx.customerPayment.findMany({
            where: { organizationId, customerId, status: "POSTED" },
            select: { amountReceived: true },
          })
        : [],
      tx.salesReturn?.findMany
        ? tx.salesReturn.findMany({
            where: { organizationId, customerId },
            select: { totalCreditAmount: true },
          })
        : [],
    ]);

    const opening = new Prisma.Decimal(party?.openingBalance ?? 0);
    const invoiced = invRows.reduce(
      (s, i) => s.plus(i.totalAmount),
      new Prisma.Decimal(0)
    );
    const paid = payRows.reduce(
      (s, p) => s.plus(p.amountReceived),
      new Prisma.Decimal(0)
    );
    const ret = retRows.reduce(
      (s, r) => s.plus(r.totalCreditAmount),
      new Prisma.Decimal(0)
    );
    return Prisma.Decimal.max(
      new Prisma.Decimal(0),
      opening.plus(invoiced).minus(paid).minus(ret)
    ).toDecimalPlaces(2);
  }

  async getPricingOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [priceLists, rules] = await Promise.all([
        tx.priceList.findMany({
          where: { organizationId },
          include: {
            crusherPlant: { select: { code: true, name: true } },
            items: {
              include: {
                material: { select: { id: true, code: true, name: true, unit: { select: { code: true } } } },
              },
            },
          },
          orderBy: [{ isActive: "desc" }, { effectiveDate: "desc" }],
        }),
        tx.rateApprovalRule.findMany({
          where: { organizationId },
          orderBy: { createdAt: "desc" },
        }),
      ]);
      return { priceLists, rules };
    });
  }

  async createPriceList(
    organizationId: string,
    userId: string,
    input: {
      crusherPlantId?: string;
      name: string;
      customerCategory?: string;
      effectiveDate: string;
      expiryDate?: string;
      items: Array<{
        materialId: string;
        unitCode: string;
        standardRate: string;
        minimumRate?: string;
        taxPercent?: string;
      }>;
    }
  ) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException("At least one price list item is required");
    }

    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.priceList.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          name: input.name.trim(),
          customerCategory: input.customerCategory || "ALL",
          effectiveDate: new Date(input.effectiveDate),
          expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
          createdById: userId,
          items: {
            create: input.items.map((i) => ({
              materialId: i.materialId,
              unitCode: i.unitCode.trim().toUpperCase(),
              standardRate: dec(i.standardRate).toDecimalPlaces(2),
              minimumRate: dec(i.minimumRate).toDecimalPlaces(2),
              taxPercent: dec(i.taxPercent),
            })),
          },
        },
        include: { items: true },
      })
    );
  }

  async createRateRule(
    organizationId: string,
    input: {
      crusherPlantId?: string;
      ruleName: string;
      approvalMode: "ALL_RATES" | "BELOW_STANDARD" | "ABOVE_DISCOUNT_PCT" | "AUTO_STANDARD";
      maxAutoDiscountPct?: string;
      approverRoleCode?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      await tx.rateApprovalRule.updateMany({
        where: { organizationId, isActive: true },
        data: { isActive: false },
      });
      return tx.rateApprovalRule.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          ruleName: input.ruleName.trim(),
          approvalMode: input.approvalMode,
          maxAutoDiscountPct: dec(input.maxAutoDiscountPct),
          approverRoleCode: input.approverRoleCode || "CRUSHER_MANAGER",
          isActive: true,
        },
      });
    });
  }

  async listOrdersAndApprovals(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [orders, approvals] = await Promise.all([
        tx.customerOrder.findMany({
          where: { organizationId },
          include: {
            customer: { select: { id: true, code: true, name: true, creditLimit: true } },
            items: {
              include: {
                material: { select: { id: true, code: true, name: true } },
              },
            },
          },
          orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }],
          take: 100,
        }),
        tx.rateApprovalRequest.findMany({
          where: { organizationId },
          include: {
            order: { select: { orderNumber: true, orderDate: true } },
            customer: { select: { code: true, name: true } },
            material: { select: { code: true, name: true } },
            history: { orderBy: { createdAt: "desc" } },
          },
          orderBy: [{ status: "asc" }, { createdAt: "desc" }],
          take: 100,
        }),
      ]);
      return { orders, approvals };
    });
  }

  async createOrder(
    organizationId: string,
    userId: string,
    input: {
      crusherPlantId?: string;
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      orderDate: string;
      expectedDeliveryDate?: string;
      deliveryLocation?: string;
      transportRequired?: boolean;
      paymentTerms?: string;
      salesOperatorName?: string;
      remarks?: string;
      idempotencyKey?: string;
      items: Array<{
        materialId: string;
        unitCode: string;
        orderedQty: string;
        requestedRate: string;
        reason?: string;
      }>;
    }
  ) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException("At least one order item is required");
    }

    const res = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (input.idempotencyKey) {
        const dup = await tx.customerOrder.findFirst({
          where: { organizationId, idempotencyKey: input.idempotencyKey },
          include: { items: true, rateApprovals: true },
        });
        if (dup) return { order: dup, outboxIds: [] as string[], deduplicated: true };
      }

      const customer = await this.resolveOrCreateCustomerInTx(
        tx,
        organizationId,
        input.customerId,
        input.customerName,
        input.customerPhone
      );

      const [activeRule, priceItems, materials, outstandingInvoices] = await Promise.all([
        tx.rateApprovalRule.findFirst({
          where: { organizationId, isActive: true },
          orderBy: { createdAt: "desc" },
        }),
        tx.priceListItem.findMany({
          where: {
            isActive: true,
            priceList: { organizationId, isActive: true },
          },
          orderBy: { priceList: { effectiveDate: "desc" } },
        }),
        tx.material.findMany({
          where: {
            organizationId,
            id: { in: input.items.map((i) => i.materialId) },
          },
          select: { id: true, defaultSellingRate: true, tripSellingRate: true, name: true },
        }),
        tx.invoice.findMany({
          where: {
            organizationId,
            customerId: customer.id,
            status: { in: ["ISSUED", "PARTIAL"] },
          },
          select: { totalAmount: true, paidAmount: true },
        }),
      ]);

      const matMap = new Map(materials.map((m) => [m.id, m]));
      const priceMap = new Map<string, { standardRate: Prisma.Decimal; minimumRate: Prisma.Decimal; taxPercent: Prisma.Decimal }>();
      for (const pi of priceItems) {
        const k = `${pi.materialId}:${pi.unitCode.toUpperCase()}`;
        if (!priceMap.has(k)) {
          priceMap.set(k, {
            standardRate: new Prisma.Decimal(pi.standardRate),
            minimumRate: new Prisma.Decimal(pi.minimumRate),
            taxPercent: new Prisma.Decimal(pi.taxPercent),
          });
        }
      }

      const ruleMode = activeRule?.approvalMode ?? "BELOW_STANDARD";
      const maxAutoDiscount = activeRule
        ? new Prisma.Decimal(activeRule.maxAutoDiscountPct)
        : new Prisma.Decimal(0);

      // Evaluate customer credit limit
      const openReceivable = outstandingInvoices.reduce(
        (s, inv) => s.plus(new Prisma.Decimal(inv.totalAmount).minus(inv.paidAmount)),
        new Prisma.Decimal(0)
      );
      const orderEstValue = input.items.reduce(
        (s, i) => s.plus(dec(i.orderedQty).mul(dec(i.requestedRate))),
        new Prisma.Decimal(0)
      );
      const creditExceeded =
        new Prisma.Decimal(customer.creditLimit).gt(0) &&
        openReceivable.plus(orderEstValue).gt(customer.creditLimit);

      let anyNeedsApproval = false;
      const pendingRequestsToCreate: Array<{
        orderItemIdx: number;
        materialId: string;
        requestedQty: Prisma.Decimal;
        standardRate: Prisma.Decimal;
        requestedRate: Prisma.Decimal;
        discountPercent: Prisma.Decimal;
        reason: string | null;
      }> = [];

      const preparedItems = input.items.map((item, idx) => {
        const qty = dec(item.orderedQty);
        const reqRate = dec(item.requestedRate).toDecimalPlaces(2);
        if (qty.lte(0) || reqRate.lte(0)) {
          throw new BadRequestException("Order quantity and requested rate must be positive");
        }
        const mat = matMap.get(item.materialId);
        if (!mat) throw new NotFoundException(`Material ${item.materialId} not found`);

        const unitCode = item.unitCode.trim().toUpperCase();
        const plEntry = priceMap.get(`${item.materialId}:${unitCode}`);
        const baseUnitSellRate =
          unitCode === "TRIP" || unitCode === "TRIPS"
            ? new Prisma.Decimal(mat.tripSellingRate ?? 0)
            : new Prisma.Decimal(mat.defaultSellingRate ?? 0);
        const stdRate = plEntry
          ? plEntry.standardRate
          : baseUnitSellRate.gt(0)
          ? baseUnitSellRate
          : reqRate;
        const minFloor = plEntry ? plEntry.minimumRate : new Prisma.Decimal(0);
        const taxPct = plEntry ? plEntry.taxPercent : new Prisma.Decimal(0);

        const discountPct = stdRate.gt(0)
          ? stdRate.minus(reqRate).div(stdRate).mul(100).toDecimalPlaces(2)
          : new Prisma.Decimal(0);

        let needsApproval = false;
        if (ruleMode === "ALL_RATES") {
          needsApproval = true;
        } else if (reqRate.lt(minFloor)) {
          needsApproval = true;
        } else if (ruleMode === "BELOW_STANDARD" || ruleMode === "AUTO_STANDARD") {
          needsApproval = reqRate.lt(stdRate);
        } else if (ruleMode === "ABOVE_DISCOUNT_PCT") {
          needsApproval = discountPct.gt(maxAutoDiscount);
        }

        if (needsApproval) {
          anyNeedsApproval = true;
          pendingRequestsToCreate.push({
            orderItemIdx: idx,
            materialId: item.materialId,
            requestedQty: qty,
            standardRate: stdRate,
            requestedRate: reqRate,
            discountPercent: discountPct,
            reason: item.reason?.trim() || null,
          });
        }

        return {
          materialId: item.materialId,
          unitCode,
          orderedQty: qty,
          standardRate: stdRate,
          requestedRate: reqRate,
          approvedRate: needsApproval ? null : reqRate,
          rateLockedAt: needsApproval ? null : new Date(),
          rateStatus: needsApproval ? "PENDING_APPROVAL" : "AUTO_APPROVED",
          taxPercent: taxPct,
          remarks: item.reason?.trim() || null,
        };
      });

      const orderNumber = `ORD-${Date.now().toString().slice(-6)}-${Math.floor(
        10 + Math.random() * 89
      )}`;

      const createdOrder = await tx.customerOrder.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          orderNumber,
          customerId: customer.id,
          orderDate: new Date(input.orderDate),
          expectedDeliveryDate: input.expectedDeliveryDate
            ? new Date(input.expectedDeliveryDate)
            : null,
          deliveryLocation: input.deliveryLocation?.trim() || null,
          transportRequired: input.transportRequired ?? true,
          paymentTerms: input.paymentTerms || "CREDIT",
          creditCheckStatus: creditExceeded ? "EXCEEDS_LIMIT" : "PASSED",
          status: anyNeedsApproval ? "PENDING_RATE_APPROVAL" : "APPROVED",
          salesOperatorName: input.salesOperatorName?.trim() || null,
          remarks: input.remarks?.trim() || null,
          idempotencyKey: input.idempotencyKey || null,
          createdById: userId,
          items: { create: preparedItems },
        },
        include: { items: true },
      });

      const outboxIds: string[] = [];
      for (const reqSpec of pendingRequestsToCreate) {
        const orderItem = createdOrder.items[reqSpec.orderItemIdx];
        const reqRow = await tx.rateApprovalRequest.create({
          data: {
            organizationId,
            orderId: createdOrder.id,
            orderItemId: orderItem.id,
            customerId: customer.id,
            materialId: reqSpec.materialId,
            requestedQty: reqSpec.requestedQty,
            standardRate: reqSpec.standardRate,
            requestedRate: reqSpec.requestedRate,
            discountPercent: reqSpec.discountPercent,
            reason: reqSpec.reason,
            status: "PENDING",
            requestedById: userId,
            history: {
              create: {
                organizationId,
                action: "REQUESTED",
                previousRate: reqSpec.standardRate,
                newRate: reqSpec.requestedRate,
                actorId: userId,
                comment: reqSpec.reason,
              },
            },
          },
        });

        outboxIds.push(
          await this.outbox.enqueueInTx(
            tx,
            organizationId,
            REALTIME_EVENTS.APPROVAL_REQUESTED,
            `org:${organizationId}`,
            {
              type: "RATE_APPROVAL",
              requestId: reqRow.id,
              orderNumber: createdOrder.orderNumber,
              customerName: customer.name,
            }
          )
        );
      }

      return { order: createdOrder, outboxIds, deduplicated: false };
    });

    if (!res.deduplicated && res.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, res.outboxIds);
    }
    return res.order;
  }

  async decideRateApproval(
    organizationId: string,
    userId: string,
    requestId: string,
    input: {
      decision: "APPROVED" | "MODIFIED_APPROVED" | "REJECTED" | "CLARIFICATION_REQUESTED";
      approvedRate?: string;
      comment?: string;
    }
  ) {
    const res = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          status: string;
          order_id: string;
          order_item_id: string;
          requested_rate: Prisma.Decimal;
        }>
      >`
        SELECT id, status, order_id, order_item_id, requested_rate
        FROM rate_approval_requests
        WHERE id = ${requestId}::uuid
          AND organization_id = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw new NotFoundException("Rate approval request not found");
      }
      if (!["PENDING", "CLARIFICATION_REQUESTED"].includes(locked[0].status)) {
        throw new ConflictException(`Rate approval already decided (${locked[0].status})`);
      }

      const finalApprovedRate =
        input.decision === "MODIFIED_APPROVED"
          ? dec(input.approvedRate).toDecimalPlaces(2)
          : new Prisma.Decimal(locked[0].requested_rate);

      if (
        (input.decision === "APPROVED" || input.decision === "MODIFIED_APPROVED") &&
        finalApprovedRate.lte(0)
      ) {
        throw new BadRequestException("Approved rate must be positive");
      }

      const updatedReq = await tx.rateApprovalRequest.update({
        where: { id: requestId },
        data: {
          status: input.decision,
          approvedRate:
            input.decision === "APPROVED" || input.decision === "MODIFIED_APPROVED"
              ? finalApprovedRate
              : null,
          approverId: userId,
          decidedAt: new Date(),
          approverComment: input.comment?.trim() || null,
          version: { increment: 1 },
          history: {
            create: {
              organizationId,
              action: input.decision,
              previousRate: locked[0].requested_rate,
              newRate:
                input.decision === "APPROVED" || input.decision === "MODIFIED_APPROVED"
                  ? finalApprovedRate
                  : locked[0].requested_rate,
              actorId: userId,
              comment: input.comment?.trim() || null,
            },
          },
        },
      });

      if (input.decision === "APPROVED" || input.decision === "MODIFIED_APPROVED") {
        await tx.customerOrderItem.update({
          where: { id: locked[0].order_item_id },
          data: {
            approvedRate: finalApprovedRate,
            rateLockedAt: new Date(),
            rateStatus: "APPROVED",
          },
        });
      } else {
        await tx.customerOrderItem.update({
          where: { id: locked[0].order_item_id },
          data: {
            approvedRate: null,
            rateStatus: input.decision,
          },
        });
      }

      // Check if all items on order now have approved rates
      const orderItems = await tx.customerOrderItem.findMany({
        where: { orderId: locked[0].order_id },
        select: { rateStatus: true },
      });
      const allApproved = orderItems.every((i) =>
        ["AUTO_APPROVED", "APPROVED"].includes(i.rateStatus)
      );
      if (allApproved) {
        await tx.customerOrder.update({
          where: { id: locked[0].order_id },
          data: { status: "APPROVED", version: { increment: 1 } },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.rate_approval.decided",
          resource: "rate_approval_requests",
          resourceId: requestId,
          metadata: {
            decision: input.decision,
            approvedRate: finalApprovedRate.toFixed(2),
          },
        },
      });

      const evId = await this.outbox.enqueueInTx(
        tx,
        organizationId,
        REALTIME_EVENTS.APPROVAL_DECIDED,
        `org:${organizationId}`,
        { requestId, decision: input.decision }
      );

      return { updatedReq, outboxIds: [evId] };
    });

    await this.outbox.publishAfterCommit(organizationId, res.outboxIds);
    return res.updatedReq;
  }

  async createAndPostDispatch(
    organizationId: string,
    userId: string,
    input: {
      crusherPlantId?: string;
      orderId?: string;
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      autoCreateInvoice?: boolean;
      paymentType?: "CREDIT" | "FULL" | "PARTIAL";
      paymentMethod?: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
      paidAmount?: string;
      paymentRef?: string;
      gstPercent?: string;
      dispatchDate: string;
      dispatchTime?: string;
      serialNo?: string;
      supplyChallanNo?: string;
      fromLocation?: string;
      vehicleId?: string;
      vehicleNumber: string;
      vehicleOwnership?: string;
      driverName?: string;
      driverPhone?: string;
      measurementMethod: string;
      grossWeight?: string;
      tareWeight?: string;
      destination?: string;
      transportCharges?: string;
      royaltyCharges?: string;
      transitDocNo?: string;
      dispatchOperatorName?: string;
      remarks?: string;
      idempotencyKey?: string;
      items: Array<{
        orderItemId?: string;
        warehouseId: string;
        materialId: string;
        unitCode: string;
        loadedQty: string;
        dispatchedQty: string;
        unitRate?: string;
        lineAmount?: string;
        discountAmount?: string;
        taxPercent?: string;
      }>;
    }
  ) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException("At least one dispatch material line is required");
    }

    let netWeight: Prisma.Decimal | null = null;
    if (
      ["DIGITAL_WEIGHBRIDGE", "MANUAL_WEIGHT"].includes(input.measurementMethod) &&
      input.grossWeight &&
      input.tareWeight
    ) {
      const gross = dec(input.grossWeight);
      const tare = dec(input.tareWeight);
      netWeight = gross.minus(tare);
      if (netWeight.lte(0)) {
        throw new BadRequestException("Gross weight must exceed tare weight");
      }
    }

    const res = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (input.idempotencyKey) {
        const dup = await tx.salesDispatch.findFirst({
          where: { organizationId, idempotencyKey: input.idempotencyKey },
          include: { items: true },
        });
        if (dup) return { dispatch: dup, outboxIds: [] as string[], deduplicated: true };
      }

      const customer = await this.resolveOrCreateCustomerInTx(
        tx,
        organizationId,
        input.customerId,
        input.customerName,
        input.customerPhone
      );

      let defaultCustomerGstPct = new Prisma.Decimal(0);
      if (tx.configSetting?.findUnique) {
        const custGstCfg = await tx.configSetting.findUnique({
          where: {
            organizationId_category_key: {
              organizationId,
              category: "CUSTOMER_GST",
              key: customer.id,
            },
          },
        });
        const v = custGstCfg?.value as { taxPercent?: string | number } | null;
        if (v?.taxPercent !== undefined) {
          defaultCustomerGstPct = dec(v.taxPercent);
        }
      }
      if (input.gstPercent !== undefined && tx.configSetting?.upsert) {
        defaultCustomerGstPct = dec(input.gstPercent);
        await tx.configSetting.upsert({
          where: {
            organizationId_category_key: {
              organizationId,
              category: "CUSTOMER_GST",
              key: customer.id,
            },
          },
          update: {
            value: { taxPercent: defaultCustomerGstPct.toString() },
            version: { increment: 1 },
          },
          create: {
            organizationId,
            category: "CUSTOMER_GST",
            key: customer.id,
            value: { taxPercent: defaultCustomerGstPct.toString() },
          },
        });
      }

      const materials = await tx.material.findMany({
        where: { organizationId, id: { in: input.items.map((i) => i.materialId) } },
        select: { id: true, defaultSellingRate: true, tripSellingRate: true, name: true },
      });
      const matMap = new Map(materials.map((m) => [m.id, m]));

      const rawBalances = tx.inventoryBalance?.findMany
        ? await tx.inventoryBalance.findMany({
            where: {
              organizationId,
              materialId: { in: input.items.map((i) => i.materialId) },
            },
            select: {
              warehouseId: true,
              materialId: true,
              quantityOnHand: true,
              warehouse: { select: { warehouseType: true } },
            },
          })
        : null;

      type StockSlot = {
        warehouseId: string;
        materialId: string;
        warehouseType: string;
        remaining: Prisma.Decimal;
      };
      const stockSlotsByMaterial = new Map<string, StockSlot[]>();
      if (rawBalances) {
        for (const b of rawBalances) {
          const list = stockSlotsByMaterial.get(b.materialId) ?? [];
          list.push({
            warehouseId: b.warehouseId,
            materialId: b.materialId,
            warehouseType: b.warehouse?.warehouseType ?? "",
            remaining: new Prisma.Decimal(b.quantityOnHand),
          });
          stockSlotsByMaterial.set(b.materialId, list);
        }
      }

      const preparedItems: Array<{
        orderItemId: string | null;
        warehouseId: string;
        materialId: string;
        unitCode: string;
        orderedQty: Prisma.Decimal | null;
        loadedQty: Prisma.Decimal;
        dispatchedQty: Prisma.Decimal;
        approvedRate: Prisma.Decimal;
        lineAmount: Prisma.Decimal;
        discountAmount: Prisma.Decimal;
        taxPercent: Prisma.Decimal;
        taxAmount: Prisma.Decimal;
        totalLineAmount: Prisma.Decimal;
      }> = [];

      const orderItemsToIncrement: Array<{ id: string; addQty: Prisma.Decimal }> = [];

      for (const line of input.items) {
        const loaded = dec(line.loadedQty);
        const dispatched = dec(line.dispatchedQty);
        if (loaded.lte(0) || dispatched.lte(0)) {
          throw new BadRequestException("Loaded and dispatched quantities must be positive");
        }

        const mat = matMap.get(line.materialId);
        if (!mat) throw new NotFoundException(`Material ${line.materialId} not found`);

        const lineUnitUpper = line.unitCode.trim().toUpperCase();
        const unitSellFallback =
          lineUnitUpper === "TRIP" || lineUnitUpper === "TRIPS"
            ? new Prisma.Decimal(mat.tripSellingRate ?? 0)
            : new Prisma.Decimal(mat.defaultSellingRate ?? 0);

        let approvedRate = line.unitRate
          ? dec(line.unitRate).toDecimalPlaces(2)
          : !line.orderItemId && line.lineAmount
          ? dec(line.lineAmount).div(dispatched).toDecimalPlaces(2)
          : unitSellFallback.toDecimalPlaces(2);
        let orderedQty: Prisma.Decimal | null = null;
        let taxPct =
          line.taxPercent !== undefined
            ? dec(line.taxPercent)
            : input.gstPercent !== undefined
            ? dec(input.gstPercent)
            : defaultCustomerGstPct;

        if (line.orderItemId) {
          const oiRows = await tx.$queryRaw<
            Array<{
              id: string;
              ordered_qty: Prisma.Decimal;
              fulfilled_qty: Prisma.Decimal;
              approved_rate: Prisma.Decimal | null;
              rate_status: string;
              tax_percent: Prisma.Decimal;
            }>
          >`
            SELECT id, ordered_qty, fulfilled_qty, approved_rate, rate_status, tax_percent
            FROM customer_order_items
            WHERE id = ${line.orderItemId}::uuid
            FOR UPDATE
          `;
          if (oiRows.length === 0) throw new NotFoundException("Order item not found");
          const oi = oiRows[0];

          if (
            !["AUTO_APPROVED", "APPROVED"].includes(oi.rate_status) ||
            oi.approved_rate === null
          ) {
            throw new ConflictException(
              `Order item rate is not approved (${oi.rate_status}) and cannot be dispatched`
            );
          }

          const remaining = new Prisma.Decimal(oi.ordered_qty).minus(oi.fulfilled_qty);
          if (dispatched.gt(remaining)) {
            throw new ConflictException(
              `Dispatch qty ${dispatched.toFixed(2)} exceeds remaining approved order qty ${remaining.toFixed(
                2
              )}`
            );
          }

          // Server-enforced locked approved rate
          approvedRate = new Prisma.Decimal(oi.approved_rate).toDecimalPlaces(2);
          orderedQty = new Prisma.Decimal(oi.ordered_qty);
          if (!line.taxPercent) taxPct = new Prisma.Decimal(oi.tax_percent);

          orderItemsToIncrement.push({ id: oi.id, addQty: dispatched });
        }

        if (approvedRate.lte(0)) {
          throw new BadRequestException("Approved selling rate must be positive");
        }

        const disc = dec(line.discountAmount).toDecimalPlaces(2);
        const lineAmt =
          !line.orderItemId && line.lineAmount
            ? dec(line.lineAmount).toDecimalPlaces(2)
            : dispatched.mul(approvedRate).toDecimalPlaces(2);
        const taxable = lineAmt.minus(disc);
        const taxAmt = taxable.mul(taxPct).div(100).toDecimalPlaces(2);
        const totalLine = taxable.plus(taxAmt).toDecimalPlaces(2);

        const allocations: Array<{ warehouseId: string; qty: Prisma.Decimal }> = [];
        if (rawBalances) {
          const slots = (stockSlotsByMaterial.get(line.materialId) ?? [])
            .filter((s) => s.remaining.gt(0))
            .sort((a, b) => {
              const aPref = a.warehouseId === line.warehouseId ? 0 : 1;
              const bPref = b.warehouseId === line.warehouseId ? 0 : 1;
              if (aPref !== bPref) return aPref - bPref;
              const aFg = a.warehouseType === "FINISHED_YARD" ? 0 : 1;
              const bFg = b.warehouseType === "FINISHED_YARD" ? 0 : 1;
              if (aFg !== bFg) return aFg - bFg;
              return b.remaining.comparedTo(a.remaining);
            });

          const totalAvailable = slots.reduce(
            (sum, s) => sum.plus(s.remaining),
            new Prisma.Decimal(0)
          );
          if (totalAvailable.lt(dispatched)) {
            throw new ConflictException(
              `Insufficient stock for ${mat.name}: available ${totalAvailable.toFixed(
                4
              )} across all yards, requested ${dispatched.toFixed(4)}`
            );
          }

          let remainingNeed = dispatched;
          for (const slot of slots) {
            if (remainingNeed.lte(0)) break;
            const take = Prisma.Decimal.min(remainingNeed, slot.remaining);
            if (take.lte(0)) continue;
            slot.remaining = slot.remaining.minus(take);
            remainingNeed = remainingNeed.minus(take);
            allocations.push({ warehouseId: slot.warehouseId, qty: take });
          }
        } else {
          allocations.push({ warehouseId: line.warehouseId, qty: dispatched });
        }

        if (allocations.length === 1) {
          preparedItems.push({
            orderItemId: line.orderItemId || null,
            warehouseId: allocations[0].warehouseId,
            materialId: line.materialId,
            unitCode: line.unitCode.trim().toUpperCase(),
            orderedQty,
            loadedQty: loaded,
            dispatchedQty: dispatched,
            approvedRate,
            lineAmount: lineAmt,
            discountAmount: disc,
            taxPercent: taxPct,
            taxAmount: taxAmt,
            totalLineAmount: totalLine,
          });
        } else {
          let remOrdered = orderedQty;
          let remLoaded = loaded;
          let remLineAmt = lineAmt;
          let remDisc = disc;
          let remTaxAmt = taxAmt;
          let remTotal = totalLine;

          allocations.forEach((alloc, idx) => {
            const isLast = idx === allocations.length - 1;
            const ratio = alloc.qty.div(dispatched);
            const sliceOrdered = remOrdered
              ? isLast
                ? remOrdered
                : remOrdered.mul(ratio).toDecimalPlaces(4)
              : null;
            const sliceLoaded = isLast
              ? remLoaded
              : loaded.mul(ratio).toDecimalPlaces(4);
            const sliceLineAmt = isLast
              ? remLineAmt
              : lineAmt.mul(ratio).toDecimalPlaces(2);
            const sliceDisc = isLast
              ? remDisc
              : disc.mul(ratio).toDecimalPlaces(2);
            const sliceTax = isLast
              ? remTaxAmt
              : taxAmt.mul(ratio).toDecimalPlaces(2);
            const sliceTotal = isLast
              ? remTotal
              : totalLine.mul(ratio).toDecimalPlaces(2);

            if (remOrdered && sliceOrdered) remOrdered = remOrdered.minus(sliceOrdered);
            remLoaded = remLoaded.minus(sliceLoaded);
            remLineAmt = remLineAmt.minus(sliceLineAmt);
            remDisc = remDisc.minus(sliceDisc);
            remTaxAmt = remTaxAmt.minus(sliceTax);
            remTotal = remTotal.minus(sliceTotal);

            preparedItems.push({
              orderItemId: line.orderItemId || null,
              warehouseId: alloc.warehouseId,
              materialId: line.materialId,
              unitCode: line.unitCode.trim().toUpperCase(),
              orderedQty: sliceOrdered,
              loadedQty: sliceLoaded,
              dispatchedQty: alloc.qty,
              approvedRate,
              lineAmount: sliceLineAmt,
              discountAmount: sliceDisc,
              taxPercent: taxPct,
              taxAmount: sliceTax,
              totalLineAmount: sliceTotal,
            });
          });
        }
      }

      const suffix = `${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;
      const countExisting = await tx.salesDispatch.count({
        where: { organizationId },
      });
      const autoSerial = String(301 + countExisting);
      const nowTimeStr = new Date().toTimeString().slice(0, 5);

      const dispatch = await tx.salesDispatch.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          dispatchNumber: `DSP-${suffix}`,
          challanNumber: `DC-${suffix}`,
          serialNo: input.serialNo?.trim() || autoSerial,
          supplyChallanNo: input.supplyChallanNo?.trim() || `SC-${suffix}`,
          orderId: input.orderId || null,
          customerId: customer.id,
          dispatchDate: new Date(input.dispatchDate),
          dispatchTime: input.dispatchTime?.trim() || nowTimeStr,
          fromLocation: input.fromLocation?.trim() || null,
          vehicleId: input.vehicleId || null,
          vehicleNumber: input.vehicleNumber.trim().toUpperCase(),
          vehicleOwnership: input.vehicleOwnership || "COMPANY",
          driverName: input.driverName?.trim() || null,
          driverPhone: input.driverPhone?.trim() || null,
          measurementMethod: input.measurementMethod || "MANUAL_WEIGHT",
          grossWeight: input.grossWeight ? dec(input.grossWeight) : null,
          tareWeight: input.tareWeight ? dec(input.tareWeight) : null,
          netWeight,
          destination: input.destination?.trim() || null,
          transportCharges: dec(input.transportCharges).toDecimalPlaces(2),
          royaltyCharges: dec(input.royaltyCharges).toDecimalPlaces(2),
          transitDocNo: input.transitDocNo?.trim() || null,
          dispatchOperatorName: input.dispatchOperatorName?.trim() || null,
          status: "DISPATCHED",
          stockPosted: true,
          remarks: input.remarks?.trim() || null,
          idempotencyKey: input.idempotencyKey || null,
          createdById: userId,
          items: { create: preparedItems },
        },
        include: {
          customer: { select: { id: true, name: true, code: true, phone: true } },
          items: {
            include: {
              material: { select: { code: true, name: true } },
            },
          },
        },
      });

      const allOutboxIds: string[] = [];

      // Authoritative single stock deduction per dispatch item
      for (const item of preparedItems) {
        const mv = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: item.warehouseId,
          materialId: item.materialId,
          movementType: "OUT",
          quantityDelta: item.dispatchedQty.neg().toString(),
          referenceType: "SALES_DISPATCH",
          referenceId: dispatch.id,
          createdById: userId,
        });
        allOutboxIds.push(...mv.outboxIds);
      }

      // Update fulfilled quantities on linked customer order items & parent order status
      for (const inc of orderItemsToIncrement) {
        await tx.customerOrderItem.update({
          where: { id: inc.id },
          data: { fulfilledQty: { increment: inc.addQty } },
        });
      }

      if (input.orderId) {
        const oiList = await tx.customerOrderItem.findMany({
          where: { orderId: input.orderId },
          select: { orderedQty: true, fulfilledQty: true },
        });
        const allFulfilled = oiList.every((o) =>
          new Prisma.Decimal(o.fulfilledQty).gte(o.orderedQty)
        );
        await tx.customerOrder.update({
          where: { id: input.orderId },
          data: {
            status: allFulfilled ? "FULFILLED" : "PARTIAL_DISPATCH",
            version: { increment: 1 },
          },
        });
      }

      if (input.vehicleId && tx.vehicleTrip) {
        const totalQty = preparedItems.reduce(
          (s, i) => s.plus(i.dispatchedQty),
          new Prisma.Decimal(0)
        );
        await tx.vehicleTrip.create({
          data: {
            organizationId,
            crusherPlantId: dispatch.crusherPlantId,
            tripNumber: `TRP-${suffix}`,
            vehicleId: input.vehicleId,
            vehicleNumber: dispatch.vehicleNumber,
            vehicleOwnership: dispatch.vehicleOwnership,
            driverName: dispatch.driverName,
            tripPurpose: "CUSTOMER_DELIVERY",
            sourceLocation: dispatch.fromLocation || "Crusher Plant",
            destinationLocation: dispatch.destination || customer.name,
            materialId: preparedItems[0]?.materialId || null,
            quantityCarried: totalQty,
            unitCode: preparedItems[0]?.unitCode || null,
            status: "COMPLETED",
            remarks: `Auto from Sales Slip Sl.No ${dispatch.serialNo || dispatch.dispatchNumber}`,
            createdById: userId,
          },
        });
      }

      allOutboxIds.push(
        await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.DISPATCH_STATUS_CHANGED,
          `org:${organizationId}`,
          {
            dispatchId: dispatch.id,
            dispatchNumber: dispatch.dispatchNumber,
            status: "DISPATCHED",
          }
        )
      );

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.dispatch.posted",
          resource: "sales_dispatches",
          resourceId: dispatch.id,
          metadata: {
            dispatchNumber: dispatch.dispatchNumber,
            vehicleNumber: dispatch.vehicleNumber,
            lines: preparedItems.length,
          },
        },
      });

      const wantsPayment =
        input.paymentType === "FULL" ||
        input.paymentType === "PARTIAL" ||
        (input.paymentType === undefined && dec(input.paidAmount).gt(0));

      if (input.paymentType === "PARTIAL" && dec(input.paidAmount).lte(0)) {
        throw new BadRequestException("Part payment amount must be positive");
      }

      let finalDispatch: typeof dispatch & {
        customerTotalBalanceRs?: string;
        paymentSummary?: {
          paymentNumber: string;
          paymentMethod: string;
          amountReceived: string;
          balanceRemaining: string;
        };
      } = dispatch;

      if (input.autoCreateInvoice || wantsPayment) {
        const effectiveGstPct = preparedItems.find((p) => p.taxPercent.gt(0))?.taxPercent ?? new Prisma.Decimal(0);
        const gstCode = effectiveGstPct.gt(0)
          ? `GST-${effectiveGstPct.toFixed(0)}`
          : "SLIP-0";
        let activeTax = await tx.taxConfig.findFirst({
          where: { organizationId, code: gstCode },
        });
        if (!activeTax) {
          activeTax = await tx.taxConfig.create({
            data: {
              organizationId,
              code: gstCode,
              name: effectiveGstPct.gt(0)
                ? `SALE GST ${effectiveGstPct.toFixed(0)}%`
                : "Slip Bill of Supply (0% Tax)",
              ratePercent: effectiveGstPct,
              isActive: true,
            },
          });
        }

        const seqRows = await tx.$queryRaw<
          Array<{ id: string; prefix: string; padding: number; next_number: number }>
        >`
          SELECT id, prefix, padding, next_number
          FROM invoice_sequence_configs
          WHERE organization_id = ${organizationId}::uuid
            AND code = 'DEFAULT'
          FOR UPDATE
        `;
        let invoiceNumber = `SLIP-${dispatch.serialNo || suffix}`;
        if (seqRows.length > 0) {
          const seq = seqRows[0];
          invoiceNumber = `${seq.prefix}${String(seq.next_number).padStart(seq.padding, "0")}`;
          await tx.invoiceSequenceConfig.update({
            where: { id: seq.id },
            data: { nextNumber: { increment: 1 }, version: { increment: 1 } },
          });
        }

        const invSubtotal = dispatch.items.reduce(
          (s, i) => s.plus(i.lineAmount),
          new Prisma.Decimal(0)
        );
        const invDiscount = dispatch.items.reduce(
          (s, i) => s.plus(i.discountAmount),
          new Prisma.Decimal(0)
        );
        const invTax = dispatch.items.reduce(
          (s, i) => s.plus(i.taxAmount),
          new Prisma.Decimal(0)
        );
        const invTotal = invSubtotal
          .minus(invDiscount)
          .plus(dispatch.transportCharges)
          .plus(dispatch.royaltyCharges)
          .plus(invTax)
          .toDecimalPlaces(2);

        const receivedAmt =
          input.paymentType === "FULL"
            ? invTotal
            : input.paymentType === "PARTIAL" || (input.paymentType === undefined && dec(input.paidAmount).gt(0))
            ? dec(input.paidAmount).toDecimalPlaces(2)
            : new Prisma.Decimal(0);

        const allocAmt = receivedAmt.gt(0)
          ? Prisma.Decimal.min(receivedAmt, invTotal).toDecimalPlaces(2)
          : new Prisma.Decimal(0);
        const unallocAmt = receivedAmt.minus(allocAmt).toDecimalPlaces(2);
        const invStatus = allocAmt.gte(invTotal)
          ? "PAID"
          : allocAmt.gt(0)
          ? "PARTIAL"
          : "ISSUED";

        const invoice = await tx.invoice.create({
          data: {
            organizationId,
            taxConfigId: activeTax.id,
            crusherPlantId: dispatch.crusherPlantId,
            customerId: customer.id,
            invoiceNumber,
            invoiceType: invTax.gt(0) ? "TAX_INVOICE" : "BILL_OF_SUPPLY",
            customerName: customer.businessName || customer.name,
            billingAddress: customer.billingAddress,
            deliveryAddress: dispatch.destination || null,
            customerGstin: customer.gstin,
            subtotal: invSubtotal.toDecimalPlaces(2),
            discountAmount: invDiscount.toDecimalPlaces(2),
            transportCharges: dispatch.transportCharges,
            royaltyCharges: dispatch.royaltyCharges,
            taxAmount: invTax.toDecimalPlaces(2),
            totalAmount: invTotal,
            paidAmount: allocAmt,
            vehicleNumbers: dispatch.vehicleNumber,
            paymentTerms:
              receivedAmt.gt(0) && allocAmt.gte(invTotal)
                ? input.paymentMethod || "CASH"
                : `${customer.paymentTermsDays} Days`,
            status: invStatus,
            issuedById: userId,
            items: {
              create: dispatch.items.map((di) => ({
                organizationId,
                dispatchItemId: di.id,
                materialId: di.materialId,
                description: `${di.material.name} (Sl.No ${dispatch.serialNo || dispatch.dispatchNumber})`,
                quantity: di.dispatchedQty,
                unitCode: di.unitCode,
                unitRate: di.approvedRate,
                taxableAmount: new Prisma.Decimal(di.lineAmount).minus(di.discountAmount),
                discountAmount: di.discountAmount,
                taxPercent: di.taxPercent,
                taxAmount: di.taxAmount,
                lineTotal: di.totalLineAmount,
              })),
            },
            dispatchAllocations: {
              create: [{ dispatchId: dispatch.id }],
            },
          },
        });

        await tx.salesDispatch.update({
          where: { id: dispatch.id },
          data: { invoicedFlag: true, status: "INVOICED", version: { increment: 1 } },
        });
        await tx.salesDispatchItem.updateMany({
          where: { dispatchId: dispatch.id },
          data: { isInvoiced: true },
        });
        finalDispatch = {
          ...dispatch,
          status: "INVOICED",
          invoicedFlag: true,
        };

        allOutboxIds.push(
          await this.outbox.enqueueInTx(
            tx,
            organizationId,
            REALTIME_EVENTS.INVOICE_ISSUED,
            `org:${organizationId}`,
            { invoiceId: invoice.id, invoiceNumber, totalAmount: invTotal.toFixed(2) }
          )
        );

        if (receivedAmt.gt(0)) {
          const payMethod = input.paymentMethod || "CASH";
          const paymentNumber = `RCP-${suffix}`;
          const payment = await tx.customerPayment.create({
            data: {
              organizationId,
              paymentNumber,
              customerId: customer.id,
              paymentDate: new Date(input.dispatchDate),
              amountReceived: receivedAmt,
              unallocatedAdvance: unallocAmt,
              paymentMethod: payMethod,
              transactionRef: input.paymentRef?.trim() || null,
              receivingEmployee: input.dispatchOperatorName?.trim() || null,
              status: "POSTED",
              remarks: `Collected with Sales Slip Sl.No ${dispatch.serialNo || dispatch.dispatchNumber} (${dispatch.vehicleNumber})`,
              createdById: userId,
              allocations: {
                create: [
                  {
                    organizationId,
                    invoiceId: invoice.id,
                    allocatedAmount: allocAmt,
                  },
                ],
              },
            },
          });

          allOutboxIds.push(
            await this.outbox.enqueueInTx(
              tx,
              organizationId,
              REALTIME_EVENTS.PAYMENT_RECEIVED,
              `org:${organizationId}`,
              {
                paymentId: payment.id,
                paymentNumber,
                customerId: customer.id,
                amount: receivedAmt.toFixed(2),
              }
            )
          );

          await tx.auditLog.create({
            data: {
              organizationId,
              actorId: userId,
              action: "crusher.customer_payment.collected",
              resource: "customer_payments",
              resourceId: payment.id,
              metadata: {
                paymentNumber,
                amountReceived: receivedAmt.toFixed(2),
                unallocatedAdvance: unallocAmt.toFixed(2),
                dispatchId: dispatch.id,
              },
            },
          });

          finalDispatch.paymentSummary = {
            paymentNumber,
            paymentMethod: payMethod,
            amountReceived: receivedAmt.toFixed(2),
            balanceRemaining: Prisma.Decimal.max(
              new Prisma.Decimal(0),
              invTotal.minus(allocAmt)
            ).toFixed(2),
          };
        } else {
          finalDispatch.paymentSummary = {
            paymentNumber: "CREDIT",
            paymentMethod: "CREDIT",
            amountReceived: "0.00",
            balanceRemaining: invTotal.toFixed(2),
          };
        }
      }

      if (typeof tx.invoice?.findMany === "function") {
        finalDispatch.customerTotalBalanceRs = (
          await this.computeCustomerOutstandingInTx(tx, organizationId, customer.id)
        ).toFixed(2);
      }

      return { dispatch: finalDispatch, outboxIds: allOutboxIds, deduplicated: false };
    });

    if (!res.deduplicated && res.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, res.outboxIds);
    }
    return res.dispatch;
  }

  async cancelDispatch(
    organizationId: string,
    userId: string,
    dispatchId: string,
    reason: string
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException("Mandatory cancellation reason is required");
    }

    const res = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{ id: string; status: string; invoiced_flag: boolean; order_id: string | null }>
      >`
        SELECT id, status, invoiced_flag, order_id
        FROM sales_dispatches
        WHERE id = ${dispatchId}::uuid
          AND organization_id = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException("Dispatch not found");
      if (locked[0].status === "CANCELLED") {
        throw new ConflictException("Dispatch is already cancelled");
      }
      if (locked[0].invoiced_flag) {
        const allocs = await tx.invoiceDispatchAllocation.findMany({
          where: { dispatchId },
          include: {
            invoice: { include: { dispatchAllocations: true } },
          },
        });
        for (const alloc of allocs) {
          const inv = alloc.invoice;
          if (inv.status === "CANCELLED") continue;
          if (new Prisma.Decimal(inv.paidAmount).gt(0)) {
            throw new ConflictException(
              "Cannot cancel slip with recorded payments; reverse customer payment first"
            );
          }
          if (inv.dispatchAllocations.length > 1) {
            throw new ConflictException(
              "Dispatch is part of a consolidated multi-slip invoice; cancel the invoice first"
            );
          }
          await tx.invoiceDispatchAllocation.deleteMany({
            where: { invoiceId: inv.id },
          });
          await tx.invoice.update({
            where: { id: inv.id },
            data: {
              status: "CANCELLED",
              cancelReason: reason.trim(),
              cancelledAt: new Date(),
              version: { increment: 1 },
            },
          });
        }
      }

      const dispatch = await tx.salesDispatch.findUnique({
        where: { id: dispatchId },
        include: { items: true },
      });
      if (!dispatch) throw new NotFoundException("Dispatch not found");

      const allOutboxIds: string[] = [];
      for (const line of dispatch.items) {
        const mv = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: line.warehouseId,
          materialId: line.materialId,
          movementType: "ADJUSTMENT",
          quantityDelta: new Prisma.Decimal(line.dispatchedQty).toString(),
          referenceType: "SALES_DISPATCH_CANCEL",
          referenceId: dispatch.id,
          createdById: userId,
        });
        allOutboxIds.push(...mv.outboxIds);

        if (line.orderItemId) {
          await tx.customerOrderItem.update({
            where: { id: line.orderItemId },
            data: { fulfilledQty: { decrement: line.dispatchedQty } },
          });
        }
      }

      const updated = await tx.salesDispatch.update({
        where: { id: dispatch.id },
        data: {
          status: "CANCELLED",
          invoicedFlag: false,
          cancelReason: reason.trim(),
          cancelledAt: new Date(),
          version: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.dispatch.cancelled",
          resource: "sales_dispatches",
          resourceId: dispatch.id,
          metadata: { reason: reason.trim() },
        },
      });

      return { updated, outboxIds: allOutboxIds };
    });

    if (res.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, res.outboxIds);
    }
    return res.updated;
  }

  async generateInvoiceFromDispatches(
    organizationId: string,
    userId: string,
    input: {
      dispatchIds: string[];
      sequenceCode?: string;
      taxConfigId: string;
      invoiceType?: string;
      paymentTerms?: string;
      idempotencyKey?: string;
    }
  ) {
    if (!input.dispatchIds || input.dispatchIds.length === 0) {
      throw new BadRequestException("Select at least one dispatch to invoice");
    }

    const res = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (input.idempotencyKey) {
        const dup = await tx.invoice.findFirst({
          where: { organizationId, idempotencyKey: input.idempotencyKey },
          include: { items: true, dispatchAllocations: true },
        });
        if (dup) return { invoice: dup, outboxIds: [] as string[], deduplicated: true };
      }

      // Lock dispatches to prevent concurrent double invoicing
      const dispatchRows = await tx.$queryRaw<
        Array<{
          id: string;
          customer_id: string;
          status: string;
          invoiced_flag: boolean;
        }>
      >`
        SELECT id, customer_id, status, invoiced_flag
        FROM sales_dispatches
        WHERE organization_id = ${organizationId}::uuid
          AND id = ANY(${input.dispatchIds}::uuid[])
        FOR UPDATE
      `;
      if (dispatchRows.length !== input.dispatchIds.length) {
        throw new NotFoundException("One or more selected dispatches were not found");
      }

      const customerIds = new Set(dispatchRows.map((d) => d.customer_id));
      if (customerIds.size !== 1) {
        throw new BadRequestException("All dispatches in one invoice must belong to the same customer");
      }
      for (const d of dispatchRows) {
        if (d.status === "CANCELLED") {
          throw new ConflictException("Cancelled dispatches cannot be invoiced");
        }
        if (d.invoiced_flag) {
          throw new ConflictException(`Dispatch ${d.id} has already been invoiced`);
        }
      }

      const tax = await tx.taxConfig.findFirst({
        where: { id: input.taxConfigId, organizationId, isActive: true },
      });
      if (!tax) throw new NotFoundException("Active tax config not found");

      const seqCode = (input.sequenceCode || "DEFAULT").trim().toUpperCase();
      const seqRows = await tx.$queryRaw<
        Array<{ id: string; prefix: string; padding: number; next_number: number }>
      >`
        SELECT id, prefix, padding, next_number
        FROM invoice_sequence_configs
        WHERE organization_id = ${organizationId}::uuid
          AND code = ${seqCode}
        FOR UPDATE
      `;
      if (seqRows.length === 0) {
        throw new NotFoundException(`Invoice sequence ${seqCode} not found`);
      }

      const seq = seqRows[0];
      const invoiceNumber = `${seq.prefix}${String(seq.next_number).padStart(
        seq.padding,
        "0"
      )}`;
      await tx.invoiceSequenceConfig.update({
        where: { id: seq.id },
        data: { nextNumber: { increment: 1 }, version: { increment: 1 } },
      });

      const dispatches = await tx.salesDispatch.findMany({
        where: { id: { in: input.dispatchIds }, organizationId },
        include: {
          customer: true,
          items: { include: { material: { select: { name: true, hsnCode: true } } } },
        },
      });
      const customer = dispatches[0].customer;

      let subtotal = new Prisma.Decimal(0);
      let discountTotal = new Prisma.Decimal(0);
      let transportTotal = new Prisma.Decimal(0);
      let royaltyTotal = new Prisma.Decimal(0);
      let taxTotal = new Prisma.Decimal(0);

      const vehicleNumbers = Array.from(
        new Set(dispatches.map((d) => d.vehicleNumber))
      ).join(", ");

      const invoiceItemsData: Array<{
        organizationId: string;
        dispatchItemId: string;
        materialId: string;
        description: string;
        hsnCode: string | null;
        quantity: Prisma.Decimal;
        unitCode: string;
        unitRate: Prisma.Decimal;
        taxableAmount: Prisma.Decimal;
        discountAmount: Prisma.Decimal;
        taxPercent: Prisma.Decimal;
        taxAmount: Prisma.Decimal;
        lineTotal: Prisma.Decimal;
      }> = [];

      const taxRatePct = new Prisma.Decimal(tax.ratePercent);

      for (const d of dispatches) {
        transportTotal = transportTotal.plus(d.transportCharges);
        royaltyTotal = royaltyTotal.plus(d.royaltyCharges);
        for (const item of d.items) {
          const lineAmt = new Prisma.Decimal(item.lineAmount);
          const disc = new Prisma.Decimal(item.discountAmount);
          const taxable = lineAmt.minus(disc);
          const lineTax = taxable.mul(taxRatePct).div(100).toDecimalPlaces(2);
          const lineTot = taxable.plus(lineTax).toDecimalPlaces(2);

          subtotal = subtotal.plus(lineAmt);
          discountTotal = discountTotal.plus(disc);
          taxTotal = taxTotal.plus(lineTax);

          invoiceItemsData.push({
            organizationId,
            dispatchItemId: item.id,
            materialId: item.materialId,
            description: `${item.material.name} (${d.dispatchNumber})`,
            hsnCode: item.material.hsnCode || null,
            quantity: item.dispatchedQty,
            unitCode: item.unitCode,
            unitRate: item.approvedRate,
            taxableAmount: taxable,
            discountAmount: disc,
            taxPercent: taxRatePct,
            taxAmount: lineTax,
            lineTotal: lineTot,
          });
        }
      }

      const netTaxable = subtotal.minus(discountTotal).plus(transportTotal).plus(royaltyTotal);
      // Add tax on transport/royalty if applicable using configured tax rate or keep line sum:
      const extraChargeTax = transportTotal
        .plus(royaltyTotal)
        .mul(taxRatePct)
        .div(100)
        .toDecimalPlaces(2);
      taxTotal = taxTotal.plus(extraChargeTax).toDecimalPlaces(2);
      const totalAmount = netTaxable.plus(taxTotal).toDecimalPlaces(2);

      // Note: ZERO stock movement on invoice creation (already deducted at dispatch)
      const invoice = await tx.invoice.create({
        data: {
          organizationId,
          taxConfigId: tax.id,
          crusherPlantId: dispatches[0].crusherPlantId,
          customerId: customer.id,
          invoiceNumber,
          invoiceType: input.invoiceType || "TAX_INVOICE",
          customerName: customer.businessName || customer.name,
          billingAddress: customer.billingAddress,
          deliveryAddress: dispatches[0].destination || null,
          customerGstin: customer.gstin,
          subtotal: subtotal.toDecimalPlaces(2),
          discountAmount: discountTotal.toDecimalPlaces(2),
          transportCharges: transportTotal.toDecimalPlaces(2),
          royaltyCharges: royaltyTotal.toDecimalPlaces(2),
          taxAmount: taxTotal,
          totalAmount,
          vehicleNumbers,
          paymentTerms: input.paymentTerms || `${customer.paymentTermsDays} Days`,
          status: "ISSUED",
          idempotencyKey: input.idempotencyKey || null,
          issuedById: userId,
          items: { create: invoiceItemsData },
          dispatchAllocations: {
            create: input.dispatchIds.map((dispatchId) => ({ dispatchId })),
          },
        },
        include: { items: true, dispatchAllocations: true },
      });

      await tx.salesDispatch.updateMany({
        where: { id: { in: input.dispatchIds }, organizationId },
        data: { invoicedFlag: true, status: "INVOICED", version: { increment: 1 } },
      });
      await tx.salesDispatchItem.updateMany({
        where: { dispatchId: { in: input.dispatchIds } },
        data: { isInvoiced: true },
      });

      const evId = await this.outbox.enqueueInTx(
        tx,
        organizationId,
        REALTIME_EVENTS.INVOICE_ISSUED,
        `org:${organizationId}`,
        { invoiceId: invoice.id, invoiceNumber, totalAmount: totalAmount.toFixed(2) }
      );

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.invoice.issued",
          resource: "invoices",
          resourceId: invoice.id,
          metadata: {
            invoiceNumber,
            dispatchCount: input.dispatchIds.length,
            totalAmount: totalAmount.toFixed(2),
          },
        },
      });

      return { invoice, outboxIds: [evId], deduplicated: false };
    });

    if (!res.deduplicated && res.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, res.outboxIds);
    }
    return res.invoice;
  }

  async cancelInvoice(
    organizationId: string,
    userId: string,
    invoiceId: string,
    reason: string
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException("Mandatory cancellation reason is required");
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const inv = await tx.invoice.findFirst({
        where: { id: invoiceId, organizationId },
        include: { dispatchAllocations: true },
      });
      if (!inv) throw new NotFoundException("Invoice not found");
      if (inv.status === "CANCELLED") {
        throw new ConflictException("Invoice is already cancelled");
      }
      if (new Prisma.Decimal(inv.paidAmount).gt(0)) {
        throw new ConflictException(
          "Cannot cancel invoice with recorded payments; reverse payments first"
        );
      }

      const dispatchIds = inv.dispatchAllocations.map((a) => a.dispatchId);
      if (dispatchIds.length > 0) {
        await tx.invoiceDispatchAllocation.deleteMany({
          where: { invoiceId: inv.id },
        });
        await tx.salesDispatch.updateMany({
          where: { id: { in: dispatchIds }, organizationId },
          data: { invoicedFlag: false, status: "DISPATCHED" },
        });
        await tx.salesDispatchItem.updateMany({
          where: { dispatchId: { in: dispatchIds } },
          data: { isInvoiced: false },
        });
      }

      const updated = await tx.invoice.update({
        where: { id: inv.id },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelReason: reason.trim(),
          version: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.invoice.cancelled",
          resource: "invoices",
          resourceId: inv.id,
          metadata: { invoiceNumber: inv.invoiceNumber, reason: reason.trim() },
        },
      });

      return updated;
    });
  }

  async createSalesReturn(
    organizationId: string,
    userId: string,
    input: {
      customerId: string;
      dispatchId?: string;
      invoiceId?: string;
      warehouseId: string;
      materialId: string;
      unitCode: string;
      returnedQty: string;
      unitRate: string;
      taxPercent?: string;
      restockInventory?: boolean;
      reason: string;
    }
  ) {
    const qty = dec(input.returnedQty);
    const rate = dec(input.unitRate).toDecimalPlaces(2);
    if (qty.lte(0) || rate.lte(0)) {
      throw new BadRequestException("Returned quantity and unit rate must be positive");
    }
    if (!input.reason?.trim()) {
      throw new BadRequestException("Reason is required for sales return / credit note");
    }

    const returnVal = qty.mul(rate).toDecimalPlaces(2);
    const taxAmt = returnVal
      .mul(dec(input.taxPercent))
      .div(100)
      .toDecimalPlaces(2);
    const totalCredit = returnVal.plus(taxAmt).toDecimalPlaces(2);

    const res = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const suffix = `${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;
      const ret = await tx.salesReturn.create({
        data: {
          organizationId,
          returnNumber: `SRN-${suffix}`,
          creditNoteNumber: `CN-${suffix}`,
          customerId: input.customerId,
          dispatchId: input.dispatchId || null,
          invoiceId: input.invoiceId || null,
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          unitCode: input.unitCode.trim().toUpperCase(),
          returnedQty: qty,
          unitRate: rate,
          returnValue: returnVal,
          taxAmount: taxAmt,
          totalCreditAmount: totalCredit,
          restockInventory: input.restockInventory ?? true,
          reason: input.reason.trim(),
          createdById: userId,
        },
      });

      let outboxIds: string[] = [];
      if (input.restockInventory ?? true) {
        const mv = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          movementType: "IN",
          quantityDelta: qty.toString(),
          referenceType: "SALES_RETURN",
          referenceId: ret.id,
          createdById: userId,
        });
        outboxIds = mv.outboxIds;
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.sales_return.created",
          resource: "sales_returns",
          resourceId: ret.id,
          metadata: {
            returnNumber: ret.returnNumber,
            totalCreditAmount: totalCredit.toFixed(2),
          },
        },
      });

      return { ret, outboxIds };
    });

    if (res.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, res.outboxIds);
    }
    return res.ret;
  }

  async getSalesRegisterOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const todayStr = new Date().toISOString().slice(0, 10);
      const [
        dispatches,
        invoices,
        returns,
        totalDispatchCount,
        allCustomerPayments,
        allCustomerReturns,
        customers,
      ] = await Promise.all([
        tx.salesDispatch.findMany({
          where: { organizationId },
          include: {
            customer: { select: { id: true, code: true, name: true, phone: true, businessName: true } },
            order: { select: { id: true, orderNumber: true, paymentTerms: true } },
            items: {
              include: {
                warehouse: { select: { code: true, name: true } },
                material: { select: { id: true, code: true, name: true } },
              },
            },
          },
          orderBy: [{ dispatchDate: "desc" }, { createdAt: "desc" }],
          take: 150,
        }),
        tx.invoice.findMany({
          where: { organizationId, customerId: { not: null } },
          include: {
            taxConfig: { select: { code: true, name: true, ratePercent: true } },
            customer: { select: { code: true, name: true, gstin: true } },
            items: true,
          },
          orderBy: { createdAt: "desc" },
        }),
        tx.salesReturn.findMany({
          where: { organizationId },
          include: {
            customer: { select: { code: true, name: true } },
            material: { select: { code: true, name: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        tx.salesDispatch.count({ where: { organizationId } }),
        tx.customerPayment.findMany({
          where: { organizationId, status: "POSTED" },
          select: { amountReceived: true },
        }),
        tx.salesReturn.findMany({
          where: { organizationId },
          select: { totalCreditAmount: true },
        }),
        tx.businessParty.findMany({
          where: { organizationId, isCustomer: true, isActive: true },
          select: { openingBalance: true },
        }),
      ]);

      const activeDispatches = dispatches.filter((d) => d.status !== "CANCELLED");
      const todayDispatches = activeDispatches.filter(
        (d) => d.dispatchDate.toISOString().slice(0, 10) === todayStr
      );

      // Unique trucks vs total dispatch trips
      const uniqueTrucksToday = new Set(todayDispatches.map((d) => d.vehicleNumber)).size;
      const todaySalesValue = todayDispatches.reduce((sum, d) => {
        const linesVal = d.items.reduce(
          (ls, i) => ls.plus(i.totalLineAmount),
          new Prisma.Decimal(0)
        );
        return sum.plus(linesVal).plus(d.transportCharges).plus(d.royaltyCharges);
      }, new Prisma.Decimal(0));

      const activeInvoices = invoices.filter((i) => i.status !== "CANCELLED");
      const totalInvoicedRs = activeInvoices.reduce(
        (s, i) => s.plus(i.totalAmount),
        new Prisma.Decimal(0)
      );
      const totalCollectedRs = allCustomerPayments.reduce(
        (s, p) => s.plus(p.amountReceived),
        new Prisma.Decimal(0)
      );
      const totalReturnsCreditRs = allCustomerReturns.reduce(
        (s, r) => s.plus(r.totalCreditAmount),
        new Prisma.Decimal(0)
      );
      const totalCustomerOpeningRs = customers.reduce(
        (s, c) => s.plus(c.openingBalance),
        new Prisma.Decimal(0)
      );

      const matSalesMap = new Map<
        string,
        { code: string; name: string; unitCode: string; trips: Set<string>; qty: number; valueRs: number }
      >();
      for (const d of activeDispatches) {
        for (const line of d.items) {
          const key = `${line.material.code}:${line.unitCode}`;
          const cur = matSalesMap.get(key) ?? {
            code: line.material.code,
            name: line.material.name,
            unitCode: line.unitCode,
            trips: new Set<string>(),
            qty: 0,
            valueRs: 0,
          };
          cur.trips.add(d.id);
          cur.qty += Number(line.dispatchedQty);
          cur.valueRs += Number(line.totalLineAmount);
          matSalesMap.set(key, cur);
        }
      }

      return {
        summary: {
          dispatchesToday: todayDispatches.length,
          uniqueTrucksToday,
          todaySalesValueRs: todaySalesValue.toFixed(2),
          pendingInvoicingCount: activeDispatches.filter((d) => !d.invoicedFlag).length,
          totalInvoicesIssued: activeInvoices.length,
          totalInvoicedRs: totalInvoicedRs.toFixed(2),
          totalCollectedRs: totalCollectedRs.toFixed(2),
          totalOutstandingRs: totalCustomerOpeningRs
            .plus(totalInvoicedRs)
            .minus(totalCollectedRs)
            .minus(totalReturnsCreditRs)
            .toFixed(2),
          nextSerialNo: String(301 + totalDispatchCount),
        },
        materialBreakdown: Array.from(matSalesMap.values()).map((m) => ({
          code: m.code,
          name: m.name,
          unitCode: m.unitCode,
          truckloads: m.trips.size,
          qty: Number(m.qty.toFixed(2)),
          valueRs: Number(m.valueRs.toFixed(2)),
        })),
        dispatches,
        invoices,
        returns,
      };
    });
  }

  getWhatsappStatus() {
    return getWhatsappIntegrationStatus();
  }

  async sendDispatchWhatsappReminder(
    organizationId: string,
    userId: string,
    dispatchId: string,
    input: { phone?: string; pdfBase64?: string; fileName?: string }
  ) {
    const data = await this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const dispatch = await tx.salesDispatch.findFirst({
        where: { id: dispatchId, organizationId },
        include: {
          customer: { select: { id: true, name: true, phone: true, code: true } },
          crusherPlant: { select: { name: true, address: true } },
          items: {
            include: {
              material: { select: { name: true, code: true } },
            },
          },
        },
      });
      if (!dispatch) {
        throw new NotFoundException("Sales dispatch slip not found");
      }

      const incomingPhone = input.phone?.trim();
      let resolvedPhone = dispatch.customer.phone ?? "";
      if (incomingPhone && incomingPhone !== dispatch.customer.phone && tx.businessParty?.update) {
        await tx.businessParty.update({
          where: { id: dispatch.customer.id },
          data: { phone: incomingPhone, version: { increment: 1 } },
        });
        resolvedPhone = incomingPhone;
      }

      const [totalOutstanding, firmSetting, allocLinks] = await Promise.all([
        this.computeCustomerOutstandingInTx(tx, organizationId, dispatch.customer.id),
        tx.configSetting?.findUnique
          ? tx.configSetting.findUnique({
              where: {
                organizationId_category_key: {
                  organizationId,
                  category: "CRUSHER_FIRM",
                  key: "HEADER",
                },
              },
            })
          : null,
        typeof tx.invoiceDispatchAllocation?.findMany === "function"
          ? tx.invoiceDispatchAllocation.findMany({
              where: { dispatchId: dispatch.id },
              include: {
                invoice: { select: { totalAmount: true, paidAmount: true } },
              },
            })
          : Promise.resolve(
              [] as Array<{
                invoice: { totalAmount: Prisma.Decimal; paidAmount: Prisma.Decimal };
              }>
            ),
      ]);

      return {
        dispatch,
        resolvedPhone,
        totalOutstanding,
        firmHeader: (firmSetting?.value as { firmName?: string; contactPhones?: string } | null) ?? null,
        allocLinks,
      };
    });

    const { dispatch, resolvedPhone, totalOutstanding, firmHeader, allocLinks } = data;
    const firmName = firmHeader?.firmName?.trim() || "JB STONE CRUSHER";
    const firmPhones = firmHeader?.contactPhones?.trim() || "Mob.- 7002435921, 8822885116";
    const slipNo = dispatch.serialNo || dispatch.dispatchNumber;
    const dateStr = dispatch.dispatchDate.toISOString().slice(0, 10);

    const itemsTotal = dispatch.items.reduce(
      (s, i) => s.plus(i.totalLineAmount),
      new Prisma.Decimal(0)
    );
    const slipGross = itemsTotal
      .plus(dispatch.transportCharges)
      .plus(dispatch.royaltyCharges);
    const slipTotal =
      allocLinks.length > 0
        ? new Prisma.Decimal(allocLinks[0].invoice.totalAmount)
        : slipGross;
    const slipPaid =
      allocLinks.length > 0
        ? new Prisma.Decimal(allocLinks[0].invoice.paidAmount)
        : new Prisma.Decimal(0);
    const slipDue = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      slipTotal.minus(slipPaid)
    );

    const itemLines = dispatch.items
      .map(
        (i) =>
          `• ${i.material.name}: ${Number(i.dispatchedQty)} ${i.unitCode} x Rs.${Number(i.approvedRate).toLocaleString("en-IN")} = ${formatInrPlain(i.totalLineAmount)}`
      )
      .join("\n");

    const lines = [
      `*${firmName}*`,
      `Sales Slip No: *${slipNo}* (${dateStr}${dispatch.dispatchTime ? ` ${dispatch.dispatchTime}` : ""})`,
      `Customer: *${dispatch.customer.name}* | Vehicle: *${dispatch.vehicleNumber}*`,
      "",
      `*Items:*`,
      itemLines,
      `Slip Total: *${formatInrPlain(slipTotal)}*`,
      `Paid Today: ${formatInrPlain(slipPaid)} | This Slip Due: ${formatInrPlain(slipDue)}`,
      "",
      totalOutstanding.gt(0)
        ? `*TOTAL PENDING BALANCE REMINDER:* *${formatInrPlain(totalOutstanding)}*\nKindly arrange payment at your earliest convenience.`
        : `*Account Status:* Nil Balance (All Dues Cleared).`,
      "",
      `Thank you! - ${firmName} (${firmPhones})`,
    ];
    const formattedMessage = lines.join("\n");
    const fileName =
      input.fileName?.trim() ||
      `Slip_${String(slipNo).replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;

    const delivery = await deliverWhatsappDocumentOrText({
      rawPhone: resolvedPhone,
      customerName: dispatch.customer.name,
      slipOrRefNumber: String(slipNo),
      totalOutstandingRs: totalOutstanding.toFixed(2),
      fileName,
      pdfBase64: input.pdfBase64,
      formattedMessage,
    });

    if (delivery.sent) {
      await this.prisma.runInTenantTransaction(organizationId, (tx) =>
        tx.auditLog.create({
          data: {
            organizationId,
            actorId: userId,
            action: "crusher.dispatch.whatsapp_sent",
            resource: "sales_dispatches",
            resourceId: dispatch.id,
            metadata: {
              mode: delivery.mode,
              phone: delivery.waDigits,
              hasPdf: delivery.hasPdf,
              totalOutstandingRs: delivery.totalOutstandingRs,
            },
          },
        })
      );
    }

    return {
      ...delivery,
      slipNumber: String(slipNo),
    };
  }

  async updateDispatch(
    organizationId: string,
    userId: string,
    dispatchId: string,
    input: {
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      dispatchDate?: string;
      dispatchTime?: string;
      serialNo?: string;
      supplyChallanNo?: string;
      fromLocation?: string;
      vehicleNumber?: string;
      driverName?: string;
      transitDocNo?: string;
      dispatchOperatorName?: string;
      gstPercent?: string;
      remarks?: string;
      items?: Array<{
        warehouseId?: string;
        materialId: string;
        unitCode: string;
        dispatchedQty: string;
        unitRate?: string;
        lineAmount?: string;
        taxPercent?: string;
      }>;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.salesDispatch.findFirst({
        where: { id: dispatchId, organizationId },
        include: {
          items: true,
          invoiceAllocations: {
            include: { invoice: true },
          },
        },
      });
      if (!existing) throw new NotFoundException("Dispatch slip not found");

      let nextCustomerId = existing.customerId;
      if (input.customerId || input.customerName?.trim()) {
        const cust = await this.resolveOrCreateCustomerInTx(
          tx,
          organizationId,
          input.customerId,
          input.customerName,
          input.customerPhone
        );
        nextCustomerId = cust.id;
      }

      if (input.items && input.items.length > 0 && existing.status !== "CANCELLED") {
        // 1. Restore old dispatched stock back to original yards
        for (const oldItem of existing.items) {
          await this.inventory.postMovementInTx(tx, {
            organizationId,
            warehouseId: oldItem.warehouseId,
            materialId: oldItem.materialId,
            movementType: "ADJUSTMENT",
            quantityDelta: new Prisma.Decimal(oldItem.dispatchedQty).toString(),
            referenceType: "SALES_DISPATCH_EDIT_REVERT",
            referenceId: existing.id,
            createdById: userId,
          });
        }

        const matRows = await tx.material.findMany({
          where: { organizationId, id: { in: input.items.map((i) => i.materialId) } },
          select: { id: true, name: true, defaultSellingRate: true, tripSellingRate: true },
        });
        const matMap = new Map(matRows.map((m) => [m.id, m]));

        const allWhs = await tx.warehouse.findMany({
          where: { organizationId },
          select: { id: true, warehouseType: true },
        });
        const defaultWhId =
          allWhs.find((w) => w.warehouseType === "FINISHED_YARD")?.id ?? allWhs[0]?.id;

        const rawBalances = await tx.inventoryBalance.findMany({
          where: {
            organizationId,
            materialId: { in: input.items.map((i) => i.materialId) },
          },
          select: {
            warehouseId: true,
            materialId: true,
            quantityOnHand: true,
            warehouse: { select: { warehouseType: true } },
          },
        });
        const slotsByMat = new Map<
          string,
          Array<{ warehouseId: string; warehouseType: string; remaining: Prisma.Decimal }>
        >();
        for (const b of rawBalances) {
          const list = slotsByMat.get(b.materialId) ?? [];
          list.push({
            warehouseId: b.warehouseId,
            warehouseType: b.warehouse?.warehouseType ?? "",
            remaining: new Prisma.Decimal(b.quantityOnHand),
          });
          slotsByMat.set(b.materialId, list);
        }

        await tx.salesDispatchItem.deleteMany({ where: { dispatchId: existing.id } });

        const gstPct =
          input.gstPercent !== undefined ? dec(input.gstPercent) : new Prisma.Decimal(0);
        const newPrepared: Array<{
          warehouseId: string;
          materialId: string;
          unitCode: string;
          orderedQty: Prisma.Decimal | null;
          loadedQty: Prisma.Decimal;
          dispatchedQty: Prisma.Decimal;
          approvedRate: Prisma.Decimal;
          lineAmount: Prisma.Decimal;
          discountAmount: Prisma.Decimal;
          taxPercent: Prisma.Decimal;
          taxAmount: Prisma.Decimal;
          totalLineAmount: Prisma.Decimal;
        }> = [];

        for (const line of input.items) {
          const qty = dec(line.dispatchedQty);
          if (qty.lte(0)) {
            throw new BadRequestException("Dispatched quantity must be positive");
          }
          const mat = matMap.get(line.materialId);
          if (!mat) throw new NotFoundException(`Material ${line.materialId} not found`);

          const unitUpper = line.unitCode.trim().toUpperCase();
          const unitFallback =
            unitUpper === "TRIP" || unitUpper === "TRIPS"
              ? new Prisma.Decimal(mat.tripSellingRate ?? 0)
              : new Prisma.Decimal(mat.defaultSellingRate ?? 0);
          const rate = line.unitRate
            ? dec(line.unitRate).toDecimalPlaces(2)
            : line.lineAmount
            ? dec(line.lineAmount).div(qty).toDecimalPlaces(2)
            : unitFallback.toDecimalPlaces(2);
          if (rate.lte(0)) {
            throw new BadRequestException("Selling rate must be positive");
          }

          const lineAmt = line.lineAmount
            ? dec(line.lineAmount).toDecimalPlaces(2)
            : qty.mul(rate).toDecimalPlaces(2);
          const taxPct = line.taxPercent !== undefined ? dec(line.taxPercent) : gstPct;
          const taxAmt = lineAmt.mul(taxPct).div(100).toDecimalPlaces(2);
          const totalLine = lineAmt.plus(taxAmt).toDecimalPlaces(2);

          const prefWh = line.warehouseId || defaultWhId || existing.items[0]?.warehouseId;
          const slots = (slotsByMat.get(line.materialId) ?? [])
            .filter((s) => s.remaining.gt(0))
            .sort((a, b) => {
              const aPref = a.warehouseId === prefWh ? 0 : 1;
              const bPref = b.warehouseId === prefWh ? 0 : 1;
              if (aPref !== bPref) return aPref - bPref;
              return b.remaining.comparedTo(a.remaining);
            });
          const totalAvail = slots.reduce((s, x) => s.plus(x.remaining), new Prisma.Decimal(0));
          if (totalAvail.lt(qty)) {
            throw new ConflictException(
              `Insufficient stock for ${mat.name}: available ${totalAvail.toFixed(
                4
              )} across all yards, requested ${qty.toFixed(4)}`
            );
          }

          let need = qty;
          let remAmt = lineAmt;
          let remTax = taxAmt;
          let remTot = totalLine;
          const picks: Array<{ warehouseId: string; qty: Prisma.Decimal }> = [];
          for (const slot of slots) {
            if (need.lte(0)) break;
            const take = Prisma.Decimal.min(need, slot.remaining);
            if (take.lte(0)) continue;
            slot.remaining = slot.remaining.minus(take);
            need = need.minus(take);
            picks.push({ warehouseId: slot.warehouseId, qty: take });
          }

          picks.forEach((p, idx) => {
            const isLast = idx === picks.length - 1;
            const ratio = p.qty.div(qty);
            const sAmt = isLast ? remAmt : lineAmt.mul(ratio).toDecimalPlaces(2);
            const sTax = isLast ? remTax : taxAmt.mul(ratio).toDecimalPlaces(2);
            const sTot = isLast ? remTot : totalLine.mul(ratio).toDecimalPlaces(2);
            remAmt = remAmt.minus(sAmt);
            remTax = remTax.minus(sTax);
            remTot = remTot.minus(sTot);
            newPrepared.push({
              warehouseId: p.warehouseId,
              materialId: line.materialId,
              unitCode: unitUpper,
              orderedQty: null,
              loadedQty: p.qty,
              dispatchedQty: p.qty,
              approvedRate: rate,
              lineAmount: sAmt,
              discountAmount: new Prisma.Decimal(0),
              taxPercent: taxPct,
              taxAmount: sTax,
              totalLineAmount: sTot,
            });
          });
        }

        for (const item of newPrepared) {
          await tx.salesDispatchItem.create({
            data: {
              dispatchId: existing.id,
              warehouseId: item.warehouseId,
              materialId: item.materialId,
              unitCode: item.unitCode,
              orderedQty: item.orderedQty,
              loadedQty: item.loadedQty,
              dispatchedQty: item.dispatchedQty,
              approvedRate: item.approvedRate,
              lineAmount: item.lineAmount,
              discountAmount: item.discountAmount,
              taxPercent: item.taxPercent,
              taxAmount: item.taxAmount,
              totalLineAmount: item.totalLineAmount,
            },
          });

          await this.inventory.postMovementInTx(tx, {
            organizationId,
            warehouseId: item.warehouseId,
            materialId: item.materialId,
            movementType: "OUT",
            quantityDelta: item.dispatchedQty.neg().toString(),
            referenceType: "SALES_DISPATCH",
            referenceId: existing.id,
            createdById: userId,
          });
        }

        // Sync linked single-slip auto-invoice if present
        if (existing.invoiceAllocations.length === 1) {
          const inv = existing.invoiceAllocations[0].invoice;
          const subtotal = newPrepared.reduce((s, i) => s.plus(i.lineAmount), new Prisma.Decimal(0));
          const taxSum = newPrepared.reduce((s, i) => s.plus(i.taxAmount), new Prisma.Decimal(0));
          const grandTot = subtotal.plus(taxSum).plus(existing.transportCharges).plus(existing.royaltyCharges);
          const paid = new Prisma.Decimal(inv.paidAmount);
          await tx.invoiceItem.deleteMany({ where: { invoiceId: inv.id } });
          await tx.invoiceItem.createMany({
            data: newPrepared.map((np) => ({
              organizationId,
              invoiceId: inv.id,
              materialId: np.materialId,
              description: `${matMap.get(np.materialId)?.name ?? "Aggregate"} (${np.unitCode})`,
              quantity: np.dispatchedQty,
              unitCode: np.unitCode,
              unitRate: np.approvedRate,
              taxableAmount: np.lineAmount,
              discountAmount: np.discountAmount,
              taxPercent: np.taxPercent,
              taxAmount: np.taxAmount,
              lineTotal: np.totalLineAmount,
            })),
          });
          await tx.invoice.update({
            where: { id: inv.id },
            data: {
              customerId: nextCustomerId,
              subtotal,
              taxAmount: taxSum,
              totalAmount: grandTot,
              status: paid.gte(grandTot) ? "PAID" : paid.gt(0) ? "PARTIAL" : "ISSUED",
              version: { increment: 1 },
            },
          });
        }
      } else if (existing.invoiceAllocations.length === 1 && nextCustomerId !== existing.customerId) {
        await tx.invoice.update({
          where: { id: existing.invoiceAllocations[0].invoiceId },
          data: { customerId: nextCustomerId, version: { increment: 1 } },
        });
      }

      const updated = await tx.salesDispatch.update({
        where: { id: existing.id },
        data: {
          customerId: nextCustomerId,
          ...(input.dispatchDate ? { dispatchDate: new Date(input.dispatchDate) } : {}),
          ...(input.dispatchTime !== undefined ? { dispatchTime: input.dispatchTime.trim() || null } : {}),
          ...(input.serialNo !== undefined ? { serialNo: input.serialNo.trim() || null } : {}),
          ...(input.supplyChallanNo !== undefined ? { supplyChallanNo: input.supplyChallanNo.trim() || null } : {}),
          ...(input.fromLocation !== undefined ? { fromLocation: input.fromLocation.trim() || null } : {}),
          ...(input.vehicleNumber?.trim() ? { vehicleNumber: input.vehicleNumber.trim().toUpperCase() } : {}),
          ...(input.driverName !== undefined ? { driverName: input.driverName.trim() || null } : {}),
          ...(input.transitDocNo !== undefined ? { transitDocNo: input.transitDocNo.trim() || null } : {}),
          ...(input.dispatchOperatorName !== undefined ? { dispatchOperatorName: input.dispatchOperatorName.trim() || null } : {}),
          ...(input.remarks !== undefined ? { remarks: input.remarks.trim() || null } : {}),
          version: { increment: 1 },
        },
        include: {
          customer: { select: { id: true, name: true, code: true, phone: true } },
          items: { include: { material: { select: { code: true, name: true } } } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.dispatch.edited_by_owner",
          resource: "sales_dispatches",
          resourceId: existing.id,
        },
      });

      return updated;
    });
  }

  async deleteDispatch(
    organizationId: string,
    userId: string,
    dispatchId: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const dispatch = await tx.salesDispatch.findFirst({
        where: { id: dispatchId, organizationId },
        include: {
          items: true,
          invoiceAllocations: {
            include: { invoice: { include: { dispatchAllocations: true } } },
          },
        },
      });
      if (!dispatch) throw new NotFoundException("Dispatch slip not found");

      for (const alloc of dispatch.invoiceAllocations) {
        const inv = alloc.invoice;
        if (new Prisma.Decimal(inv.paidAmount).gt(0)) {
          throw new ConflictException(
            "Cannot delete slip with recorded payments; delete or reverse the customer payment first"
          );
        }
        if (inv.dispatchAllocations.length > 1) {
          throw new ConflictException(
            "Slip is part of a multi-slip consolidated invoice; cancel/delete the invoice first"
          );
        }
      }

      if (dispatch.status !== "CANCELLED") {
        for (const line of dispatch.items) {
          await this.inventory.postMovementInTx(tx, {
            organizationId,
            warehouseId: line.warehouseId,
            materialId: line.materialId,
            movementType: "ADJUSTMENT",
            quantityDelta: new Prisma.Decimal(line.dispatchedQty).toString(),
            referenceType: "SALES_DISPATCH_DELETE",
            referenceId: dispatch.id,
            createdById: userId,
          });
          if (line.orderItemId) {
            await tx.customerOrderItem.update({
              where: { id: line.orderItemId },
              data: { fulfilledQty: { decrement: line.dispatchedQty } },
            });
          }
        }
      }

      for (const alloc of dispatch.invoiceAllocations) {
        await tx.invoiceDispatchAllocation.deleteMany({ where: { invoiceId: alloc.invoiceId } });
        await tx.invoiceItem.deleteMany({ where: { invoiceId: alloc.invoiceId } });
        await tx.invoice.delete({ where: { id: alloc.invoiceId } });
      }

      await tx.salesDispatchItem.deleteMany({ where: { dispatchId: dispatch.id } });
      await tx.salesDispatch.delete({ where: { id: dispatch.id } });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.dispatch.deleted_by_owner",
          resource: "sales_dispatches",
          resourceId: dispatch.id,
          metadata: { dispatchNumber: dispatch.dispatchNumber },
        },
      });

      return { deleted: true };
    });
  }
}
