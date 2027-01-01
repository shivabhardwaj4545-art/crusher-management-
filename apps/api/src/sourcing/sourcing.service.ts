import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { resolveOrCreateMaterialInTx } from "../crusher-config/resolve-material.helper";
import { InventoryService } from "../inventory/inventory.service";
import { OutboxService } from "../outbox/outbox.service";
import { PrismaService } from "../prisma/prisma.service";

export interface SourcingItemInput {
  materialId?: string;
  materialName?: string;
  itemDescription?: string;
  unitCode: string;
  orderedQty: string;
  receivedQty?: string;
  rejectedQty?: string;
  unitRate: string;
  qualityRemarks?: string;
  isStockTracked?: boolean;
}

export interface CreateSourcingInput {
  crusherPlantId?: string;
  referenceNo?: string;
  sourcingMode: "SUPPLIER_DELIVERY" | "SELF_PICKUP" | "OWN_SOURCE";
  procurementType:
    | "SAND_GRAVEL"
    | "RAW_STONE"
    | "SOLING"
    | "ADDITIONAL_MATERIAL";
  supplierId?: string;
  supplierName?: string;
  sourceId?: string;
  warehouseId?: string;
  purchaseDate: string;
  deliveryDate?: string;
  sourceLocation?: string;
  vehicleId?: string;
  vehicleNumber?: string;
  vehicleOwnership?: string;
  driverName?: string;
  driverPhone?: string;
  departureAt?: string;
  arrivalAt?: string;
  startOdometer?: string;
  endOdometer?: string;
  fuelIssuedLitres?: string;
  actualFuelConsumedLitres?: string;
  grossWeight?: string;
  tareWeight?: string;
  transportIncluded?: boolean;
  transportCharges?: string;
  loadingCharges?: string;
  tollCharges?: string;
  driverExpenses?: string;
  vehicleRentalCost?: string;
  royaltyCharges?: string;
  extractionExpenses?: string;
  labourExpenses?: string;
  otherCharges?: string;
  taxAmount?: string;
  excavatorMachineryId?: string;
  excavatorHours?: string;
  loadingMachineryName?: string;
  royaltyChallanNo?: string;
  transitDocNo?: string;
  receivingEmployee?: string;
  remarks?: string;
  isNonStockExpense?: boolean;
  receiveImmediately?: boolean;
  supplierInvoiceNo?: string;
  paymentType?: "CREDIT" | "FULL" | "PARTIAL";
  paymentMethod?: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
  paidAmount?: string;
  paymentRef?: string;
  idempotencyKey?: string;
  items: SourcingItemInput[];
}

function dec(v: string | number | Prisma.Decimal | undefined | null): Prisma.Decimal {
  if (v === undefined || v === null || v === "") return new Prisma.Decimal(0);
  return new Prisma.Decimal(v);
}

@Injectable()
export class SourcingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService
  ) {}

  async getOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const todayStr = new Date().toISOString().slice(0, 10);
      const todayDate = new Date(todayStr);

      const [records, invoices, payments, returns, breakdownRecords] = await Promise.all([
        tx.sourcingRecord.findMany({
          where: { organizationId },
          include: {
            supplier: { select: { id: true, code: true, name: true } },
            source: { select: { id: true, code: true, name: true } },
            warehouse: { select: { id: true, code: true, name: true } },
            trip: {
              select: {
                id: true,
                tripNumber: true,
                vehicleNumber: true,
                distanceTravelled: true,
              },
            },
            purchaseInvoice: {
              select: {
                id: true,
                invoiceNumber: true,
                totalAmount: true,
                paidAmount: true,
                status: true,
              },
            },
            items: {
              include: {
                material: {
                  select: { id: true, code: true, name: true, unit: { select: { code: true } } },
                },
              },
            },
          },
          orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
          take: 100,
        }),
        tx.purchaseInvoice.findMany({
          where: { organizationId, status: { not: "CANCELLED" } },
          include: {
            supplier: { select: { id: true, code: true, name: true } },
          },
          orderBy: { invoiceDate: "desc" },
          take: 100,
        }),
        tx.supplierPayment.findMany({
          where: { organizationId },
          include: {
            supplier: { select: { id: true, code: true, name: true } },
          },
          orderBy: { paymentDate: "desc" },
          take: 50,
        }),
        tx.purchaseReturn.findMany({
          where: { organizationId },
          include: {
            supplier: { select: { id: true, code: true, name: true } },
            material: { select: { code: true, name: true } },
          },
          orderBy: { returnDate: "desc" },
          take: 50,
        }),
        tx.sourcingRecord.findMany({
          where: { organizationId, status: { not: "CANCELLED" } },
          select: {
            sourcingMode: true,
            status: true,
            totalAcquisitionCost: true,
            items: {
              select: {
                unitCode: true,
                orderedQty: true,
                receivedQty: true,
              },
            },
          },
        }),
      ]);

      const todayRecords = records.filter(
        (r) => r.purchaseDate.toISOString().slice(0, 10) === todayStr && r.status !== "CANCELLED"
      );
      const todayPurchaseValue = todayRecords.reduce(
        (acc, r) => acc.plus(r.totalAcquisitionCost),
        new Prisma.Decimal(0)
      );
      const todayOwnSourceQty = todayRecords
        .filter((r) => r.sourcingMode === "OWN_SOURCE" && r.status === "RECEIVED")
        .reduce(
          (acc, r) =>
            acc.plus(
              r.items.reduce((s, it) => s.plus(it.receivedQty), new Prisma.Decimal(0))
            ),
          new Prisma.Decimal(0)
        );
      const todayReceivedQty = todayRecords
        .filter((r) => r.status === "RECEIVED")
        .reduce(
          (acc, r) =>
            acc.plus(
              r.items.reduce((s, it) => s.plus(it.receivedQty), new Prisma.Decimal(0))
            ),
          new Prisma.Decimal(0)
        );

      const summarizeBucket = (
        rows: typeof breakdownRecords
      ): {
        count: number;
        totalQty: string;
        byUnit: Record<string, string>;
        totalCost: string;
      } => {
        let totalQty = new Prisma.Decimal(0);
        let totalCost = new Prisma.Decimal(0);
        const unitMap = new Map<string, Prisma.Decimal>();

        for (const r of rows) {
          totalCost = totalCost.plus(r.totalAcquisitionCost);
          for (const it of r.items) {
            const qty = new Prisma.Decimal(
              r.status === "RECEIVED" ? it.receivedQty : it.orderedQty
            );
            totalQty = totalQty.plus(qty);
            const code = (it.unitCode || "CM").trim().toUpperCase();
            unitMap.set(code, (unitMap.get(code) ?? new Prisma.Decimal(0)).plus(qty));
          }
        }

        const byUnit: Record<string, string> = {};
        for (const [k, v] of unitMap.entries()) {
          byUnit[k] = v.toFixed(2);
        }

        return {
          count: rows.length,
          totalQty: totalQty.toFixed(2),
          byUnit,
          totalCost: totalCost.toFixed(2),
        };
      };

      const ownSourceRows = breakdownRecords.filter((r) => r.sourcingMode === "OWN_SOURCE");
      const supplierDroppedRows = breakdownRecords.filter(
        (r) => r.sourcingMode === "SUPPLIER_DELIVERY"
      );
      const selfDroppedRows = breakdownRecords.filter((r) => r.sourcingMode === "SELF_PICKUP");
      const partyRows = [...supplierDroppedRows, ...selfDroppedRows];

      const outstandingPayable = invoices.reduce((acc, inv) => {
        const due = new Prisma.Decimal(inv.totalAmount)
          .minus(inv.paidAmount)
          .minus(inv.creditedAmount);
        return due.gt(0) ? acc.plus(due) : acc;
      }, new Prisma.Decimal(0));

      return {
        todayDate: todayDate.toISOString().slice(0, 10),
        summary: {
          todayRecordsCount: todayRecords.length,
          todayPurchaseValue: todayPurchaseValue.toFixed(2),
          todayReceivedQty: todayReceivedQty.toFixed(2),
          todayOwnSourceQty: todayOwnSourceQty.toFixed(2),
          totalRecords: records.length,
          openInvoicesCount: invoices.filter((i) => i.status !== "PAID").length,
          outstandingPayable: outstandingPayable.toFixed(2),
          breakdown: {
            ownSource: summarizeBucket(ownSourceRows),
            partyTotal: summarizeBucket(partyRows),
            supplierDropped: summarizeBucket(supplierDroppedRows),
            selfDropped: summarizeBucket(selfDroppedRows),
          },
        },
        records,
        invoices,
        payments,
        returns,
      };
    });
  }

  async createSourcingRecord(
    organizationId: string,
    userId: string,
    input: CreateSourcingInput
  ) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException("At least one material/item line is required");
    }

    if (input.sourcingMode === "OWN_SOURCE") {
      if (!input.sourceId) {
        throw new BadRequestException("Own source requires sourceId");
      }
      if (input.supplierId || input.supplierName?.trim() || input.supplierInvoiceNo) {
        throw new BadRequestException(
          "Own-source receipts must not reference a supplier or fictitious supplier invoice"
        );
      }
    } else if (!input.supplierId && !input.supplierName?.trim()) {
      throw new BadRequestException(
        `${input.sourcingMode} requires a supplier selection or name`
      );
    }

    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        if (input.idempotencyKey) {
          const existing = await tx.sourcingRecord.findFirst({
            where: { organizationId, idempotencyKey: input.idempotencyKey },
            include: { items: true, trip: true, purchaseInvoice: true },
          });
          if (existing) {
            return { record: existing, outboxIds: [] as string[], deduplicated: true };
          }
        }

        let resolvedSupplierId = input.supplierId || null;
        if (input.sourcingMode !== "OWN_SOURCE") {
          if (resolvedSupplierId) {
            const sup = await tx.businessParty.findFirst({
              where: { id: resolvedSupplierId, organizationId, isSupplier: true },
              select: { id: true },
            });
            if (!sup) throw new NotFoundException("Supplier not found");
          } else if (input.supplierName?.trim()) {
            const cleanName = input.supplierName.trim();
            const existingSup = await tx.businessParty.findFirst({
              where: {
                organizationId,
                name: { equals: cleanName, mode: "insensitive" },
              },
            });
            if (existingSup) {
              if (!existingSup.isSupplier || !existingSup.isActive) {
                await tx.businessParty.update({
                  where: { id: existingSup.id },
                  data: { isSupplier: true, isActive: true, version: { increment: 1 } },
                });
              }
              resolvedSupplierId = existingSup.id;
            } else {
              const supCode = `SUP-${Date.now().toString().slice(-5)}-${Math.floor(
                10 + Math.random() * 89
              )}`;
              const createdSup = await tx.businessParty.create({
                data: {
                  organizationId,
                  code: supCode,
                  name: cleanName,
                  businessName: cleanName,
                  partyCategory: "GENERAL",
                  isCustomer: false,
                  isSupplier: true,
                  isActive: true,
                },
              });
              resolvedSupplierId = createdSup.id;
            }
          }
        }

        if (input.sourceId) {
          const src = await tx.materialSource.findFirst({
            where: { id: input.sourceId, organizationId },
            select: { id: true, isActive: true },
          });
          if (!src) throw new NotFoundException("Material source not found");
          if (!src.isActive) {
            throw new BadRequestException("Material source is inactive");
          }
        }

        let grossW: Prisma.Decimal | null = null;
        let tareW: Prisma.Decimal | null = null;
        let netW: Prisma.Decimal | null = null;
        if (input.grossWeight && input.tareWeight) {
          grossW = dec(input.grossWeight);
          tareW = dec(input.tareWeight);
          netW = grossW.minus(tareW);
          if (netW.lte(0)) {
            throw new BadRequestException("Gross weight must exceed tare weight");
          }
        }

        // Compute material value and acquisition cost (resolving/creating any manually typed material)
        let materialValue = new Prisma.Decimal(0);
        const preparedItems: Array<{
          organizationId: string;
          materialId: string | null;
          itemDescription: string | null;
          unitCode: string;
          orderedQty: Prisma.Decimal;
          receivedQty: Prisma.Decimal;
          rejectedQty: Prisma.Decimal;
          unitRate: Prisma.Decimal;
          lineTotal: Prisma.Decimal;
          qualityRemarks: string | null;
          isStockTracked: boolean;
          pendingReceiveQty: Prisma.Decimal;
        }> = [];

        for (const item of input.items) {
          const ordQty = dec(item.orderedQty);
          const recQty =
            item.receivedQty !== undefined ? dec(item.receivedQty) : ordQty;
          const rejQty = dec(item.rejectedQty);
          const rate = dec(item.unitRate);
          const qtyForValue = recQty.gt(0) ? recQty : ordQty;
          const lineTotal = qtyForValue.mul(rate).toDecimalPlaces(2);
          materialValue = materialValue.plus(lineTotal);

          const isStockTracked =
            input.isNonStockExpense === true
              ? false
              : (item.isStockTracked ?? true);

          let resolvedMatId = item.materialId || null;
          let resolvedDesc = item.itemDescription?.trim() || null;
          let resolvedUnit = item.unitCode.trim().toUpperCase();

          if (!resolvedMatId && item.materialName?.trim()) {
            const mat = await resolveOrCreateMaterialInTx(
              tx,
              organizationId,
              userId,
              {
                name: item.materialName.trim(),
                unitCode: resolvedUnit,
                classification: "RAW_MATERIAL",
                canPurchase: true,
                canSell: true,
                canConsumeInProd: true,
                ...(resolvedUnit === "TRIP" || resolvedUnit === "TRIPS"
                  ? { tripPurchaseRate: rate.gt(0) ? rate.toFixed(2) : undefined }
                  : { defaultPurchaseRate: rate.gt(0) ? rate.toFixed(2) : undefined }),
              }
            );
            resolvedMatId = mat.id;
            resolvedDesc = resolvedDesc || mat.name;
            resolvedUnit = resolvedUnit || mat.unit.code;
          } else if (resolvedMatId && rate.gt(0) && tx.material?.findFirst) {
            const existingMat = await tx.material.findFirst({
              where: { id: resolvedMatId, organizationId },
              select: { id: true, defaultPurchaseRate: true, tripPurchaseRate: true },
            });
            if (existingMat) {
              const isTripUnit = resolvedUnit === "TRIP" || resolvedUnit === "TRIPS";
              if (
                isTripUnit &&
                new Prisma.Decimal(existingMat.tripPurchaseRate ?? 0).lte(0)
              ) {
                await tx.material.update({
                  where: { id: existingMat.id },
                  data: { tripPurchaseRate: rate, version: { increment: 1 } },
                });
              } else if (
                !isTripUnit &&
                new Prisma.Decimal(existingMat.defaultPurchaseRate ?? 0).lte(0)
              ) {
                await tx.material.update({
                  where: { id: existingMat.id },
                  data: { defaultPurchaseRate: rate, version: { increment: 1 } },
                });
              }
            }
          }

          if (isStockTracked && !resolvedMatId) {
            throw new BadRequestException(
              "Stock-tracked items must specify a material or materialName"
            );
          }

          preparedItems.push({
            organizationId,
            materialId: resolvedMatId,
            itemDescription: resolvedDesc,
            unitCode: resolvedUnit,
            orderedQty: ordQty,
            receivedQty: input.receiveImmediately ? recQty : new Prisma.Decimal(0),
            rejectedQty: rejQty,
            unitRate: rate,
            lineTotal,
            qualityRemarks: item.qualityRemarks?.trim() || null,
            isStockTracked,
            pendingReceiveQty: recQty,
          });
        }

        const transportChg = input.transportIncluded
          ? new Prisma.Decimal(0)
          : dec(input.transportCharges);
        const loadingChg = dec(input.loadingCharges);
        const tollChg = dec(input.tollCharges);
        const driverExp = dec(input.driverExpenses);
        const rentalCost = dec(input.vehicleRentalCost);
        const royaltyChg = dec(input.royaltyCharges);
        const extractionExp = dec(input.extractionExpenses);
        const labourExp = dec(input.labourExpenses);
        const otherChg = dec(input.otherCharges);
        const taxAmt = dec(input.taxAmount);

        const totalAcquisitionCost = materialValue
          .plus(transportChg)
          .plus(loadingChg)
          .plus(tollChg)
          .plus(driverExp)
          .plus(rentalCost)
          .plus(royaltyChg)
          .plus(extractionExp)
          .plus(labourExp)
          .plus(otherChg)
          .plus(taxAmt)
          .toDecimalPlaces(2);

        // Linked Vehicle Trip for SELF_PICKUP or OWN_SOURCE (single-entry!)
        let tripId: string | null = null;
        if (
          (input.sourcingMode === "SELF_PICKUP" ||
            input.sourcingMode === "OWN_SOURCE") &&
          input.vehicleNumber
        ) {
          const startOdo = input.startOdometer ? dec(input.startOdometer) : null;
          const endOdo = input.endOdometer ? dec(input.endOdometer) : null;
          let distance: Prisma.Decimal | null = null;
          if (startOdo !== null && endOdo !== null) {
            distance = endOdo.minus(startOdo);
            if (distance.lt(0)) {
              throw new BadRequestException(
                "Arrival odometer cannot be less than departure odometer"
              );
            }
          }

          const totalCarried = preparedItems.reduce(
            (s, i) => s.plus(i.pendingReceiveQty),
            new Prisma.Decimal(0)
          );
          const tripNumber = `TRP-${Date.now().toString().slice(-6)}-${Math.floor(
            10 + Math.random() * 89
          )}`;

          const trip = await tx.vehicleTrip.create({
            data: {
              organizationId,
              crusherPlantId: input.crusherPlantId || null,
              tripNumber,
              vehicleId: input.vehicleId || null,
              vehicleNumber: input.vehicleNumber.trim().toUpperCase(),
              vehicleOwnership: input.vehicleOwnership || "COMPANY",
              driverName: input.driverName?.trim() || null,
              driverPhone: input.driverPhone?.trim() || null,
              tripPurpose:
                input.sourcingMode === "OWN_SOURCE" ? "OWN_SOURCE" : "SELF_PICKUP",
              sourceLocation: input.sourceLocation?.trim() || null,
              destinationLocation: "Crusher Plant",
              materialId: preparedItems[0]?.materialId || null,
              quantityCarried: totalCarried,
              unitCode: preparedItems[0]?.unitCode || null,
              departureAt: input.departureAt ? new Date(input.departureAt) : null,
              arrivalAt: input.arrivalAt ? new Date(input.arrivalAt) : null,
              startOdometer: startOdo,
              endOdometer: endOdo,
              distanceTravelled: distance,
              fuelIssuedLitres: input.fuelIssuedLitres
                ? dec(input.fuelIssuedLitres)
                : null,
              actualFuelConsumedLitres: input.actualFuelConsumedLitres
                ? dec(input.actualFuelConsumedLitres)
                : null,
              loadingCharges: loadingChg,
              tollCharges: tollChg,
              driverExpenses: driverExp,
              vehicleRentalCost: rentalCost,
              otherExpenses: otherChg,
              status: input.receiveImmediately ? "COMPLETED" : "IN_TRANSIT",
              createdById: userId,
            },
          });
          tripId = trip.id;
        }

        const refNo =
          input.referenceNo?.trim().toUpperCase() ||
          `SRC-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.floor(
            100 + Math.random() * 900
          )}`;

        const record = await tx.sourcingRecord.create({
          data: {
            organizationId,
            crusherPlantId: input.crusherPlantId || null,
            referenceNo: refNo,
            sourcingMode: input.sourcingMode,
            procurementType: input.procurementType,
            supplierId: resolvedSupplierId,
            sourceId: input.sourceId || null,
            warehouseId: input.warehouseId || null,
            tripId,
            status: input.receiveImmediately ? "RECEIVED" : "ORDERED",
            isNonStockExpense: input.isNonStockExpense ?? false,
            purchaseDate: new Date(input.purchaseDate),
            deliveryDate: input.deliveryDate ? new Date(input.deliveryDate) : null,
            sourceLocation: input.sourceLocation?.trim() || null,
            vehicleNumber: input.vehicleNumber?.trim().toUpperCase() || null,
            driverName: input.driverName?.trim() || null,
            driverPhone: input.driverPhone?.trim() || null,
            grossWeight: grossW,
            tareWeight: tareW,
            netWeight: netW,
            transportIncluded: input.transportIncluded ?? false,
            transportCharges: dec(input.transportCharges),
            loadingCharges: loadingChg,
            royaltyCharges: royaltyChg,
            extractionExpenses: extractionExp,
            labourExpenses: labourExp,
            otherCharges: otherChg.plus(tollChg).plus(driverExp).plus(rentalCost),
            taxAmount: taxAmt,
            materialValue,
            totalAcquisitionCost,
            excavatorMachineryId: input.excavatorMachineryId || null,
            excavatorHours: input.excavatorHours ? dec(input.excavatorHours) : null,
            loadingMachineryName: input.loadingMachineryName?.trim() || null,
            royaltyChallanNo: input.royaltyChallanNo?.trim() || null,
            transitDocNo: input.transitDocNo?.trim() || null,
            receivingEmployee: input.receivingEmployee?.trim() || null,
            remarks: input.remarks?.trim() || null,
            idempotencyKey: input.idempotencyKey || null,
            createdById: userId,
            receivedById: input.receiveImmediately ? userId : null,
            receivedAt: input.receiveImmediately ? new Date() : null,
            items: {
              create: preparedItems.map(
                ({ pendingReceiveQty: _omit, ...itemData }) => itemData
              ),
            },
          },
          include: { items: true, trip: true },
        });

        const outboxIds: string[] = [];

        if (input.receiveImmediately) {
          const stockItems = preparedItems.filter(
            (it) => it.isStockTracked && it.materialId && it.pendingReceiveQty.gt(0)
          );
          if (stockItems.length > 0 && !input.warehouseId) {
            throw new BadRequestException(
              "warehouseId is required to receive stock-tracked materials"
            );
          }

          for (const st of stockItems) {
            const mv = await this.inventory.postMovementInTx(tx, {
              organizationId,
              warehouseId: input.warehouseId!,
              materialId: st.materialId!,
              movementType: "IN",
              quantityDelta: st.pendingReceiveQty,
              referenceType: `SOURCING_${input.sourcingMode}`,
              referenceId: record.id,
              createdById: userId,
            });
            outboxIds.push(...mv.outboxIds);
          }

          if (input.sourcingMode === "OWN_SOURCE" && input.sourceId) {
            const totalExtracted = preparedItems.reduce(
              (s, i) => s.plus(i.pendingReceiveQty),
              new Prisma.Decimal(0)
            );
            await this.incrementSourceExtractionInTx(
              tx,
              organizationId,
              input.sourceId,
              totalExtracted
            );
          }

          if (input.isNonStockExpense || preparedItems.some((i) => !i.isStockTracked)) {
            await tx.expense.create({
              data: {
                organizationId,
                category: "Additional Material / Store",
                description: `${refNo}: ${
                  preparedItems
                    .map((i) => i.itemDescription || i.unitCode)
                    .join(", ")
                }`.slice(0, 250),
                amount: totalAcquisitionCost,
                expenseDate: new Date(input.purchaseDate),
                departmentCode: "CRUSHER",
                costBucket: "OVERHEAD",
                sourceModule: "SOURCING",
                sourceRecordId: record.id,
                recordedById: userId,
              },
            });
          }

          if (
            resolvedSupplierId &&
            input.sourcingMode !== "OWN_SOURCE" &&
            !input.isNonStockExpense &&
            totalAcquisitionCost.gt(0)
          ) {
            const autoInvoiceNo =
              input.supplierInvoiceNo?.trim() || `PINV-${record.referenceNo}`;
            const createdInv = await this.createSupplierInvoiceInTx(tx, organizationId, userId, {
              supplierId: resolvedSupplierId,
              sourcingRecordId: record.id,
              invoiceNumber: autoInvoiceNo,
              invoiceDate: input.purchaseDate,
              subtotal: materialValue,
              taxAmount: taxAmt,
              otherCharges: totalAcquisitionCost.minus(materialValue).minus(taxAmt),
              totalAmount: totalAcquisitionCost,
            });

            const wantsPay =
              input.paymentType === "FULL" ||
              input.paymentType === "PARTIAL" ||
              (input.paymentType === undefined && dec(input.paidAmount).gt(0));
            if (wantsPay && tx.supplierPayment) {
              const payAmt =
                input.paymentType === "FULL"
                  ? totalAcquisitionCost
                  : dec(input.paidAmount).toDecimalPlaces(2);
              if (payAmt.lte(0)) {
                throw new BadRequestException("Part payment amount must be positive");
              }
              const allocAmt = Prisma.Decimal.min(
                payAmt,
                totalAcquisitionCost
              ).toDecimalPlaces(2);
              const invStatus = allocAmt.gte(totalAcquisitionCost) ? "PAID" : "PARTIAL";

              await tx.purchaseInvoice.update({
                where: { id: createdInv.id },
                data: {
                  paidAmount: allocAmt,
                  status: invStatus,
                  version: { increment: 1 },
                },
              });

              const paySuffix = `${Date.now().toString().slice(-6)}-${Math.floor(
                10 + Math.random() * 89
              )}`;
              await tx.supplierPayment.create({
                data: {
                  organizationId,
                  supplierId: resolvedSupplierId,
                  paymentNumber: `PAY-${paySuffix}`,
                  paymentDate: new Date(input.purchaseDate),
                  amount: payAmt,
                  allocatedAmount: allocAmt,
                  method: input.paymentMethod || "CASH",
                  referenceNo: input.paymentRef?.trim() || null,
                  remarks: `From Purchase ${record.referenceNo}`,
                  isAdvance: payAmt.gt(allocAmt),
                  recordedById: userId,
                  allocations: {
                    create: [
                      {
                        organizationId,
                        invoiceId: createdInv.id,
                        amount: allocAmt,
                      },
                    ],
                  },
                },
              });
            }
          }
        }

        await tx.auditLog.create({
          data: {
            organizationId,
            actorId: userId,
            action: "crusher.sourcing.created",
            resource: "sourcing_records",
            resourceId: record.id,
            metadata: {
              referenceNo: record.referenceNo,
              sourcingMode: record.sourcingMode,
              status: record.status,
              totalAcquisitionCost: totalAcquisitionCost.toFixed(2),
            },
          },
        });

        return { record, outboxIds, deduplicated: false };
      }
    );

    if (!result.deduplicated && result.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    }
    return result.record;
  }

  async receiveSourcingRecord(
    organizationId: string,
    sourcingId: string,
    userId: string,
    input: {
      warehouseId?: string;
      deliveryDate?: string;
      supplierInvoiceNo?: string;
      items?: Array<{ itemId: string; receivedQty: string; rejectedQty?: string }>;
    }
  ) {
    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const record = await tx.sourcingRecord.findFirst({
          where: { id: sourcingId, organizationId },
          include: { items: true, purchaseInvoice: { select: { id: true } } },
        });
        if (!record) throw new NotFoundException("Sourcing record not found");
        if (record.status === "RECEIVED") {
          throw new BadRequestException("Sourcing record is already received");
        }
        if (record.status === "CANCELLED") {
          throw new BadRequestException("Cannot receive a cancelled sourcing record");
        }

        const targetWarehouseId = input.warehouseId ?? record.warehouseId;
        const outboxIds: string[] = [];
        let totalExtracted = new Prisma.Decimal(0);

        for (const item of record.items) {
          const override = input.items?.find((i) => i.itemId === item.id);
          const recQty = override
            ? dec(override.receivedQty)
            : new Prisma.Decimal(item.orderedQty);
          const rejQty = override?.rejectedQty
            ? dec(override.rejectedQty)
            : new Prisma.Decimal(item.rejectedQty);

          await tx.sourcingRecordItem.update({
            where: { id: item.id },
            data: { receivedQty: recQty, rejectedQty: rejQty },
          });

          if (item.isStockTracked && item.materialId && recQty.gt(0)) {
            if (!targetWarehouseId) {
              throw new BadRequestException(
                "warehouseId is required to receive stock-tracked items"
              );
            }
            const mv = await this.inventory.postMovementInTx(tx, {
              organizationId,
              warehouseId: targetWarehouseId,
              materialId: item.materialId,
              movementType: "IN",
              quantityDelta: recQty,
              referenceType: `SOURCING_${record.sourcingMode}`,
              referenceId: record.id,
              createdById: userId,
            });
            outboxIds.push(...mv.outboxIds);
          }

          totalExtracted = totalExtracted.plus(recQty);
        }

        if (record.sourcingMode === "OWN_SOURCE" && record.sourceId) {
          await this.incrementSourceExtractionInTx(
            tx,
            organizationId,
            record.sourceId,
            totalExtracted
          );
        }

        if (record.tripId) {
          await tx.vehicleTrip.update({
            where: { id: record.tripId },
            data: { status: "COMPLETED", version: { increment: 1 } },
          });
        }

        const updated = await tx.sourcingRecord.update({
          where: { id: record.id },
          data: {
            warehouseId: targetWarehouseId,
            deliveryDate: input.deliveryDate ? new Date(input.deliveryDate) : new Date(),
            status: "RECEIVED",
            receivedById: userId,
            receivedAt: new Date(),
            version: { increment: 1 },
          },
          include: { items: true },
        });

        if (
          input.supplierInvoiceNo ||
          (record.sourcingMode !== "OWN_SOURCE" &&
            record.supplierId &&
            !record.isNonStockExpense &&
            !record.purchaseInvoice &&
            new Prisma.Decimal(record.totalAcquisitionCost).gt(0))
        ) {
          if (record.sourcingMode === "OWN_SOURCE" || !record.supplierId) {
            throw new BadRequestException(
              "Cannot create a supplier invoice for own-source material"
            );
          }
          const autoInvoiceNo =
            input.supplierInvoiceNo?.trim() || `PINV-${record.referenceNo}`;
          await this.createSupplierInvoiceInTx(tx, organizationId, userId, {
            supplierId: record.supplierId,
            sourcingRecordId: record.id,
            invoiceNumber: autoInvoiceNo,
            invoiceDate: new Date().toISOString().slice(0, 10),
            subtotal: new Prisma.Decimal(record.materialValue),
            taxAmount: new Prisma.Decimal(record.taxAmount),
            otherCharges: new Prisma.Decimal(record.totalAcquisitionCost)
              .minus(record.materialValue)
              .minus(record.taxAmount),
            totalAmount: new Prisma.Decimal(record.totalAcquisitionCost),
          });
        }

        await tx.auditLog.create({
          data: {
            organizationId,
            actorId: userId,
            action: "crusher.sourcing.received",
            resource: "sourcing_records",
            resourceId: record.id,
            metadata: { referenceNo: record.referenceNo },
          },
        });

        return { updated, outboxIds };
      }
    );

    if (result.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    }
    return result.updated;
  }

  async createPurchaseInvoice(
    organizationId: string,
    userId: string,
    input: {
      supplierId: string;
      sourcingRecordId?: string;
      invoiceNumber: string;
      invoiceDate: string;
      subtotal: string;
      taxAmount?: string;
      otherCharges?: string;
      notes?: string;
      idempotencyKey?: string;
    }
  ) {
    const subtotal = dec(input.subtotal).toDecimalPlaces(2);
    const taxAmount = dec(input.taxAmount).toDecimalPlaces(2);
    const otherCharges = dec(input.otherCharges).toDecimalPlaces(2);
    const totalAmount = subtotal.plus(taxAmount).plus(otherCharges).toDecimalPlaces(2);
    if (totalAmount.lte(0)) {
      throw new BadRequestException("Invoice total amount must be positive");
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (input.idempotencyKey) {
        const dup = await tx.purchaseInvoice.findFirst({
          where: { organizationId, idempotencyKey: input.idempotencyKey },
        });
        if (dup) return dup;
      }

      if (input.sourcingRecordId) {
        const src = await tx.sourcingRecord.findFirst({
          where: { id: input.sourcingRecordId, organizationId },
          select: { id: true, sourcingMode: true },
        });
        if (!src) throw new NotFoundException("Sourcing record not found");
        if (src.sourcingMode === "OWN_SOURCE") {
          throw new BadRequestException(
            "Own-source receipts cannot have a supplier invoice"
          );
        }
      }

      const invoice = await this.createSupplierInvoiceInTx(
        tx,
        organizationId,
        userId,
        {
          supplierId: input.supplierId,
          sourcingRecordId: input.sourcingRecordId,
          invoiceNumber: input.invoiceNumber,
          invoiceDate: input.invoiceDate,
          subtotal,
          taxAmount,
          otherCharges,
          totalAmount,
          notes: input.notes,
          idempotencyKey: input.idempotencyKey,
        }
      );

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.purchase_invoice.created",
          resource: "purchase_invoices",
          resourceId: invoice.id,
          metadata: {
            supplierId: input.supplierId,
            invoiceNumber: invoice.invoiceNumber,
            totalAmount: totalAmount.toFixed(2),
          },
        },
      });

      return invoice;
    });
  }

  async recordSupplierPayment(
    organizationId: string,
    userId: string,
    input: {
      supplierId: string;
      paymentDate: string;
      amount: string;
      method: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
      referenceNo?: string;
      remarks?: string;
      isAdvance?: boolean;
      idempotencyKey?: string;
      allocations?: Array<{ invoiceId: string; amount: string }>;
    }
  ) {
    const amount = dec(input.amount).toDecimalPlaces(2);
    if (amount.lte(0)) {
      throw new BadRequestException("Payment amount must be positive");
    }

    const allocations = (input.allocations ?? [])
      .map((a) => ({ invoiceId: a.invoiceId, amount: dec(a.amount).toDecimalPlaces(2) }))
      .filter((a) => a.amount.gt(0));

    const allocatedTotal = allocations.reduce(
      (s, a) => s.plus(a.amount),
      new Prisma.Decimal(0)
    );
    if (allocatedTotal.gt(amount)) {
      throw new BadRequestException(
        "Total allocated amount cannot exceed payment amount"
      );
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (input.idempotencyKey) {
        const dup = await tx.supplierPayment.findFirst({
          where: { organizationId, idempotencyKey: input.idempotencyKey },
          include: { allocations: true },
        });
        if (dup) return dup;
      }

      const supplier = await tx.businessParty.findFirst({
        where: { id: input.supplierId, organizationId, isSupplier: true },
        select: { id: true },
      });
      if (!supplier) throw new NotFoundException("Supplier not found");

      for (const alloc of allocations) {
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            total_amount: Prisma.Decimal;
            paid_amount: Prisma.Decimal;
            credited_amount: Prisma.Decimal;
            supplier_id: string;
          }>
        >`
          SELECT id, total_amount, paid_amount, credited_amount, supplier_id
          FROM purchase_invoices
          WHERE id = ${alloc.invoiceId}::uuid
            AND organization_id = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (rows.length === 0 || rows[0].supplier_id !== input.supplierId) {
          throw new NotFoundException("Purchase invoice not found for supplier");
        }

        const row = rows[0];
        const total = new Prisma.Decimal(row.total_amount);
        const alreadySettled = new Prisma.Decimal(row.paid_amount).plus(
          row.credited_amount
        );
        const remaining = total.minus(alreadySettled);

        if (alloc.amount.gt(remaining)) {
          throw new ConflictException(
            `Allocation exceeds remaining invoice payable (${remaining.toFixed(2)})`
          );
        }

        const nextPaid = new Prisma.Decimal(row.paid_amount).plus(alloc.amount);
        const nextStatus = nextPaid
          .plus(row.credited_amount)
          .gte(total)
          ? "PAID"
          : "PARTIAL";

        await tx.purchaseInvoice.update({
          where: { id: row.id },
          data: {
            paidAmount: nextPaid,
            status: nextStatus,
            version: { increment: 1 },
          },
        });
      }

      const paymentNumber = `SPAY-${Date.now().toString().slice(-6)}-${Math.floor(
        10 + Math.random() * 89
      )}`;

      const payment = await tx.supplierPayment.create({
        data: {
          organizationId,
          supplierId: input.supplierId,
          paymentNumber,
          paymentDate: new Date(input.paymentDate),
          amount,
          allocatedAmount: allocatedTotal,
          method: input.method,
          referenceNo: input.referenceNo?.trim() || null,
          remarks: input.remarks?.trim() || null,
          isAdvance: input.isAdvance ?? allocatedTotal.lt(amount),
          idempotencyKey: input.idempotencyKey || null,
          recordedById: userId,
          allocations: {
            create: allocations.map((a) => ({
              organizationId,
              invoiceId: a.invoiceId,
              amount: a.amount,
            })),
          },
        },
        include: { allocations: true },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.supplier_payment.recorded",
          resource: "supplier_payments",
          resourceId: payment.id,
          metadata: {
            supplierId: input.supplierId,
            amount: amount.toFixed(2),
            allocated: allocatedTotal.toFixed(2),
          },
        },
      });

      return payment;
    });
  }

  async createPurchaseReturn(
    organizationId: string,
    userId: string,
    input: {
      supplierId: string;
      purchaseInvoiceId?: string;
      sourcingRecordId?: string;
      returnDate: string;
      materialId?: string;
      warehouseId?: string;
      quantity?: string;
      unitRate?: string;
      creditNoteAmount: string;
      reason: string;
    }
  ) {
    const creditNoteAmount = dec(input.creditNoteAmount).toDecimalPlaces(2);
    const qty = dec(input.quantity);
    if (creditNoteAmount.lte(0)) {
      throw new BadRequestException("Credit note amount must be positive");
    }

    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        if (input.purchaseInvoiceId) {
          const rows = await tx.$queryRaw<
            Array<{
              id: string;
              total_amount: Prisma.Decimal;
              paid_amount: Prisma.Decimal;
              credited_amount: Prisma.Decimal;
            }>
          >`
            SELECT id, total_amount, paid_amount, credited_amount
            FROM purchase_invoices
            WHERE id = ${input.purchaseInvoiceId}::uuid
              AND organization_id = ${organizationId}::uuid
              AND supplier_id = ${input.supplierId}::uuid
            FOR UPDATE
          `;
          if (rows.length === 0) {
            throw new NotFoundException("Purchase invoice not found for supplier");
          }
          const inv = rows[0];
          const nextCredited = new Prisma.Decimal(inv.credited_amount).plus(
            creditNoteAmount
          );
          const settled = nextCredited.plus(inv.paid_amount);
          await tx.purchaseInvoice.update({
            where: { id: inv.id },
            data: {
              creditedAmount: nextCredited,
              status: settled.gte(inv.total_amount) ? "PAID" : "PARTIAL",
              version: { increment: 1 },
            },
          });
        }

        const returnNumber = `PRET-${Date.now().toString().slice(-6)}-${Math.floor(
          10 + Math.random() * 89
        )}`;

        const ret = await tx.purchaseReturn.create({
          data: {
            organizationId,
            supplierId: input.supplierId,
            purchaseInvoiceId: input.purchaseInvoiceId || null,
            sourcingRecordId: input.sourcingRecordId || null,
            returnNumber,
            returnDate: new Date(input.returnDate),
            materialId: input.materialId || null,
            warehouseId: input.warehouseId || null,
            quantity: qty,
            unitRate: dec(input.unitRate),
            creditNoteAmount,
            reason: input.reason.trim(),
            createdById: userId,
          },
        });

        const outboxIds: string[] = [];
        if (input.materialId && input.warehouseId && qty.gt(0)) {
          const mv = await this.inventory.postMovementInTx(tx, {
            organizationId,
            warehouseId: input.warehouseId,
            materialId: input.materialId,
            movementType: "OUT",
            quantityDelta: qty.neg(),
            referenceType: "PURCHASE_RETURN",
            referenceId: ret.id,
            createdById: userId,
          });
          outboxIds.push(...mv.outboxIds);
        }

        return { ret, outboxIds };
      }
    );

    if (result.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    }
    return result.ret;
  }

  async getSupplierLedger(organizationId: string, supplierId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const supplier = await tx.businessParty.findFirst({
        where: { id: supplierId, organizationId, isSupplier: true },
      });
      if (!supplier) throw new NotFoundException("Supplier not found");

      const [invoices, payments, returns] = await Promise.all([
        tx.purchaseInvoice.findMany({
          where: { organizationId, supplierId, status: { not: "CANCELLED" } },
          orderBy: { invoiceDate: "asc" },
        }),
        tx.supplierPayment.findMany({
          where: { organizationId, supplierId },
          include: { allocations: true },
          orderBy: { paymentDate: "asc" },
        }),
        tx.purchaseReturn.findMany({
          where: { organizationId, supplierId },
          orderBy: { returnDate: "asc" },
        }),
      ]);

      const openingBalance = new Prisma.Decimal(supplier.openingBalance);
      const totalInvoiced = invoices.reduce(
        (s, i) => s.plus(i.totalAmount),
        new Prisma.Decimal(0)
      );
      const totalPaid = payments.reduce(
        (s, p) => s.plus(p.amount),
        new Prisma.Decimal(0)
      );
      const totalAllocated = payments.reduce(
        (s, p) => s.plus(p.allocatedAmount),
        new Prisma.Decimal(0)
      );
      const totalReturns = returns.reduce(
        (s, r) => s.plus(r.creditNoteAmount),
        new Prisma.Decimal(0)
      );

      const unallocatedAdvance = totalPaid.minus(totalAllocated);
      const netOutstanding = openingBalance
        .plus(totalInvoiced)
        .minus(totalReturns)
        .minus(totalPaid);

      return {
        supplier,
        summary: {
          openingBalance: openingBalance.toFixed(2),
          totalInvoiced: totalInvoiced.toFixed(2),
          totalReturns: totalReturns.toFixed(2),
          totalPaid: totalPaid.toFixed(2),
          unallocatedAdvance: unallocatedAdvance.toFixed(2),
          netOutstanding: netOutstanding.toFixed(2),
        },
        invoices,
        payments,
        returns,
      };
    });
  }

  private async createSupplierInvoiceInTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
    params: {
      supplierId: string;
      sourcingRecordId?: string;
      invoiceNumber: string;
      invoiceDate: string;
      subtotal: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      otherCharges: Prisma.Decimal;
      totalAmount: Prisma.Decimal;
      notes?: string;
      idempotencyKey?: string;
    }
  ) {
    const cleanInvoiceNo = params.invoiceNumber.trim().toUpperCase();
    const existing = await tx.purchaseInvoice.findUnique({
      where: {
        organizationId_supplierId_invoiceNumber: {
          organizationId,
          supplierId: params.supplierId,
          invoiceNumber: cleanInvoiceNo,
        },
      },
    });
    if (existing) {
      throw new ConflictException(
        `Duplicate supplier invoice "${cleanInvoiceNo}" already exists for this supplier`
      );
    }

    return tx.purchaseInvoice.create({
      data: {
        organizationId,
        supplierId: params.supplierId,
        sourcingRecordId: params.sourcingRecordId || null,
        invoiceNumber: cleanInvoiceNo,
        invoiceDate: new Date(params.invoiceDate),
        subtotal: params.subtotal,
        taxAmount: params.taxAmount,
        otherCharges: params.otherCharges,
        totalAmount: params.totalAmount,
        notes: params.notes?.trim() || null,
        idempotencyKey: params.idempotencyKey || null,
        createdById: userId,
      },
    });
  }

  private async incrementSourceExtractionInTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    sourceId: string,
    qty: Prisma.Decimal
  ) {
    if (qty.lte(0)) return;
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        extracted_to_date: Prisma.Decimal;
        approved_limit_qty: Prisma.Decimal | null;
      }>
    >`
      SELECT id, extracted_to_date, approved_limit_qty
      FROM material_sources
      WHERE id = ${sourceId}::uuid
        AND organization_id = ${organizationId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) throw new NotFoundException("Material source not found");

    const current = new Prisma.Decimal(rows[0].extracted_to_date);
    const next = current.plus(qty);
    if (rows[0].approved_limit_qty !== null) {
      const limit = new Prisma.Decimal(rows[0].approved_limit_qty);
      if (next.gt(limit)) {
        throw new ConflictException(
          `Extraction exceeds approved source limit (${limit.toFixed(2)})`
        );
      }
    }

    await tx.materialSource.update({
      where: { id: sourceId },
      data: { extractedToDate: next, version: { increment: 1 } },
    });
  }

  async updateSourcingRecord(
    organizationId: string,
    userId: string,
    recordId: string,
    input: {
      purchaseDate?: string;
      sourcingMode?: "OWN_SOURCE" | "SELF_PICKUP" | "SUPPLIER_DELIVERY";
      supplierId?: string;
      supplierName?: string;
      sourceId?: string;
      vehicleNumber?: string;
      sourceLocation?: string;
      remarks?: string;
      materialId?: string;
      materialName?: string;
      unitCode?: string;
      quantity?: string;
      unitRate?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.sourcingRecord.findFirst({
        where: { id: recordId, organizationId },
        include: {
          items: true,
          purchaseInvoice: true,
        },
      });
      if (!existing) throw new NotFoundException("Sourcing / Purchase record not found");

      let resolvedSupplierId = existing.supplierId;
      if (input.supplierId !== undefined || input.supplierName?.trim()) {
        if (input.supplierId) {
          resolvedSupplierId = input.supplierId;
        } else if (input.supplierName?.trim()) {
          const sName = input.supplierName.trim();
          const existingSup = await tx.businessParty.findFirst({
            where: { organizationId, name: { equals: sName, mode: "insensitive" } },
            select: { id: true, isSupplier: true },
          });
          if (existingSup) {
            if (!existingSup.isSupplier) {
              await tx.businessParty.update({
                where: { id: existingSup.id },
                data: { isSupplier: true },
              });
            }
            resolvedSupplierId = existingSup.id;
          } else {
            const slug = sName.toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 8);
            const createdSup = await tx.businessParty.create({
              data: {
                organizationId,
                code: `SUP-${slug || "NEW"}-${Math.floor(100 + Math.random() * 899)}`,
                name: sName,
                isSupplier: true,
                isCustomer: false,
                partyCategory: "SUPPLIER",
              },
              select: { id: true },
            });
            resolvedSupplierId = createdSup.id;
          }
        }
      }

      let nextMaterialValue = new Prisma.Decimal(existing.materialValue);
      const firstItem = existing.items[0];
      if (
        firstItem &&
        (input.quantity !== undefined ||
          input.unitRate !== undefined ||
          input.materialId !== undefined ||
          input.materialName?.trim() ||
          input.unitCode !== undefined)
      ) {
        const oldQty = new Prisma.Decimal(
          Number(firstItem.receivedQty) > 0 ? firstItem.receivedQty : firstItem.orderedQty
        );
        const newQty = input.quantity !== undefined ? dec(input.quantity) : oldQty;
        const newRate =
          input.unitRate !== undefined
            ? dec(input.unitRate).toDecimalPlaces(2)
            : new Prisma.Decimal(firstItem.unitRate);
        if (newQty.lte(0) || newRate.lt(0)) {
          throw new BadRequestException("Quantity must be positive and rate non-negative");
        }

        let nextMaterialId = firstItem.materialId;
        let nextMatName = firstItem.itemDescription || "Material";
        const nextUnitCode = (input.unitCode || firstItem.unitCode).trim().toUpperCase();

        if (input.materialId) {
          const matRow = await tx.material.findFirst({
            where: { id: input.materialId, organizationId },
            select: { id: true, name: true },
          });
          if (!matRow) throw new NotFoundException("Material not found");
          nextMaterialId = matRow.id;
          nextMatName = matRow.name;
        } else if (input.materialName?.trim()) {
          const resolvedMat = await resolveOrCreateMaterialInTx(tx, organizationId, userId, {
            name: input.materialName.trim(),
            unitCode: nextUnitCode,
            classification: "RAW_MATERIAL",
            defaultPurchaseRate: newRate.toFixed(2),
          });
          nextMaterialId = resolvedMat.id;
          nextMatName = resolvedMat.name;
        }

        if (
          firstItem.isStockTracked &&
          existing.warehouseId &&
          existing.status === "RECEIVED"
        ) {
          if (firstItem.materialId && firstItem.materialId === nextMaterialId) {
            const delta = newQty.minus(oldQty);
            if (!delta.isZero()) {
              await this.inventory.postMovementInTx(tx, {
                organizationId,
                warehouseId: existing.warehouseId,
                materialId: firstItem.materialId,
                movementType: delta.gt(0) ? "IN" : "OUT",
                quantityDelta: delta.toString(),
                referenceType: "SOURCING_EDIT",
                referenceId: existing.id,
                createdById: userId,
              });
            }
          } else {
            if (firstItem.materialId && oldQty.gt(0)) {
              await this.inventory.postMovementInTx(tx, {
                organizationId,
                warehouseId: existing.warehouseId,
                materialId: firstItem.materialId,
                movementType: "OUT",
                quantityDelta: oldQty.neg().toString(),
                referenceType: "SOURCING_EDIT_REVERT",
                referenceId: existing.id,
                createdById: userId,
              });
            }
            if (nextMaterialId && newQty.gt(0)) {
              await this.inventory.postMovementInTx(tx, {
                organizationId,
                warehouseId: existing.warehouseId,
                materialId: nextMaterialId,
                movementType: "IN",
                quantityDelta: newQty.toString(),
                referenceType: "SOURCING_EDIT",
                referenceId: existing.id,
                createdById: userId,
              });
            }
          }
        }

        const nextSourceId = input.sourceId ?? existing.sourceId;
        if (existing.sourcingMode === "OWN_SOURCE" && existing.sourceId) {
          const oldExt = existing.items.reduce(
            (s, it) => s.plus(it.receivedQty),
            new Prisma.Decimal(0)
          );
          if (nextSourceId === existing.sourceId) {
            const extDiff = newQty.minus(oldQty);
            if (!extDiff.isZero()) {
              await tx.materialSource.update({
                where: { id: existing.sourceId },
                data: {
                  extractedToDate: { increment: extDiff },
                  version: { increment: 1 },
                },
              });
            }
          } else {
            await tx.materialSource.update({
              where: { id: existing.sourceId },
              data: {
                extractedToDate: { decrement: oldExt },
                version: { increment: 1 },
              },
            });
            if (nextSourceId) {
              await tx.materialSource.update({
                where: { id: nextSourceId },
                data: {
                  extractedToDate: { increment: newQty },
                  version: { increment: 1 },
                },
              });
            }
          }
        }

        const newLineVal = newQty.mul(newRate).toDecimalPlaces(2);
        const oldLineVal = new Prisma.Decimal(firstItem.lineTotal);
        nextMaterialValue = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          new Prisma.Decimal(existing.materialValue).minus(oldLineVal).plus(newLineVal)
        );

        await tx.sourcingRecordItem.update({
          where: { id: firstItem.id },
          data: {
            materialId: nextMaterialId,
            itemDescription: nextMatName,
            unitCode: nextUnitCode,
            orderedQty: newQty,
            receivedQty: existing.status === "RECEIVED" ? newQty : firstItem.receivedQty,
            unitRate: newRate,
            lineTotal: newLineVal,
          },
        });
      }

      const extras = new Prisma.Decimal(existing.totalAcquisitionCost).minus(
        existing.materialValue
      );
      const nextTotalCost = nextMaterialValue.plus(extras).toDecimalPlaces(2);

      const updated = await tx.sourcingRecord.update({
        where: { id: existing.id },
        data: {
          ...(input.purchaseDate ? { purchaseDate: new Date(input.purchaseDate) } : {}),
          ...(input.sourcingMode ? { sourcingMode: input.sourcingMode } : {}),
          supplierId: resolvedSupplierId,
          ...(input.sourceId !== undefined ? { sourceId: input.sourceId || null } : {}),
          ...(input.vehicleNumber !== undefined
            ? { vehicleNumber: input.vehicleNumber.trim().toUpperCase() || null }
            : {}),
          ...(input.sourceLocation !== undefined
            ? { sourceLocation: input.sourceLocation.trim() || null }
            : {}),
          ...(input.remarks !== undefined ? { remarks: input.remarks.trim() || null } : {}),
          materialValue: nextMaterialValue,
          totalAcquisitionCost: nextTotalCost,
          version: { increment: 1 },
        },
        include: {
          supplier: { select: { id: true, code: true, name: true } },
          source: { select: { id: true, code: true, name: true } },
          items: { include: { material: { select: { id: true, code: true, name: true } } } },
        },
      });

      if (existing.purchaseInvoice) {
        const inv = existing.purchaseInvoice;
        const paid = new Prisma.Decimal(inv.paidAmount);
        const credited = new Prisma.Decimal(inv.creditedAmount);
        const invTotal = nextTotalCost.gt(0) ? nextTotalCost : nextMaterialValue;
        await tx.purchaseInvoice.update({
          where: { id: inv.id },
          data: {
            ...(resolvedSupplierId ? { supplierId: resolvedSupplierId } : {}),
            subtotal: nextMaterialValue,
            totalAmount: invTotal,
            status: paid.plus(credited).gte(invTotal)
              ? "PAID"
              : paid.plus(credited).gt(0)
              ? "PARTIAL"
              : "OPEN",
            version: { increment: 1 },
          },
        });
      }

      if (existing.tripId && input.vehicleNumber !== undefined) {
        await tx.vehicleTrip.update({
          where: { id: existing.tripId },
          data: {
            vehicleNumber: input.vehicleNumber.trim().toUpperCase() || "UNKNOWN",
            version: { increment: 1 },
          },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.sourcing.edited_by_owner",
          resource: "sourcing_records",
          resourceId: existing.id,
        },
      });

      return updated;
    });
  }

  async deleteSourcingRecord(
    organizationId: string,
    userId: string,
    recordId: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.sourcingRecord.findFirst({
        where: { id: recordId, organizationId },
        include: {
          items: true,
          purchaseInvoice: true,
        },
      });
      if (!existing) throw new NotFoundException("Sourcing / Purchase record not found");

      if (
        existing.purchaseInvoice &&
        new Prisma.Decimal(existing.purchaseInvoice.paidAmount).gt(0)
      ) {
        throw new ConflictException(
          "Cannot delete purchase with recorded supplier payments; delete the supplier payment first"
        );
      }

      if (existing.warehouseId && existing.status === "RECEIVED") {
        for (const it of existing.items) {
          const recQty = new Prisma.Decimal(it.receivedQty);
          if (it.isStockTracked && it.materialId && recQty.gt(0)) {
            await this.inventory.postMovementInTx(tx, {
              organizationId,
              warehouseId: existing.warehouseId,
              materialId: it.materialId,
              movementType: "OUT",
              quantityDelta: recQty.neg().toString(),
              referenceType: "SOURCING_DELETE",
              referenceId: existing.id,
              createdById: userId,
            });
          }
        }
      }

      if (existing.sourcingMode === "OWN_SOURCE" && existing.sourceId) {
        const ext = existing.items.reduce(
          (s, it) => s.plus(it.receivedQty),
          new Prisma.Decimal(0)
        );
        if (ext.gt(0)) {
          await tx.materialSource.update({
            where: { id: existing.sourceId },
            data: {
              extractedToDate: { decrement: ext },
              version: { increment: 1 },
            },
          });
        }
      }

      if (existing.purchaseInvoice) {
        await tx.purchaseInvoice.delete({ where: { id: existing.purchaseInvoice.id } });
      }
      await tx.sourcingRecordItem.deleteMany({ where: { sourcingRecordId: existing.id } });
      await tx.sourcingRecord.delete({ where: { id: existing.id } });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.sourcing.deleted_by_owner",
          resource: "sourcing_records",
          resourceId: existing.id,
          metadata: { referenceNo: existing.referenceNo },
        },
      });

      return { deleted: true };
    });
  }

  async updateSupplierPayment(
    organizationId: string,
    userId: string,
    paymentId: string,
    input: {
      paymentDate?: string;
      amount?: string;
      method?: string;
      referenceNo?: string;
      remarks?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.supplierPayment.findFirst({
        where: { id: paymentId, organizationId },
        include: { allocations: true },
      });
      if (!existing) throw new NotFoundException("Supplier payment not found");

      const oldAmt = new Prisma.Decimal(existing.amount);
      const newAmt =
        input.amount !== undefined ? dec(input.amount).toDecimalPlaces(2) : oldAmt;
      if (newAmt.lte(0)) {
        throw new BadRequestException("Payment amount must be positive");
      }

      if (!newAmt.eq(oldAmt) && existing.allocations.length > 0) {
        const diff = newAmt.minus(oldAmt);
        const firstAlloc = existing.allocations[0];
        const nextAllocAmt = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          new Prisma.Decimal(firstAlloc.amount).plus(diff)
        );
        const allocDiff = nextAllocAmt.minus(firstAlloc.amount);
        await tx.supplierPaymentAllocation.update({
          where: { id: firstAlloc.id },
          data: { amount: nextAllocAmt },
        });
        const inv = await tx.purchaseInvoice.findUnique({
          where: { id: firstAlloc.invoiceId },
        });
        if (inv) {
          const nextPaid = Prisma.Decimal.max(
            new Prisma.Decimal(0),
            new Prisma.Decimal(inv.paidAmount).plus(allocDiff)
          );
          await tx.purchaseInvoice.update({
            where: { id: inv.id },
            data: {
              paidAmount: nextPaid,
              status: nextPaid.plus(inv.creditedAmount).gte(inv.totalAmount)
                ? "PAID"
                : nextPaid.plus(inv.creditedAmount).gt(0)
                ? "PARTIAL"
                : "OPEN",
              version: { increment: 1 },
            },
          });
        }
      }

      const updated = await tx.supplierPayment.update({
        where: { id: paymentId },
        data: {
          ...(input.paymentDate ? { paymentDate: new Date(input.paymentDate) } : {}),
          amount: newAmt,
          ...(input.method ? { method: input.method } : {}),
          ...(input.referenceNo !== undefined
            ? { referenceNo: input.referenceNo.trim() || null }
            : {}),
          ...(input.remarks !== undefined
            ? { remarks: input.remarks.trim() || null }
            : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.supplier_payment.edited_by_owner",
          resource: "supplier_payments",
          resourceId: paymentId,
        },
      });

      return updated;
    });
  }

  async deleteSupplierPayment(
    organizationId: string,
    userId: string,
    paymentId: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.supplierPayment.findFirst({
        where: { id: paymentId, organizationId },
        include: { allocations: true },
      });
      if (!existing) throw new NotFoundException("Supplier payment not found");

      for (const alloc of existing.allocations) {
        const inv = await tx.purchaseInvoice.findUnique({
          where: { id: alloc.invoiceId },
        });
        if (inv) {
          const nextPaid = Prisma.Decimal.max(
            new Prisma.Decimal(0),
            new Prisma.Decimal(inv.paidAmount).minus(alloc.amount)
          );
          await tx.purchaseInvoice.update({
            where: { id: inv.id },
            data: {
              paidAmount: nextPaid,
              status: nextPaid.plus(inv.creditedAmount).gte(inv.totalAmount)
                ? "PAID"
                : nextPaid.plus(inv.creditedAmount).gt(0)
                ? "PARTIAL"
                : "OPEN",
              version: { increment: 1 },
            },
          });
        }
      }

      await tx.supplierPaymentAllocation.deleteMany({
        where: { paymentId },
      });
      await tx.supplierPayment.delete({ where: { id: paymentId } });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.supplier_payment.deleted_by_owner",
          resource: "supplier_payments",
          resourceId: paymentId,
        },
      });

      return { deleted: true };
    });
  }
}
