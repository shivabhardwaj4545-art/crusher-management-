import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

function dec(v: string | number | Prisma.Decimal | undefined | null): Prisma.Decimal {
  if (v === undefined || v === null || v === "") return new Prisma.Decimal(0);
  return new Prisma.Decimal(v);
}

export function computeDocExpiryStatus(
  expiryDate: Date | null,
  isUnderRenewal: boolean
): "VALID" | "EXPIRING_SOON" | "EXPIRED" | "UNDER_RENEWAL" | "NO_EXPIRY" {
  if (isUnderRenewal) return "UNDER_RENEWAL";
  if (!expiryDate) return "NO_EXPIRY";
  const now = Date.now();
  const diffDays = Math.ceil((expiryDate.getTime() - now) / 86_400_000);
  if (diffDays < 0) return "EXPIRED";
  if (diffDays <= 30) return "EXPIRING_SOON";
  return "VALID";
}

@Injectable()
export class CrusherFleetService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const todayStr = new Date().toISOString().slice(0, 10);

      const [vehicles, drivers, trips, documents, machinery, runningLogs, maintenance] =
        await Promise.all([
          tx.vehicle.findMany({
            where: { organizationId },
            include: {
              assignedDriver: { select: { id: true, code: true, fullName: true, phone: true } },
              crusherPlant: { select: { code: true, name: true } },
              _count: { select: { trips: true, documents: true, maintenanceRecords: true } },
            },
            orderBy: { registrationNo: "asc" },
          }),
          tx.driver.findMany({
            where: { organizationId },
            orderBy: { fullName: "asc" },
          }),
          tx.vehicleTrip.findMany({
            where: { organizationId },
            include: {
              vehicle: { select: { id: true, registrationNo: true, ownershipType: true } },
              driver: { select: { id: true, fullName: true } },
              material: { select: { id: true, code: true, name: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 150,
          }),
          tx.vehicleDocument.findMany({
            where: { organizationId },
            include: {
              vehicle: { select: { id: true, registrationNo: true, model: true } },
            },
            orderBy: { expiryDate: "asc" },
          }),
          tx.machinery.findMany({
            where: { organizationId },
            include: {
              crusherPlant: { select: { code: true, name: true } },
              _count: { select: { runningLogs: true, maintenanceRecords: true } },
            },
            orderBy: { code: "asc" },
          }),
          tx.machineryRunningLog.findMany({
            where: { organizationId },
            include: {
              machinery: { select: { id: true, code: true, name: true, category: true } },
            },
            orderBy: [{ logDate: "desc" }, { createdAt: "desc" }],
            take: 100,
          }),
          tx.maintenanceRecord.findMany({
            where: { organizationId },
            include: {
              vehicle: { select: { registrationNo: true, model: true } },
              machinery: { select: { code: true, name: true } },
            },
            orderBy: [{ serviceDate: "desc" }, { createdAt: "desc" }],
            take: 100,
          }),
        ]);

      const todayTrips = trips.filter(
        (t) =>
          t.createdAt.toISOString().slice(0, 10) === todayStr &&
          t.status !== "CANCELLED"
      );
      const uniqueVehiclesToday = new Set(
        todayTrips.map((t) => t.vehicleNumber)
      ).size;
      const totalDistanceKm = trips.reduce(
        (s, t) => s.plus(t.distanceTravelled ?? 0),
        new Prisma.Decimal(0)
      );

      const docsWithStatus = documents.map((d) => ({
        ...d,
        computedStatus: computeDocExpiryStatus(d.expiryDate, d.isUnderRenewal),
      }));

      const todayLogs = runningLogs.filter(
        (l) => l.logDate.toISOString().slice(0, 10) === todayStr
      );
      const dgHoursToday = todayLogs
        .filter((l) => l.machinery.category === "DG_SET")
        .reduce((s, l) => s.plus(l.totalRunningHours), new Prisma.Decimal(0));
      const excavatorHoursToday = todayLogs
        .filter((l) => l.machinery.category === "EXCAVATOR")
        .reduce((s, l) => s.plus(l.totalRunningHours), new Prisma.Decimal(0));

      return {
        summary: {
          activeVehicles: vehicles.filter((v) => v.status === "ACTIVE").length,
          totalDrivers: drivers.filter((d) => d.isActive).length,
          tripsToday: todayTrips.length,
          uniqueVehiclesOperatedToday: uniqueVehiclesToday,
          totalTrips: trips.length,
          totalDistanceKm: totalDistanceKm.toFixed(2),
          expiringDocsCount: docsWithStatus.filter(
            (d) =>
              d.computedStatus === "EXPIRING_SOON" ||
              d.computedStatus === "EXPIRED"
          ).length,
          dgHoursToday: dgHoursToday.toFixed(2),
          excavatorHoursToday: excavatorHoursToday.toFixed(2),
        },
        vehicles,
        drivers,
        trips,
        documents: docsWithStatus,
        machinery,
        runningLogs,
        maintenance,
      };
    });
  }

  async getVehicleProfile(organizationId: string, vehicleId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const vehicle = await tx.vehicle.findFirst({
        where: { id: vehicleId, organizationId },
        include: {
          assignedDriver: true,
          crusherPlant: { select: { code: true, name: true } },
          rentalAgreements: true,
        },
      });
      if (!vehicle) throw new NotFoundException("Vehicle not found");

      const [trips, fuelIssues, fuelPurchases, documents, maintenance] =
        await Promise.all([
          tx.vehicleTrip.findMany({
            where: {
              organizationId,
              OR: [{ vehicleId }, { vehicleNumber: vehicle.registrationNo }],
            },
            include: {
              driver: { select: { fullName: true } },
              material: { select: { code: true, name: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 100,
          }),
          tx.fuelIssue.findMany({
            where: { organizationId, vehicleId },
            include: { tank: { select: { code: true, name: true } } },
            orderBy: { issuedAt: "desc" },
            take: 100,
          }),
          tx.fuelPurchase.findMany({
            where: { organizationId, vehicleId },
            orderBy: { purchaseDate: "desc" },
            take: 50,
          }),
          tx.vehicleDocument.findMany({
            where: { organizationId, vehicleId },
            orderBy: { expiryDate: "asc" },
          }),
          tx.maintenanceRecord.findMany({
            where: { organizationId, vehicleId },
            orderBy: { serviceDate: "desc" },
            take: 50,
          }),
        ]);

      const totalDistance = trips.reduce(
        (s, t) => s.plus(t.distanceTravelled ?? 0),
        new Prisma.Decimal(0)
      );
      const totalMaterial = trips.reduce(
        (s, t) => s.plus(t.quantityCarried ?? 0),
        new Prisma.Decimal(0)
      );
      const totalFuelLitres = fuelIssues.reduce(
        (s, f) => s.plus(f.quantityLitres),
        new Prisma.Decimal(0)
      );
      const totalMaintenanceCost = maintenance.reduce(
        (s, m) => s.plus(m.totalCost),
        new Prisma.Decimal(0)
      );

      return {
        vehicle,
        analytics: {
          totalTrips: trips.length,
          totalDistanceKm: totalDistance.toFixed(2),
          totalMaterialTransported: totalMaterial.toFixed(2),
          totalFuelIssuedLitres: totalFuelLitres.toFixed(2),
          totalMaintenanceCost: totalMaintenanceCost.toFixed(2),
          avgMileageKmPerL: totalFuelLitres.gt(0)
            ? totalDistance.div(totalFuelLitres).toFixed(2)
            : null,
        },
        trips,
        fuelIssues,
        fuelPurchases,
        documents: documents.map((d) => ({
          ...d,
          computedStatus: computeDocExpiryStatus(d.expiryDate, d.isUnderRenewal),
        })),
        maintenance,
      };
    });
  }

  async createVehicle(
    organizationId: string,
    input: {
      crusherPlantId?: string;
      registrationNo: string;
      vehicleCategory?: string;
      make?: string;
      model: string;
      manufacturingYear?: number;
      ownershipType?: string;
      ownerName?: string;
      ownerContact?: string;
      assignedDriverId?: string;
      loadCapacity?: string;
      capacityUnitCode?: string;
      fuelType?: string;
      currentOdometer?: string;
      gpsDeviceRef?: string;
    }
  ) {
    const regNo = input.registrationNo.trim().toUpperCase();
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const exists = await tx.vehicle.findUnique({
        where: { organizationId_registrationNo: { organizationId, registrationNo: regNo } },
        select: { id: true },
      });
      if (exists) throw new ConflictException(`Vehicle ${regNo} already exists`);

      return tx.vehicle.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          registrationNo: regNo,
          vehicleCategory: input.vehicleCategory || "TIPPER",
          make: input.make?.trim() || null,
          model: input.model.trim(),
          manufacturingYear: input.manufacturingYear ?? null,
          ownershipType: input.ownershipType || "COMPANY",
          ownerName: input.ownerName?.trim() || null,
          ownerContact: input.ownerContact?.trim() || null,
          assignedDriverId: input.assignedDriverId || null,
          loadCapacity: input.loadCapacity ? dec(input.loadCapacity) : null,
          capacityUnitCode: input.capacityUnitCode?.trim().toUpperCase() || null,
          fuelType: input.fuelType || "DIESEL",
          currentOdometer: dec(input.currentOdometer),
          gpsDeviceRef: input.gpsDeviceRef?.trim() || null,
        },
      });
    });
  }

  async createDriver(
    organizationId: string,
    input: {
      code: string;
      fullName: string;
      phone?: string;
      licenseNumber?: string;
      licenseExpiry?: string;
      salaryType?: string;
    }
  ) {
    const code = input.code.trim().toUpperCase();
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const exists = await tx.driver.findUnique({
        where: { organizationId_code: { organizationId, code } },
        select: { id: true },
      });
      if (exists) throw new ConflictException(`Driver code ${code} already exists`);

      return tx.driver.create({
        data: {
          organizationId,
          code,
          fullName: input.fullName.trim(),
          phone: input.phone?.trim() || null,
          licenseNumber: input.licenseNumber?.trim() || null,
          licenseExpiry: input.licenseExpiry ? new Date(input.licenseExpiry) : null,
          salaryType: input.salaryType || "MONTHLY",
        },
      });
    });
  }

  async createTrip(
    organizationId: string,
    userId: string,
    input: {
      crusherPlantId?: string;
      vehicleId?: string;
      vehicleNumber?: string;
      driverId?: string;
      driverName?: string;
      tripPurpose: string;
      sourceLocation?: string;
      destinationLocation?: string;
      materialId?: string;
      quantityCarried?: string;
      unitCode?: string;
      startOdometer?: string;
      endOdometer?: string;
      fuelIssuedLitres?: string;
      loadingCharges?: string;
      unloadingCharges?: string;
      tollCharges?: string;
      driverExpenses?: string;
      vehicleRentalCost?: string;
      otherExpenses?: string;
      status?: string;
      remarks?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      let regNo = input.vehicleNumber?.trim().toUpperCase() || "";
      let ownership = "COMPANY";
      if (input.vehicleId) {
        const veh = await tx.vehicle.findFirst({
          where: { id: input.vehicleId, organizationId },
        });
        if (!veh) throw new NotFoundException("Vehicle not found");
        regNo = veh.registrationNo;
        ownership = veh.ownershipType;
      }
      if (!regNo) throw new BadRequestException("Vehicle or registration number is required");

      let driverName = input.driverName?.trim() || null;
      if (input.driverId && !driverName) {
        const drv = await tx.driver.findFirst({
          where: { id: input.driverId, organizationId },
          select: { fullName: true },
        });
        if (drv) driverName = drv.fullName;
      }

      const startOdo = input.startOdometer ? dec(input.startOdometer) : null;
      const endOdo = input.endOdometer ? dec(input.endOdometer) : null;
      let dist: Prisma.Decimal | null = null;
      if (startOdo !== null && endOdo !== null) {
        dist = endOdo.minus(startOdo);
        if (dist.lt(0)) {
          throw new BadRequestException("Ending odometer cannot be less than starting odometer");
        }
      }

      const tripNumber = `TRP-${Date.now().toString().slice(-6)}-${Math.floor(
        10 + Math.random() * 89
      )}`;

      const trip = await tx.vehicleTrip.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          tripNumber,
          vehicleId: input.vehicleId || null,
          driverId: input.driverId || null,
          vehicleNumber: regNo,
          vehicleOwnership: ownership,
          driverName,
          tripPurpose: input.tripPurpose,
          sourceLocation: input.sourceLocation?.trim() || null,
          destinationLocation: input.destinationLocation?.trim() || null,
          materialId: input.materialId || null,
          quantityCarried: input.quantityCarried ? dec(input.quantityCarried) : null,
          unitCode: input.unitCode?.trim().toUpperCase() || null,
          startOdometer: startOdo,
          endOdometer: endOdo,
          distanceTravelled: dist,
          fuelIssuedLitres: input.fuelIssuedLitres ? dec(input.fuelIssuedLitres) : null,
          loadingCharges: dec(input.loadingCharges),
          unloadingCharges: dec(input.unloadingCharges),
          tollCharges: dec(input.tollCharges),
          driverExpenses: dec(input.driverExpenses),
          vehicleRentalCost: dec(input.vehicleRentalCost),
          otherExpenses: dec(input.otherExpenses),
          status: input.status || "PLANNED",
          remarks: input.remarks?.trim() || null,
          createdById: userId,
        },
      });

      if (input.vehicleId && endOdo !== null) {
        await tx.vehicle.update({
          where: { id: input.vehicleId },
          data: { currentOdometer: endOdo, version: { increment: 1 } },
        });
      }

      return trip;
    });
  }

  async transitionTrip(
    organizationId: string,
    userId: string,
    tripId: string,
    input: {
      status: string;
      endOdometer?: string;
      actualFuelConsumedLitres?: string;
      cancelReason?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const trip = await tx.vehicleTrip.findFirst({
        where: { id: tripId, organizationId },
      });
      if (!trip) throw new NotFoundException("Trip not found");
      if (trip.status === "COMPLETED") {
        throw new BadRequestException("Completed trips cannot be modified");
      }
      if (
        (input.status === "CANCELLED" || input.status === "INTERRUPTED") &&
        !input.cancelReason?.trim()
      ) {
        throw new BadRequestException("Reason is required to cancel or interrupt a trip");
      }

      const endOdo = input.endOdometer ? dec(input.endOdometer) : trip.endOdometer;
      let dist = trip.distanceTravelled;
      if (trip.startOdometer !== null && endOdo !== null) {
        dist = new Prisma.Decimal(endOdo).minus(trip.startOdometer);
        if (dist.lt(0)) {
          throw new BadRequestException("Ending odometer cannot be less than starting odometer");
        }
      }

      const updated = await tx.vehicleTrip.update({
        where: { id: trip.id },
        data: {
          status: input.status,
          endOdometer: endOdo,
          distanceTravelled: dist,
          actualFuelConsumedLitres: input.actualFuelConsumedLitres
            ? dec(input.actualFuelConsumedLitres)
            : trip.actualFuelConsumedLitres,
          cancelReason: input.cancelReason?.trim() || trip.cancelReason,
          arrivalAt:
            input.status === "ARRIVED" || input.status === "COMPLETED"
              ? new Date()
              : trip.arrivalAt,
          version: { increment: 1 },
        },
      });

      if (trip.vehicleId && endOdo !== null) {
        await tx.vehicle.update({
          where: { id: trip.vehicleId },
          data: { currentOdometer: endOdo, version: { increment: 1 } },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId: userId,
          action: "crusher.trip.transitioned",
          resource: "vehicle_trips",
          resourceId: trip.id,
          metadata: { from: trip.status, to: input.status },
        },
      });

      return updated;
    });
  }

  async addVehicleDocument(
    organizationId: string,
    input: {
      vehicleId: string;
      docType: string;
      documentNumber: string;
      issuingAuthority?: string;
      issueDate?: string;
      expiryDate?: string;
      renewalCost?: string;
      remarks?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const veh = await tx.vehicle.findFirst({
        where: { id: input.vehicleId, organizationId },
        select: { id: true },
      });
      if (!veh) throw new NotFoundException("Vehicle not found");

      const doc = await tx.vehicleDocument.create({
        data: {
          organizationId,
          vehicleId: input.vehicleId,
          docType: input.docType,
          documentNumber: input.documentNumber.trim().toUpperCase(),
          issuingAuthority: input.issuingAuthority?.trim() || null,
          issueDate: input.issueDate ? new Date(input.issueDate) : null,
          expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
          renewalCost: dec(input.renewalCost),
          remarks: input.remarks?.trim() || null,
        },
      });

      if (input.expiryDate) {
        await tx.vehicle.update({
          where: { id: input.vehicleId },
          data: { documentExpiryDate: new Date(input.expiryDate) },
        });
      }

      return doc;
    });
  }

  async renewVehicleDocument(
    organizationId: string,
    userId: string,
    docId: string,
    input: {
      documentNumber: string;
      renewalDate: string;
      expiryDate?: string;
      renewalCost: string;
    }
  ) {
    const cost = dec(input.renewalCost).toDecimalPlaces(2);
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.vehicleDocument.findFirst({
        where: { id: docId, organizationId },
        include: { vehicle: { select: { registrationNo: true } } },
      });
      if (!existing) throw new NotFoundException("Vehicle document not found");

      const updated = await tx.vehicleDocument.update({
        where: { id: docId },
        data: {
          documentNumber: input.documentNumber.trim().toUpperCase(),
          renewalDate: new Date(input.renewalDate),
          expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
          renewalCost: cost,
          isUnderRenewal: false,
          version: { increment: 1 },
        },
      });

      if (cost.gt(0)) {
        await tx.expense.upsert({
          where: {
            organizationId_sourceModule_sourceRecordId: {
              organizationId,
              sourceModule: "VEHICLE_DOC_RENEWAL",
              sourceRecordId: `${docId}-${input.renewalDate}`,
            },
          },
          update: { amount: cost },
          create: {
            organizationId,
            category: "Renewal Charges",
            description: `${existing.docType} renewal for ${existing.vehicle.registrationNo}`,
            amount: cost,
            expenseDate: new Date(input.renewalDate),
            departmentCode: "CRUSHER",
            costBucket: "OVERHEAD",
            sourceModule: "VEHICLE_DOC_RENEWAL",
            sourceRecordId: `${docId}-${input.renewalDate}`,
            recordedById: userId,
          },
        });
      }

      return updated;
    });
  }

  async createMachinery(
    organizationId: string,
    input: {
      crusherPlantId?: string;
      code: string;
      name: string;
      category: string;
      manufacturer?: string;
      model?: string;
      serialNumber?: string;
      assignedLocation?: string;
      assignedOperator?: string;
      currentHourMeter?: string;
      nextMaintenanceAt?: string;
    }
  ) {
    const code = input.code.trim().toUpperCase();
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const exists = await tx.machinery.findUnique({
        where: { organizationId_code: { organizationId, code } },
        select: { id: true },
      });
      if (exists) throw new ConflictException(`Machinery ${code} already exists`);

      return tx.machinery.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          code,
          name: input.name.trim(),
          category: input.category,
          manufacturer: input.manufacturer?.trim() || null,
          model: input.model?.trim() || null,
          serialNumber: input.serialNumber?.trim() || null,
          assignedLocation: input.assignedLocation?.trim() || null,
          assignedOperator: input.assignedOperator?.trim() || null,
          currentHourMeter: dec(input.currentHourMeter),
          nextMaintenanceAt: input.nextMaintenanceAt
            ? new Date(input.nextMaintenanceAt)
            : null,
        },
      });
    });
  }

  async logMachineryRunning(
    organizationId: string,
    userId: string,
    input: {
      machineryId: string;
      logDate: string;
      shift?: string;
      operatorName?: string;
      startHourMeter?: string;
      endHourMeter?: string;
      totalRunningHours?: string;
      idleHours?: string;
      dieselIssuedLitres?: string;
      actualDieselConsumed?: string;
      electricityGeneratedKwh?: string;
      reasonForOperation?: string;
      sourceLocation?: string;
      materialHandled?: string;
      vehiclesLoadedCount?: number;
      downtimeMinutes?: number;
      breakdownReason?: string;
      remarks?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const mach = await tx.machinery.findFirst({
        where: { id: input.machineryId, organizationId },
      });
      if (!mach) throw new NotFoundException("Machinery not found");

      let runningHours = dec(input.totalRunningHours);
      const startHm = input.startHourMeter ? dec(input.startHourMeter) : null;
      const endHm = input.endHourMeter ? dec(input.endHourMeter) : null;

      if (startHm !== null && endHm !== null) {
        const diff = endHm.minus(startHm);
        if (diff.lt(0)) {
          throw new BadRequestException(
            "Ending hour meter cannot be less than starting hour meter"
          );
        }
        runningHours = diff;
      } else if (runningHours.lte(0)) {
        throw new BadRequestException(
          "Provide hour meter readings or positive running hours"
        );
      }

      const log = await tx.machineryRunningLog.create({
        data: {
          organizationId,
          machineryId: mach.id,
          logDate: new Date(input.logDate),
          shift: input.shift || "DAY",
          operatorName: input.operatorName?.trim() || null,
          startHourMeter: startHm,
          endHourMeter: endHm,
          totalRunningHours: runningHours,
          idleHours: dec(input.idleHours),
          dieselIssuedLitres: dec(input.dieselIssuedLitres),
          actualDieselConsumed: input.actualDieselConsumed
            ? dec(input.actualDieselConsumed)
            : null,
          electricityGeneratedKwh: input.electricityGeneratedKwh
            ? dec(input.electricityGeneratedKwh)
            : null,
          reasonForOperation: input.reasonForOperation?.trim() || null,
          sourceLocation: input.sourceLocation?.trim() || null,
          materialHandled: input.materialHandled?.trim() || null,
          vehiclesLoadedCount: input.vehiclesLoadedCount ?? null,
          downtimeMinutes: input.downtimeMinutes ?? 0,
          breakdownReason: input.breakdownReason?.trim() || null,
          remarks: input.remarks?.trim() || null,
          createdById: userId,
        },
      });

      if (endHm !== null) {
        await tx.machinery.update({
          where: { id: mach.id },
          data: { currentHourMeter: endHm, version: { increment: 1 } },
        });
      }

      return log;
    });
  }

  async recordMaintenance(
    organizationId: string,
    userId: string,
    input: {
      assetType: "VEHICLE" | "MACHINERY";
      vehicleId?: string;
      machineryId?: string;
      maintenanceType: string;
      reportedIssue: string;
      serviceDate: string;
      odometerOrHourMeter?: string;
      workshopOrTechnician?: string;
      sparePartsCost?: string;
      labourCharges?: string;
      otherCharges?: string;
      downtimeHours?: string;
      nextServiceDate?: string;
      nextServiceMeter?: string;
      remarks?: string;
    }
  ) {
    if (input.assetType === "VEHICLE" && !input.vehicleId) {
      throw new BadRequestException("vehicleId is required for VEHICLE maintenance");
    }
    if (input.assetType === "MACHINERY" && !input.machineryId) {
      throw new BadRequestException("machineryId is required for MACHINERY maintenance");
    }

    const parts = dec(input.sparePartsCost).toDecimalPlaces(2);
    const labour = dec(input.labourCharges).toDecimalPlaces(2);
    const other = dec(input.otherCharges).toDecimalPlaces(2);
    const totalCost = parts.plus(labour).plus(other).toDecimalPlaces(2);

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const rec = await tx.maintenanceRecord.create({
        data: {
          organizationId,
          assetType: input.assetType,
          vehicleId: input.vehicleId || null,
          machineryId: input.machineryId || null,
          maintenanceType: input.maintenanceType,
          reportedIssue: input.reportedIssue.trim(),
          serviceDate: new Date(input.serviceDate),
          odometerOrHourMeter: input.odometerOrHourMeter
            ? dec(input.odometerOrHourMeter)
            : null,
          workshopOrTechnician: input.workshopOrTechnician?.trim() || null,
          sparePartsCost: parts,
          labourCharges: labour,
          otherCharges: other,
          totalCost,
          downtimeHours: dec(input.downtimeHours),
          nextServiceDate: input.nextServiceDate
            ? new Date(input.nextServiceDate)
            : null,
          nextServiceMeter: input.nextServiceMeter
            ? dec(input.nextServiceMeter)
            : null,
          remarks: input.remarks?.trim() || null,
          createdById: userId,
        },
      });

      if (input.assetType === "MACHINERY" && input.machineryId && input.nextServiceDate) {
        await tx.machinery.update({
          where: { id: input.machineryId },
          data: {
            nextMaintenanceAt: new Date(input.nextServiceDate),
            version: { increment: 1 },
          },
        });
      }

      if (totalCost.gt(0)) {
        await tx.expense.create({
          data: {
            organizationId,
            category:
              input.assetType === "VEHICLE"
                ? "Vehicle Repairing"
                : "Machinery Maintenance",
            description: `${input.maintenanceType}: ${input.reportedIssue}`.slice(0, 250),
            amount: totalCost,
            expenseDate: new Date(input.serviceDate),
            departmentCode: "CRUSHER",
            costBucket:
              input.assetType === "VEHICLE" ? "TRANSPORTATION" : "DIRECT_PRODUCTION",
            sourceModule: "MAINTENANCE",
            sourceRecordId: rec.id,
            recordedById: userId,
          },
        });
      }

      return rec;
    });
  }
}
