import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";
import { REALTIME_EVENTS } from "../realtime/events";
import { RedisService } from "../redis/redis.service";

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly redis: RedisService
  ) {}

  listTaxConfigs(organizationId: string) {
    return this.redis.getOrSetCache(
      RedisService.masterKey(organizationId, "tax"),
      300,
      () =>
        this.prisma.runInTenantTransaction(organizationId, (tx) =>
          tx.taxConfig.findMany({
            where: { organizationId, isActive: true },
            orderBy: { code: "asc" },
          })
        )
    );
  }

  async createTaxConfig(
    organizationId: string,
    code: string,
    name: string,
    ratePercent: string
  ) {
    const created = await this.prisma.runInTenantTransaction(
      organizationId,
      (tx) =>
        tx.taxConfig.create({
          data: {
            organizationId,
            code: code.trim().toUpperCase(),
            name,
            ratePercent: new Prisma.Decimal(ratePercent),
          },
        })
    );
    await this.redis.del(RedisService.masterKey(organizationId, "tax"));
    return created;
  }

  createInvoiceSequence(
    organizationId: string,
    code: string,
    prefix: string,
    padding: number
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.invoiceSequenceConfig.create({
        data: {
          organizationId,
          code: code.trim().toUpperCase(),
          prefix,
          padding,
        },
      })
    );
  }

  listInvoices(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.invoice.findMany({
        where: { organizationId },
        include: {
          taxConfig: { select: { code: true, ratePercent: true } },
          payments: true,
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    );
  }

  async issueInvoice(
    organizationId: string,
    userId: string,
    input: {
      sequenceCode: string;
      taxConfigId: string;
      customerName: string;
      subtotal: string;
      idempotencyKey?: string;
    }
  ) {
    const subtotal = new Prisma.Decimal(input.subtotal);
    if (subtotal.lte(0)) {
      throw new BadRequestException("Invoice subtotal must be positive");
    }

    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        if (input.idempotencyKey) {
          const existing = await tx.invoice.findFirst({
            where: { organizationId, idempotencyKey: input.idempotencyKey },
          });
          if (existing) {
            return { invoice: existing, outboxIds: [] as string[], deduplicated: true };
          }
        }

        const tax = await tx.taxConfig.findFirst({
          where: { id: input.taxConfigId, organizationId, isActive: true },
        });
        if (!tax) throw new NotFoundException("Active tax config not found");

        const seqRows = await tx.$queryRaw<
          Array<{ id: string; prefix: string; padding: number; next_number: number }>
        >`
          SELECT id, prefix, padding, next_number
          FROM invoice_sequence_configs
          WHERE organization_id = ${organizationId}::uuid
            AND code = ${input.sequenceCode.trim().toUpperCase()}
          FOR UPDATE
        `;
        if (seqRows.length === 0) {
          throw new NotFoundException("Invoice sequence config not found");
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

        const taxAmount = subtotal
          .mul(new Prisma.Decimal(tax.ratePercent))
          .div(100)
          .toDecimalPlaces(2);
        const totalAmount = subtotal.plus(taxAmount).toDecimalPlaces(2);

        const invoice = await tx.invoice.create({
          data: {
            organizationId,
            taxConfigId: tax.id,
            invoiceNumber,
            customerName: input.customerName,
            subtotal: subtotal.toDecimalPlaces(2),
            taxAmount,
            totalAmount,
            status: "ISSUED",
            idempotencyKey: input.idempotencyKey,
            issuedById: userId,
          },
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.INVOICE_ISSUED,
          `org:${organizationId}`,
          { invoiceId: invoice.id, invoiceNumber }
        );

        return { invoice, outboxIds: [evId], deduplicated: false };
      }
    );

    if (!result.deduplicated) {
      await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    }
    return result.invoice;
  }

  async recordPayment(
    organizationId: string,
    invoiceId: string,
    userId: string,
    input: {
      amount: string;
      method: string;
      referenceNo?: string;
      idempotencyKey?: string;
    }
  ) {
    const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2);
    if (amount.lte(0)) {
      throw new BadRequestException("Payment amount must be positive");
    }

    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        if (input.idempotencyKey) {
          const existing = await tx.payment.findFirst({
            where: { organizationId, idempotencyKey: input.idempotencyKey },
          });
          if (existing) {
            return { payment: existing, outboxIds: [] as string[], deduplicated: true };
          }
        }

        // Row lock invoice to prevent concurrent over-allocation
        const invRows = await tx.$queryRaw<
          Array<{ id: string; total_amount: Prisma.Decimal; paid_amount: Prisma.Decimal }>
        >`
          SELECT id, total_amount, paid_amount
          FROM invoices
          WHERE id = ${invoiceId}::uuid
            AND organization_id = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (invRows.length === 0) {
          throw new NotFoundException("Invoice not found");
        }

        const total = new Prisma.Decimal(invRows[0].total_amount);
        const paid = new Prisma.Decimal(invRows[0].paid_amount);
        const nextPaid = paid.plus(amount);

        if (nextPaid.gt(total)) {
          throw new ConflictException(
            `Payment exceeds remaining balance (${total.minus(paid).toFixed(2)})`
          );
        }

        const payment = await tx.payment.create({
          data: {
            organizationId,
            invoiceId,
            amount,
            method: input.method,
            referenceNo: input.referenceNo,
            idempotencyKey: input.idempotencyKey,
            recordedById: userId,
          },
        });

        await tx.invoice.update({
          where: { id: invoiceId },
          data: {
            paidAmount: nextPaid,
            status: nextPaid.eq(total) ? "PAID" : "PARTIAL",
            version: { increment: 1 },
          },
        });

        const evId = await this.outbox.enqueueInTx(
          tx,
          organizationId,
          REALTIME_EVENTS.PAYMENT_RECEIVED,
          `org:${organizationId}`,
          { invoiceId, paymentId: payment.id }
        );

        return { payment, outboxIds: [evId], deduplicated: false };
      }
    );

    if (!result.deduplicated) {
      await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    }
    return result.payment;
  }
}
