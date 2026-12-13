import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class ProcurementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService
  ) {}

  listPurchaseOrders(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.purchaseOrder.findMany({
        where: { organizationId },
        include: {
          vendor: { select: { code: true, name: true } },
          material: { select: { code: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  listVendors(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.vendor.findMany({
        where: { organizationId },
        orderBy: { name: "asc" },
      })
    );
  }

  createVendor(organizationId: string, code: string, name: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.vendor.create({
        data: { organizationId, code: code.trim().toUpperCase(), name },
      })
    );
  }

  createPurchaseOrder(
    organizationId: string,
    userId: string,
    input: {
      vendorId: string;
      materialId: string;
      poNumber: string;
      orderedQty: string;
      unitPrice: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.purchaseOrder.create({
        data: {
          organizationId,
          vendorId: input.vendorId,
          materialId: input.materialId,
          poNumber: input.poNumber.trim().toUpperCase(),
          orderedQty: new Prisma.Decimal(input.orderedQty),
          unitPrice: new Prisma.Decimal(input.unitPrice),
          createdById: userId,
        },
      })
    );
  }

  async receiveGoods(
    organizationId: string,
    poId: string,
    userId: string,
    input: { warehouseId: string; receivedQty: string }
  ) {
    const qty = new Prisma.Decimal(input.receivedQty);
    if (qty.lte(0)) {
      throw new BadRequestException("Received quantity must be positive");
    }

    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const po = await tx.purchaseOrder.findFirst({
          where: { id: poId, organizationId },
        });
        if (!po) throw new NotFoundException("Purchase order not found");

        const nextReceived = new Prisma.Decimal(po.receivedQty).plus(qty);
        if (nextReceived.gt(new Prisma.Decimal(po.orderedQty))) {
          throw new BadRequestException("Cannot receive more than orderedQty");
        }

        const grn = await tx.goodsReceiptNote.create({
          data: {
            organizationId,
            purchaseOrderId: po.id,
            warehouseId: input.warehouseId,
            materialId: po.materialId,
            receivedQty: qty,
            receivedById: userId,
          },
        });

        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: {
            receivedQty: nextReceived,
            status: nextReceived.eq(new Prisma.Decimal(po.orderedQty))
              ? "RECEIVED"
              : "PARTIAL",
            version: { increment: 1 },
          },
        });

        const mv = await this.inventory.postMovementInTx(tx, {
          organizationId,
          warehouseId: input.warehouseId,
          materialId: po.materialId,
          movementType: "IN",
          quantityDelta: qty,
          referenceType: "GRN",
          referenceId: grn.id,
          createdById: userId,
        });

        return { grn, outboxIds: mv.outboxIds };
      }
    );

    await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    return result.grn;
  }
}
