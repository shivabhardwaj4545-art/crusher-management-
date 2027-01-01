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

function dec(v: string | number | Prisma.Decimal | undefined | null): Prisma.Decimal {
  if (v === undefined || v === null || v === "") return new Prisma.Decimal(0);
  return new Prisma.Decimal(v);
}

@Injectable()
export class FuelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService
  ) {}

  async getFuelDashboard(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const todayStr = new Date().toISOString().slice(0, 10);
      const monthPrefix = todayStr.slice(0, 7);

      const [tanks, purchases, issues, returns, reconciliations, trips, logs] =
        await Promise.all([
          tx.fuelTank.findMany({
            where: { organizationId },
            include: { crusherPlant: { select: { code: true, name: true } } },
            orderBy: { code: "asc" },
          }),
          tx.fuelPurchase.findMany({
            where: { organizationId },
            include: {
              tank: { select: { code: true, name: true, fuelType: true } },
              vehicle: { select: { registrationNo: true } },
              machinery: { select: { code: true, name: true } },
            },
            orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
            take: 100,
          }),
          tx.fuelIssue.findMany({
            where: { organizationId },
            include: {
              tank: { select: { code: true, name: true, fuelType: true } },
              vehicle: {
                select: {
                  id: true,
                  registrationNo: true,
                  model: true,
                  vehicleCategory: true,
                  currentOdometer: true,
                },
              },
              machinery: { select: { id: true, code: true, name: true, category: true } },
              trip: { select: { tripNumber: true, distanceTravelled: true } },
            },
            orderBy: { issuedAt: "desc" },
            take: 300,
          }),
          tx.fuelReturn.findMany({
            where: { organizationId },
            include: { tank: { select: { code: true, name: true } } },
            orderBy: { returnedAt: "desc" },
            take: 50,
          }),
          tx.fuelReconciliation.findMany({
            where: { organizationId },
            include: { tank: { select: { code: true, name: true } } },
            orderBy: { reconcileDate: "desc" },
            take: 50,
          }),
          tx.vehicleTrip.findMany({
            where: { organizationId, status: "COMPLETED" },
            select: {
              vehicleId: true,
              vehicleNumber: true,
              distanceTravelled: true,
              fuelIssuedLitres: true,
              actualFuelConsumedLitres: true,
            },
          }),
          tx.machineryRunningLog.findMany({
            where: { organizationId },
            select: {
              machineryId: true,
              totalRunningHours: true,
              dieselIssuedLitres: true,
              actualDieselConsumed: true,
            },
          }),
        ]);

      const todayPurchases = purchases.filter(
        (p) => p.purchaseDate.toISOString().slice(0, 10) === todayStr
      );
      const monthPurchases = purchases.filter(
        (p) => p.purchaseDate.toISOString().slice(0, 7) === monthPrefix
      );
      const todayIssues = issues.filter(
        (i) => i.issuedAt.toISOString().slice(0, 10) === todayStr
      );

      const openingBalance = tanks.reduce(
        (s, t) => s.plus(t.openingBalance),
        new Prisma.Decimal(0)
      );
      const availableStock = tanks.reduce(
        (s, t) => s.plus(t.currentBalance),
        new Prisma.Decimal(0)
      );
      const purchasedToday = todayPurchases.reduce(
        (s, p) => s.plus(p.quantityLitres),
        new Prisma.Decimal(0)
      );
      const issuedToday = todayIssues.reduce(
        (s, i) => s.plus(i.quantityLitres),
        new Prisma.Decimal(0)
      );
      const returnedTotal = returns.reduce(
        (s, r) => s.plus(r.quantityLitres),
        new Prisma.Decimal(0)
      );
      const actualConsumedTotal = issues.reduce(
        (s, i) => s.plus(i.actualConsumed ?? 0),
        new Prisma.Decimal(0)
      );
      const dailySpend = todayPurchases.reduce(
        (s, p) => s.plus(p.totalCost),
        new Prisma.Decimal(0)
      );
      const monthlySpend = monthPurchases.reduce(
        (s, p) => s.plus(p.totalCost),
        new Prisma.Decimal(0)
      );

      // Vehicle-wise efficiency & consumption summary
      const vehicleMap = new Map<
        string,
        {
          vehicleNumber: string;
          issuedLitres: number;
          actualConsumedLitres: number;
          distanceKm: number;
          tripCount: number;
          costRs: number;
        }
      >();
      for (const iss of issues) {
        if (!iss.vehicle) continue;
        const key = iss.vehicle.registrationNo;
        const cur = vehicleMap.get(key) ?? {
          vehicleNumber: key,
          issuedLitres: 0,
          actualConsumedLitres: 0,
          distanceKm: 0,
          tripCount: 0,
          costRs: 0,
        };
        cur.issuedLitres += Number(iss.quantityLitres);
        cur.actualConsumedLitres += Number(iss.actualConsumed ?? 0);
        cur.costRs += Number(iss.estimatedCost);
        vehicleMap.set(key, cur);
      }
      for (const tr of trips) {
        const cur = vehicleMap.get(tr.vehicleNumber) ?? {
          vehicleNumber: tr.vehicleNumber,
          issuedLitres: 0,
          actualConsumedLitres: 0,
          distanceKm: 0,
          tripCount: 0,
          costRs: 0,
        };
        cur.distanceKm += Number(tr.distanceTravelled ?? 0);
        cur.tripCount += 1;
        vehicleMap.set(tr.vehicleNumber, cur);
      }

      const vehicleEfficiency = Array.from(vehicleMap.values()).map((v) => {
        const usedBasis = v.actualConsumedLitres > 0 ? v.actualConsumedLitres : v.issuedLitres;
        const mileageKmPerL = usedBasis > 0 && v.distanceKm > 0 ? v.distanceKm / usedBasis : null;
        return {
          ...v,
          isEstimatedMileage: v.actualConsumedLitres === 0 && v.issuedLitres > 0,
          mileageKmPerL: mileageKmPerL !== null ? Number(mileageKmPerL.toFixed(2)) : null,
          costPerTrip: v.tripCount > 0 ? Number((v.costRs / v.tripCount).toFixed(2)) : null,
          costPerKm: v.distanceKm > 0 ? Number((v.costRs / v.distanceKm).toFixed(2)) : null,
        };
      });

      // Machinery-wise consumption summary
      const machMap = new Map<
        string,
        {
          code: string;
          name: string;
          category: string;
          issuedLitres: number;
          actualConsumedLitres: number;
          runningHours: number;
        }
      >();
      for (const iss of issues) {
        if (!iss.machinery) continue;
        const cur = machMap.get(iss.machinery.id) ?? {
          code: iss.machinery.code,
          name: iss.machinery.name,
          category: iss.machinery.category,
          issuedLitres: 0,
          actualConsumedLitres: 0,
          runningHours: 0,
        };
        cur.issuedLitres += Number(iss.quantityLitres);
        cur.actualConsumedLitres += Number(iss.actualConsumed ?? 0);
        machMap.set(iss.machinery.id, cur);
      }
      for (const lg of logs) {
        const cur = machMap.get(lg.machineryId);
        if (cur) {
          cur.runningHours += Number(lg.totalRunningHours);
        }
      }
      const machineryConsumption = Array.from(machMap.values()).map((m) => {
        const basis = m.actualConsumedLitres > 0 ? m.actualConsumedLitres : m.issuedLitres;
        return {
          ...m,
          litresPerHour:
            m.runningHours > 0 ? Number((basis / m.runningHours).toFixed(2)) : null,
          isEstimatedRate: m.actualConsumedLitres === 0 && m.issuedLitres > 0,
        };
      });

      return {
        summary: {
          openingBalance: openingBalance.toFixed(2),
          purchasedToday: purchasedToday.toFixed(2),
          issuedToday: issuedToday.toFixed(2),
          returnedTotal: returnedTotal.toFixed(2),
          actualConsumedTotal: actualConsumedTotal.toFixed(2),
          availableStock: availableStock.toFixed(2),
          dailySpend: dailySpend.toFixed(2),
          monthlySpend: monthlySpend.toFixed(2),
          lowTanksCount: tanks.filter((t) =>
            new Prisma.Decimal(t.currentBalance).lte(t.minStockThreshold)
          ).length,
          abnormalIssuesCount: issues.filter((i) => i.abnormalFlag).length,
        },
        tanks,
        purchases,
        issues,
        returns,
        reconciliations,
        vehicleEfficiency,
        machineryConsumption,
      };
    });
  }

  async createTank(
    organizationId: string,
    input: {
      crusherPlantId?: string;
      code?: string;
      name: string;
      location?: string;
      fuelType?: string;
      capacityLitres?: string;
      openingBalance?: string;
      ratePerLitre?: string;
      filledAt?: string;
      supplierName?: string;
      minStockThreshold?: string;
    },
    userId?: string
  ) {
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new BadRequestException("Tank name is required");
    }
    const fuelType = (input.fuelType || "HSD_DIESEL").trim().toUpperCase();
    const opening = dec(input.openingBalance);
    const rate = dec(input.ratePerLitre);
    if (opening.lt(0)) {
      throw new BadRequestException("Quantity to refill cannot be negative");
    }
    if (rate.lt(0)) {
      throw new BadRequestException("Fuel rate cannot be negative");
    }

    const rawCap = dec(input.capacityLitres);
    const capacity = rawCap.gt(0)
      ? rawCap
      : opening.gt(10000)
      ? opening
      : new Prisma.Decimal("10000");

    if (opening.gt(capacity)) {
      throw new BadRequestException("Quantity to refill cannot exceed tank capacity");
    }

    const fillDt = input.filledAt ? new Date(input.filledAt) : new Date();
    if (Number.isNaN(fillDt.getTime())) {
      throw new BadRequestException("Invalid date & time");
    }

    const prefix = fuelType.includes("PETROL") ? "PTR" : "DSL";
    const slug = cleanName
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "")
      .slice(0, 6)
      .padEnd(3, "X");
    const code = input.code?.trim()
      ? input.code.trim().toUpperCase()
      : `${prefix}-${slug}-${Math.floor(100 + Math.random() * 899)}`;

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const exists = await tx.fuelTank.findUnique({
        where: { organizationId_code: { organizationId, code } },
        select: { id: true },
      });
      if (exists) throw new ConflictException(`Fuel tank ${code} already exists`);

      const tank = await tx.fuelTank.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          code,
          name: cleanName,
          location: input.location?.trim() || null,
          fuelType,
          capacityLitres: capacity,
          openingBalance: opening,
          currentBalance: opening,
          minStockThreshold: dec(input.minStockThreshold || "200"),
        },
      });

      if (opening.gt(0) && rate.gt(0) && userId && tx.fuelPurchase?.create) {
        const totalCost = opening.mul(rate).toDecimalPlaces(2);
        const purchaseNumber = `FP-${Date.now().toString().slice(-6)}-${Math.floor(
          10 + Math.random() * 89
        )}`;
        await tx.fuelPurchase.create({
          data: {
            organizationId,
            purchaseNumber,
            purchaseMode: "BULK_TANK",
            tankId: tank.id,
            supplierName: input.supplierName?.trim() || "Initial Tank Refill",
            fuelType,
            purchaseDate: fillDt,
            createdAt: fillDt,
            quantityLitres: opening,
            ratePerLitre: rate,
            totalCost,
            paymentStatus: "PAID",
            remarks: `Opening refill on tank ${cleanName}`,
            createdById: userId,
          },
        });
      }

      return tank;
    });
  }

  async recordFuelPurchase(
    organizationId: string,
    userId: string,
    input: {
      purchaseMode: "BULK_TANK" | "DIRECT_PUMP" | "DIRECT_VEHICLE" | "DIRECT_MACHINERY";
      tankId?: string;
      vehicleId?: string;
      machineryId?: string;
      supplierName?: string;
      fuelType?: string;
      purchaseDate?: string;
      purchasedAt?: string;
      quantityLitres: string;
      ratePerLitre: string;
      invoiceNumber?: string;
      paymentStatus?: string;
      remarks?: string;
      idempotencyKey?: string;
    }
  ) {
    const qty = dec(input.quantityLitres);
    const rate = dec(input.ratePerLitre);
    if (qty.lte(0) || rate.lte(0)) {
      throw new BadRequestException("Fuel quantity and rate must be positive");
    }
    if (input.purchaseMode === "BULK_TANK" && !input.tankId) {
      throw new BadRequestException("BULK_TANK purchase requires tankId");
    }

    const fillDt = input.purchasedAt
      ? new Date(input.purchasedAt)
      : input.purchaseDate
      ? new Date(input.purchaseDate)
      : new Date();
    if (Number.isNaN(fillDt.getTime())) {
      throw new BadRequestException("Invalid refill date & time");
    }

    const totalCost = qty.mul(rate).toDecimalPlaces(2);

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      if (input.idempotencyKey) {
        const dup = await tx.fuelPurchase.findFirst({
          where: { organizationId, idempotencyKey: input.idempotencyKey },
        });
        if (dup) return dup;
      }

      let resolvedFuelType = input.fuelType;
      if (input.tankId) {
        const tankRows = await tx.$queryRaw<
          Array<{
            id: string;
            current_balance: Prisma.Decimal;
            capacity_litres: Prisma.Decimal;
            fuel_type?: string;
          }>
        >`
          SELECT id, current_balance, capacity_litres, fuel_type
          FROM fuel_tanks
          WHERE id = ${input.tankId}::uuid
            AND organization_id = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (tankRows.length === 0) throw new NotFoundException("Fuel tank not found");
        if (!resolvedFuelType && tankRows[0].fuel_type) {
          resolvedFuelType = tankRows[0].fuel_type;
        }

        const nextBal = new Prisma.Decimal(tankRows[0].current_balance).plus(qty);
        const cap = new Prisma.Decimal(tankRows[0].capacity_litres);
        await tx.fuelTank.update({
          where: { id: input.tankId },
          data: {
            currentBalance: nextBal,
            ...(nextBal.gt(cap) ? { capacityLitres: nextBal } : {}),
            version: { increment: 1 },
          },
        });
      }

      const purchaseNumber = `FP-${Date.now().toString().slice(-6)}-${Math.floor(
        10 + Math.random() * 89
      )}`;

      const created = await tx.fuelPurchase.create({
        data: {
          organizationId,
          purchaseNumber,
          purchaseMode: input.purchaseMode,
          tankId: input.tankId || null,
          vehicleId: input.vehicleId || null,
          machineryId: input.machineryId || null,
          supplierName: input.supplierName?.trim() || "Tank Refill",
          fuelType: resolvedFuelType || "HSD_DIESEL",
          purchaseDate: fillDt,
          createdAt: fillDt,
          quantityLitres: qty,
          ratePerLitre: rate,
          totalCost,
          invoiceNumber: input.invoiceNumber?.trim() || null,
          paymentStatus: input.paymentStatus || "PAID",
          remarks: input.remarks?.trim() || null,
          idempotencyKey: input.idempotencyKey || null,
          createdById: userId,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.fuel.purchased",
          resource: "fuel_purchases",
          resourceId: created.id,
          metadata: {
            purchaseMode: created.purchaseMode,
            quantityLitres: qty.toFixed(2),
            totalCost: totalCost.toFixed(2),
          },
        },
      });

      return created;
    });
  }

  async issueFuel(
    organizationId: string,
    userId: string,
    input: {
      tankId: string;
      targetType: "VEHICLE" | "MACHINERY";
      vehicleId?: string;
      machineryId?: string;
      targetName?: string;
      tripId?: string;
      operatorOrDriver?: string;
      quantityLitres: string;
      actualConsumed?: string;
      odometerReading?: string;
      hourMeterReading?: string;
      ratePerLitreEstimate?: string;
      abnormalThresholdLitres?: string;
      issuedAt?: string;
      remarks?: string;
      idempotencyKey?: string;
    }
  ) {
    const qty = dec(input.quantityLitres);
    if (qty.lte(0)) {
      throw new BadRequestException("Issued fuel quantity must be positive");
    }
    if (
      input.targetType === "VEHICLE" &&
      !input.vehicleId &&
      !input.targetName?.trim()
    ) {
      throw new BadRequestException("VEHICLE fuel issue requires vehicleId");
    }
    if (
      input.targetType === "MACHINERY" &&
      !input.machineryId &&
      !input.targetName?.trim()
    ) {
      throw new BadRequestException(
        "MACHINERY fuel issue requires machineryId or machine name (e.g. JCB)"
      );
    }

    const result = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        if (input.idempotencyKey) {
          const dup = await tx.fuelIssue.findFirst({
            where: { organizationId, idempotencyKey: input.idempotencyKey },
          });
          if (dup) return { issue: dup, outboxIds: [] as string[], deduplicated: true };
        }

        let resolvedVehicleId = input.vehicleId || undefined;
        let resolvedMachineryId = input.machineryId || undefined;

        if (
          input.targetType === "MACHINERY" &&
          !resolvedMachineryId &&
          input.targetName?.trim() &&
          tx.machinery
        ) {
          const mName = input.targetName.trim();
          const existingM = await tx.machinery.findFirst({
            where: {
              organizationId,
              name: { equals: mName, mode: "insensitive" },
            },
            select: { id: true },
          });
          if (existingM) {
            resolvedMachineryId = existingM.id;
          } else {
            const mCode = `MCH-${mName
              .toUpperCase()
              .replace(/[^A-Z0-9]+/g, "")
              .slice(0, 5)}-${Math.floor(100 + Math.random() * 899)}`;
            const createdM = await tx.machinery.create({
              data: {
                organizationId,
                code: mCode,
                name: mName,
                category: /jcb|excavator|poclain/i.test(mName)
                  ? "EXCAVATOR"
                  : /loader/i.test(mName)
                  ? "LOADER"
                  : "HEAVY_MACHINERY",
                fuelType: "DIESEL",
              },
              select: { id: true },
            });
            resolvedMachineryId = createdM.id;
          }
        } else if (
          input.targetType === "VEHICLE" &&
          !resolvedVehicleId &&
          input.targetName?.trim() &&
          tx.vehicle
        ) {
          const reg = input.targetName.trim().toUpperCase();
          const existingV = await tx.vehicle.findFirst({
            where: {
              organizationId,
              registrationNo: { equals: reg, mode: "insensitive" },
            },
            select: { id: true },
          });
          if (existingV) {
            resolvedVehicleId = existingV.id;
          } else {
            const createdV = await tx.vehicle.create({
              data: {
                organizationId,
                registrationNo: reg,
                vehicleCategory: "TIPPER",
                model: "Standard",
                ownershipType: "COMPANY",
              },
              select: { id: true },
            });
            resolvedVehicleId = createdV.id;
          }
        }

        const tankRows = await tx.$queryRaw<
          Array<{
            id: string;
            code: string;
            name?: string;
            fuel_type?: string;
            current_balance: Prisma.Decimal;
            min_stock_threshold: Prisma.Decimal;
          }>
        >`
          SELECT id, code, name, fuel_type, current_balance, min_stock_threshold
          FROM fuel_tanks
          WHERE id = ${input.tankId}::uuid
            AND organization_id = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (tankRows.length === 0) throw new NotFoundException("Fuel tank not found");

        const currentBal = new Prisma.Decimal(tankRows[0].current_balance);
        const nextBal = currentBal.minus(qty);
        if (nextBal.isNegative()) {
          throw new ConflictException(
            `Insufficient fuel in tank ${tankRows[0].code}: available ${currentBal.toFixed(
              2
            )}L, requested ${qty.toFixed(2)}L`
          );
        }

        await tx.fuelTank.update({
          where: { id: input.tankId },
          data: { currentBalance: nextBal, version: { increment: 1 } },
        });

        const threshold = dec(input.abnormalThresholdLitres || "300");
        const abnormalFlag = qty.gt(threshold);
        let rateEst = dec(input.ratePerLitreEstimate);
        if (rateEst.lte(0) && tx.fuelPurchase?.findFirst) {
          const latestPurchase = await tx.fuelPurchase.findFirst({
            where: { organizationId, tankId: input.tankId },
            orderBy: [{ createdAt: "desc" }],
            select: { ratePerLitre: true },
          });
          if (latestPurchase) rateEst = new Prisma.Decimal(latestPurchase.ratePerLitre);
        }
        if (rateEst.lte(0)) rateEst = new Prisma.Decimal("91.50");
        const estimatedCost = qty.mul(rateEst).toDecimalPlaces(2);

        const issueNumber = `FI-${Date.now().toString().slice(-6)}-${Math.floor(
          10 + Math.random() * 89
        )}`;

        const issueDate = input.issuedAt ? new Date(input.issuedAt) : new Date();
        if (Number.isNaN(issueDate.getTime())) {
          throw new BadRequestException("Invalid issuedAt date/time");
        }

        const issue = await tx.fuelIssue.create({
          data: {
            organizationId,
            issueNumber,
            tankId: input.tankId,
            targetType: input.targetType,
            vehicleId: resolvedVehicleId || null,
            machineryId: resolvedMachineryId || null,
            tripId: input.tripId || null,
            operatorOrDriver: input.operatorOrDriver?.trim() || null,
            issuedAt: issueDate,
            quantityLitres: qty,
            actualConsumed: input.actualConsumed ? dec(input.actualConsumed) : null,
            odometerReading: input.odometerReading ? dec(input.odometerReading) : null,
            hourMeterReading: input.hourMeterReading ? dec(input.hourMeterReading) : null,
            estimatedCost,
            abnormalFlag,
            remarks: input.remarks?.trim() || null,
            idempotencyKey: input.idempotencyKey || null,
            issuedById: userId,
          },
          include: {
            tank: { select: { code: true, name: true, fuelType: true } },
            vehicle: {
              select: {
                id: true,
                registrationNo: true,
                model: true,
                vehicleCategory: true,
                currentOdometer: true,
              },
            },
            machinery: { select: { id: true, code: true, name: true, category: true } },
          },
        });

        if (
          input.targetType === "VEHICLE" &&
          resolvedVehicleId &&
          input.odometerReading &&
          tx.vehicle
        ) {
          const odo = dec(input.odometerReading);
          const veh = await tx.vehicle.findUnique({
            where: { id: resolvedVehicleId },
            select: { currentOdometer: true },
          });
          if (veh && odo.gt(veh.currentOdometer)) {
            await tx.vehicle.update({
              where: { id: resolvedVehicleId },
              data: { currentOdometer: odo },
            });
          }
        } else if (
          input.targetType === "MACHINERY" &&
          resolvedMachineryId &&
          input.hourMeterReading &&
          tx.machinery?.findUnique
        ) {
          const hmr = dec(input.hourMeterReading);
          const mach = await tx.machinery.findUnique({
            where: { id: resolvedMachineryId },
            select: { currentHourMeter: true },
          });
          if (mach && hmr.gt(mach.currentHourMeter)) {
            await tx.machinery.update({
              where: { id: resolvedMachineryId },
              data: { currentHourMeter: hmr },
            });
          }
        }

        const outboxIds: string[] = [];
        if (nextBal.lte(new Prisma.Decimal(tankRows[0].min_stock_threshold))) {
          outboxIds.push(
            await this.outbox.enqueueInTx(
              tx,
              organizationId,
              REALTIME_EVENTS.INVENTORY_LOW_STOCK,
              `org:${organizationId}`,
              { tankId: input.tankId, code: tankRows[0].code, balanceAfter: nextBal.toFixed(2) }
            )
          );
        }

        await tx.auditLog.create({
          data: {
            organizationId,
            actorId: userId,
            action: "crusher.fuel.issued",
            resource: "fuel_issues",
            resourceId: issue.id,
            metadata: {
              tankCode: tankRows[0].code,
              quantityLitres: qty.toFixed(2),
              balanceAfter: nextBal.toFixed(2),
              abnormalFlag,
            },
          },
        });

        return {
          issue,
          outboxIds,
          deduplicated: false,
          tankBalanceBefore: currentBal.toFixed(2),
          tankBalanceAfter: nextBal.toFixed(2),
        };
      }
    );

    if (!result.deduplicated && result.outboxIds.length > 0) {
      await this.outbox.publishAfterCommit(organizationId, result.outboxIds);
    }
    return {
      ...result.issue,
      tankBalanceBefore: result.tankBalanceBefore,
      tankBalanceAfter: result.tankBalanceAfter,
    };
  }

  async returnFuel(
    organizationId: string,
    userId: string,
    input: { tankId: string; quantityLitres: string; reason: string }
  ) {
    const qty = dec(input.quantityLitres);
    if (qty.lte(0)) throw new BadRequestException("Return quantity must be positive");

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const tankRows = await tx.$queryRaw<
        Array<{ id: string; current_balance: Prisma.Decimal }>
      >`
        SELECT id, current_balance
        FROM fuel_tanks
        WHERE id = ${input.tankId}::uuid
          AND organization_id = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (tankRows.length === 0) throw new NotFoundException("Fuel tank not found");

      const nextBal = new Prisma.Decimal(tankRows[0].current_balance).plus(qty);
      await tx.fuelTank.update({
        where: { id: input.tankId },
        data: { currentBalance: nextBal, version: { increment: 1 } },
      });

      return tx.fuelReturn.create({
        data: {
          organizationId,
          tankId: input.tankId,
          quantityLitres: qty,
          reason: input.reason.trim(),
          recordedById: userId,
        },
      });
    });
  }

  async reconcileTank(
    organizationId: string,
    userId: string,
    input: {
      tankId: string;
      reconcileDate: string;
      physicalLitres: string;
      reason: string;
    }
  ) {
    const physical = dec(input.physicalLitres);
    if (physical.lt(0)) {
      throw new BadRequestException("Physical fuel measurement cannot be negative");
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const tankRows = await tx.$queryRaw<
        Array<{ id: string; current_balance: Prisma.Decimal }>
      >`
        SELECT id, current_balance
        FROM fuel_tanks
        WHERE id = ${input.tankId}::uuid
          AND organization_id = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (tankRows.length === 0) throw new NotFoundException("Fuel tank not found");

      const book = new Prisma.Decimal(tankRows[0].current_balance);
      const discrepancy = physical.minus(book);

      await tx.fuelTank.update({
        where: { id: input.tankId },
        data: { currentBalance: physical, version: { increment: 1 } },
      });

      const rec = await tx.fuelReconciliation.create({
        data: {
          organizationId,
          tankId: input.tankId,
          reconcileDate: new Date(input.reconcileDate),
          bookStockLitres: book,
          physicalLitres: physical,
          discrepancyLitres: discrepancy,
          reason: input.reason.trim(),
          recordedById: userId,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.fuel.reconciled",
          resource: "fuel_reconciliations",
          resourceId: rec.id,
          metadata: {
            book: book.toFixed(2),
            physical: physical.toFixed(2),
            discrepancy: discrepancy.toFixed(2),
          },
        },
      });

      return rec;
    });
  }

  async updateTank(
    organizationId: string,
    userId: string,
    tankId: string,
    input: {
      name?: string;
      location?: string;
      fuelType?: string;
      capacityLitres?: string;
      currentBalance?: string;
      minStockThreshold?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.fuelTank.findFirst({
        where: { id: tankId, organizationId },
      });
      if (!existing) throw new NotFoundException("Fuel tank not found");

      const nextBal =
        input.currentBalance !== undefined
          ? dec(input.currentBalance)
          : new Prisma.Decimal(existing.currentBalance);
      if (nextBal.lt(0)) {
        throw new BadRequestException("Tank balance cannot be negative");
      }
      const nextCap =
        input.capacityLitres !== undefined
          ? dec(input.capacityLitres)
          : new Prisma.Decimal(existing.capacityLitres);
      if (nextCap.lt(nextBal)) {
        throw new BadRequestException("Capacity cannot be less than current balance");
      }

      const updated = await tx.fuelTank.update({
        where: { id: tankId },
        data: {
          ...(input.name?.trim() ? { name: input.name.trim() } : {}),
          ...(input.location !== undefined ? { location: input.location.trim() || null } : {}),
          ...(input.fuelType ? { fuelType: input.fuelType.trim().toUpperCase() } : {}),
          capacityLitres: nextCap,
          currentBalance: nextBal,
          ...(input.minStockThreshold !== undefined
            ? { minStockThreshold: dec(input.minStockThreshold) }
            : {}),
          version: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.fuel.tank_updated",
          resource: "fuel_tanks",
          resourceId: tankId,
        },
      });

      return updated;
    });
  }

  async deleteTank(organizationId: string, userId: string, tankId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.fuelTank.findFirst({
        where: { id: tankId, organizationId },
        include: {
          _count: { select: { issues: true, purchases: true, returns: true, reconciliations: true } },
        },
      });
      if (!existing) throw new NotFoundException("Fuel tank not found");
      if (
        existing._count.issues > 0 ||
        existing._count.purchases > 0 ||
        existing._count.returns > 0
      ) {
        throw new ConflictException(
          "Delete linked refills and fuel tickets for this tank before deleting the tank"
        );
      }

      await tx.fuelReconciliation.deleteMany({ where: { tankId, organizationId } });
      await tx.fuelTank.delete({ where: { id: tankId } });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.fuel.tank_deleted",
          resource: "fuel_tanks",
          resourceId: tankId,
        },
      });

      return { deleted: true };
    });
  }

  async updateFuelIssue(
    organizationId: string,
    userId: string,
    issueId: string,
    input: {
      quantityLitres?: string;
      operatorOrDriver?: string;
      odometerReading?: string;
      hourMeterReading?: string;
      issuedAt?: string;
      remarks?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.fuelIssue.findFirst({
        where: { id: issueId, organizationId },
      });
      if (!existing) throw new NotFoundException("Fuel ticket not found");

      const oldQty = new Prisma.Decimal(existing.quantityLitres);
      const newQty =
        input.quantityLitres !== undefined ? dec(input.quantityLitres) : oldQty;
      if (newQty.lte(0)) {
        throw new BadRequestException("Issued fuel quantity must be positive");
      }

      const qtyDiff = newQty.minus(oldQty);
      if (!qtyDiff.isZero()) {
        const tankRows = await tx.$queryRaw<
          Array<{ id: string; current_balance: Prisma.Decimal }>
        >`
          SELECT id, current_balance
          FROM fuel_tanks
          WHERE id = ${existing.tankId}::uuid
            AND organization_id = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (tankRows.length === 0) throw new NotFoundException("Fuel tank not found");
        const nextBal = new Prisma.Decimal(tankRows[0].current_balance).minus(qtyDiff);
        if (nextBal.isNegative()) {
          throw new ConflictException(
            `Insufficient fuel in tank to increase ticket quantity (short by ${nextBal
              .abs()
              .toFixed(2)} L)`
          );
        }
        await tx.fuelTank.update({
          where: { id: existing.tankId },
          data: { currentBalance: nextBal, version: { increment: 1 } },
        });
      }

      const unitEstRate = oldQty.gt(0)
        ? new Prisma.Decimal(existing.estimatedCost).div(oldQty)
        : new Prisma.Decimal("91.50");
      const nextEstCost = newQty.mul(unitEstRate).toDecimalPlaces(2);

      const updated = await tx.fuelIssue.update({
        where: { id: issueId },
        data: {
          quantityLitres: newQty,
          estimatedCost: nextEstCost,
          ...(input.operatorOrDriver !== undefined
            ? { operatorOrDriver: input.operatorOrDriver.trim() || null }
            : {}),
          ...(input.odometerReading !== undefined
            ? { odometerReading: input.odometerReading ? dec(input.odometerReading) : null }
            : {}),
          ...(input.hourMeterReading !== undefined
            ? { hourMeterReading: input.hourMeterReading ? dec(input.hourMeterReading) : null }
            : {}),
          ...(input.issuedAt ? { issuedAt: new Date(input.issuedAt) } : {}),
          ...(input.remarks !== undefined ? { remarks: input.remarks.trim() || null } : {}),
        },
        include: {
          tank: { select: { code: true, name: true, fuelType: true } },
          vehicle: {
            select: {
              id: true,
              registrationNo: true,
              model: true,
              vehicleCategory: true,
              currentOdometer: true,
            },
          },
          machinery: { select: { id: true, code: true, name: true, category: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.fuel.issue_updated",
          resource: "fuel_issues",
          resourceId: issueId,
          metadata: {
            oldQty: oldQty.toFixed(2),
            newQty: newQty.toFixed(2),
          },
        },
      });

      return updated;
    });
  }

  async deleteFuelIssue(organizationId: string, userId: string, issueId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.fuelIssue.findFirst({
        where: { id: issueId, organizationId },
      });
      if (!existing) throw new NotFoundException("Fuel ticket not found");

      const tankRows = await tx.$queryRaw<
        Array<{ id: string; current_balance: Prisma.Decimal }>
      >`
        SELECT id, current_balance
        FROM fuel_tanks
        WHERE id = ${existing.tankId}::uuid
          AND organization_id = ${organizationId}::uuid
        FOR UPDATE
      `;
      if (tankRows.length > 0) {
        const nextBal = new Prisma.Decimal(tankRows[0].current_balance).plus(
          existing.quantityLitres
        );
        await tx.fuelTank.update({
          where: { id: existing.tankId },
          data: { currentBalance: nextBal, version: { increment: 1 } },
        });
      }

      await tx.fuelIssue.delete({ where: { id: issueId } });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.fuel.issue_deleted",
          resource: "fuel_issues",
          resourceId: issueId,
          metadata: {
            issueNumber: existing.issueNumber,
            restoredLitres: new Prisma.Decimal(existing.quantityLitres).toFixed(2),
          },
        },
      });

      return { deleted: true };
    });
  }

  async updateFuelPurchase(
    organizationId: string,
    userId: string,
    purchaseId: string,
    input: {
      supplierName?: string;
      quantityLitres?: string;
      ratePerLitre?: string;
      purchaseDate?: string;
      invoiceNumber?: string;
      remarks?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.fuelPurchase.findFirst({
        where: { id: purchaseId, organizationId },
      });
      if (!existing) throw new NotFoundException("Fuel refill record not found");

      const oldQty = new Prisma.Decimal(existing.quantityLitres);
      const newQty =
        input.quantityLitres !== undefined ? dec(input.quantityLitres) : oldQty;
      const newRate =
        input.ratePerLitre !== undefined
          ? dec(input.ratePerLitre)
          : new Prisma.Decimal(existing.ratePerLitre);
      if (newQty.lte(0) || newRate.lte(0)) {
        throw new BadRequestException("Quantity and rate must be positive");
      }

      const qtyDiff = newQty.minus(oldQty);
      if (existing.tankId && !qtyDiff.isZero()) {
        const tankRows = await tx.$queryRaw<
          Array<{ id: string; current_balance: Prisma.Decimal; capacity_litres: Prisma.Decimal }>
        >`
          SELECT id, current_balance, capacity_litres
          FROM fuel_tanks
          WHERE id = ${existing.tankId}::uuid
            AND organization_id = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (tankRows.length > 0) {
          const nextBal = new Prisma.Decimal(tankRows[0].current_balance).plus(qtyDiff);
          if (nextBal.isNegative()) {
            throw new ConflictException(
              "Cannot reduce refill quantity below what was already issued from this tank"
            );
          }
          const cap = new Prisma.Decimal(tankRows[0].capacity_litres);
          await tx.fuelTank.update({
            where: { id: existing.tankId },
            data: {
              currentBalance: nextBal,
              ...(nextBal.gt(cap) ? { capacityLitres: nextBal } : {}),
              version: { increment: 1 },
            },
          });
        }
      }

      const nextTotal = newQty.mul(newRate).toDecimalPlaces(2);
      const updated = await tx.fuelPurchase.update({
        where: { id: purchaseId },
        data: {
          ...(input.supplierName !== undefined
            ? { supplierName: input.supplierName.trim() || "Tank Refill" }
            : {}),
          quantityLitres: newQty,
          ratePerLitre: newRate,
          totalCost: nextTotal,
          ...(input.purchaseDate ? { purchaseDate: new Date(input.purchaseDate) } : {}),
          ...(input.invoiceNumber !== undefined
            ? { invoiceNumber: input.invoiceNumber.trim() || null }
            : {}),
          ...(input.remarks !== undefined ? { remarks: input.remarks.trim() || null } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.fuel.purchase_updated",
          resource: "fuel_purchases",
          resourceId: purchaseId,
        },
      });

      return updated;
    });
  }

  async deleteFuelPurchase(organizationId: string, userId: string, purchaseId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.fuelPurchase.findFirst({
        where: { id: purchaseId, organizationId },
      });
      if (!existing) throw new NotFoundException("Fuel refill record not found");

      if (existing.tankId) {
        const tankRows = await tx.$queryRaw<
          Array<{ id: string; current_balance: Prisma.Decimal }>
        >`
          SELECT id, current_balance
          FROM fuel_tanks
          WHERE id = ${existing.tankId}::uuid
            AND organization_id = ${organizationId}::uuid
          FOR UPDATE
        `;
        if (tankRows.length > 0) {
          const nextBal = new Prisma.Decimal(tankRows[0].current_balance).minus(
            existing.quantityLitres
          );
          if (nextBal.isNegative()) {
            throw new ConflictException(
              "Cannot delete refill because part of this fuel has already been issued from the tank"
            );
          }
          await tx.fuelTank.update({
            where: { id: existing.tankId },
            data: { currentBalance: nextBal, version: { increment: 1 } },
          });
        }
      }

      await tx.fuelPurchase.delete({ where: { id: purchaseId } });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.fuel.purchase_deleted",
          resource: "fuel_purchases",
          resourceId: purchaseId,
        },
      });

      return { deleted: true };
    });
  }
}
