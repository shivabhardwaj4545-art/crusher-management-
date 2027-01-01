import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

function dec(value: string | number | Prisma.Decimal | undefined | null): Prisma.Decimal {
  if (value === undefined || value === null || value === "") return new Prisma.Decimal(0);
  return new Prisma.Decimal(value);
}

export const BUILTIN_COMPLIANCE_CATEGORIES = [
  { code: "TRADE_LICENCE", name: "Trade Licence", requiresExpiry: true },
  { code: "FIRM_REGISTRATION", name: "Firm Registration", requiresExpiry: false },
  { code: "GST_REGISTRATION", name: "GST Registration", requiresExpiry: false },
  { code: "PCB_NOC", name: "Pollution Control Board NOC & Consent", requiresExpiry: true },
  { code: "MINING_PERMIT", name: "Mining Permits", requiresExpiry: true },
  { code: "ROYALTY_CHALLAN", name: "Royalty Challans", requiresExpiry: true },
  { code: "MINERAL_TRANSIT", name: "Mineral Transit Documents", requiresExpiry: true },
  { code: "LAND_LEASE", name: "Land Lease Agreements", requiresExpiry: true },
  { code: "ELECTRICITY_SANCTION", name: "Electricity Sanction Documents", requiresExpiry: false },
  { code: "ELECTRICITY_CONNECTION", name: "Electricity Connection Documents", requiresExpiry: false },
  { code: "MACHINERY_INSURANCE", name: "Machinery Insurance", requiresExpiry: true },
  { code: "VEHICLE_INSURANCE", name: "Vehicle Insurance", requiresExpiry: true },
  { code: "LABOUR_LICENCE", name: "Labour Licence", requiresExpiry: true },
] as const;

export function computeComplianceDocStatus(
  expiryDate: Date | null,
  isUnderRenewal: boolean,
  requiresExpiry = true
): "PERMANENT" | "EXPIRED" | "EXPIRING_SOON" | "UNDER_RENEWAL" | "VALID" {
  if (isUnderRenewal) return "UNDER_RENEWAL";
  if (!expiryDate) return requiresExpiry ? "VALID" : "PERMANENT";
  const now = Date.now();
  const diffDays = Math.ceil((expiryDate.getTime() - now) / 86_400_000);
  if (diffDays < 0) return "EXPIRED";
  if (diffDays <= 30) return "EXPIRING_SOON";
  return "VALID";
}

function maskConfidential(val: string | null): string | null {
  if (!val) return null;
  if (val.length <= 4) return "****";
  return `${"*".repeat(val.length - 4)}${val.slice(-4)}`;
}

@Injectable()
export class CrusherHrComplianceService {
  constructor(private readonly prisma: PrismaService) {}

  async getFirmHeader(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const firm = await tx.firmProfile.findUnique({ where: { organizationId } });
      return (
        firm ?? {
          firmName: "JB STONE CRUSHER",
          address: "DIPA, DIST.- LOWER SIANG (A.P.)",
          contactPhones: "Mob.- 7002435921, 8822885116",
          signatoryName: "Authorized Signatory",
        }
      );
    });
  }

  async getHrOverview(
    organizationId: string,
    includeConfidentialOrActor: boolean | { userId: string } = false
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      let includeConfidential =
        typeof includeConfidentialOrActor === "boolean"
          ? includeConfidentialOrActor
          : false;

      if (typeof includeConfidentialOrActor === "object") {
        const assignments = await tx.userRoleAssignment.findMany({
          where: {
            organizationId,
            userId: includeConfidentialOrActor.userId,
          },
          include: { role: { include: { permissions: true } } },
        });
        includeConfidential = assignments.some((a) =>
          a.role.permissions.some(
            (p) =>
              (p.resource === "*" && p.action === "*") ||
              (p.resource === "hr" && (p.action === "*" || p.action === "manage"))
          )
        );
      }

      const todayStr = new Date().toISOString().slice(0, 10);
      const [employees, attendance, advances, salaries] = await Promise.all([
        tx.employee.findMany({
          where: { organizationId, isActive: true },
          include: { crusherPlant: { select: { code: true, name: true } } },
          orderBy: { employeeCode: "asc" },
        }),
        tx.attendanceRecord.findMany({
          where: { organizationId },
          include: { employee: { select: { employeeCode: true, fullName: true, roleTitle: true } } },
          orderBy: [{ workDate: "desc" }, { createdAt: "desc" }],
          take: 500,
        }),
        tx.employeeAdvance.findMany({
          where: { organizationId },
          include: { employee: { select: { employeeCode: true, fullName: true } } },
          orderBy: { advanceDate: "desc" },
          take: 100,
        }),
        tx.salaryRecord.findMany({
          where: { organizationId },
          include: { employee: { select: { employeeCode: true, fullName: true, roleTitle: true, salaryType: true } } },
          orderBy: [{ salaryMonth: "desc" }, { createdAt: "desc" }],
          take: 150,
        }),
      ]);

      const todayAttendance = attendance.filter(
        (a) => a.workDate.toISOString().slice(0, 10) === todayStr
      );
      const presentToday = todayAttendance.filter((a) =>
        ["PRESENT", "LATE", "HALF_DAY", "OVERTIME"].includes(a.status)
      ).length;
      const openAdvanceRs = advances
        .filter((a) => a.status !== "RECOVERED")
        .reduce(
          (s, a) => s.plus(new Prisma.Decimal(a.amount).minus(a.recoveredAmount)),
          new Prisma.Decimal(0)
        );
      const outstandingSalaryRs = salaries.reduce(
        (s, sr) => s.plus(new Prisma.Decimal(sr.netSalary).minus(sr.paidAmount)),
        new Prisma.Decimal(0)
      );

      return {
        summary: {
          activeEmployees: employees.length,
          presentToday,
          openAdvancesRs: openAdvanceRs.toFixed(2),
          outstandingSalaryRs: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            outstandingSalaryRs
          ).toFixed(2),
        },
        employees: employees.map((e) => ({
          ...e,
          identityDocRef: includeConfidential
            ? e.identityDocRef
            : maskConfidential(e.identityDocRef),
          bankAccountRef: includeConfidential
            ? e.bankAccountRef
            : maskConfidential(e.bankAccountRef),
        })),
        attendance,
        advances,
        salaries,
      };
    });
  }

  async createCrusherEmployee(
    organizationId: string,
    userId: string,
    input: {
      crusherPlantId?: string;
      employeeCode?: string;
      fullName: string;
      roleTitle: string;
      departmentCode?: string;
      phone?: string;
      address?: string;
      employmentType?: string;
      joiningDate?: string;
      salaryType?: string;
      salaryRate?: string;
      assignedAssetRef?: string;
      drivingLicenseNo?: string;
      identityDocRef?: string;
      bankAccountRef?: string;
      emergencyContact?: string;
      initialAttendance?: "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY";
      initialWorkDate?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      let code = input.employeeCode?.trim().toUpperCase();
      if (!code) {
        const count = await tx.employee.count({ where: { organizationId } });
        code = `EMP-${101 + count}`;
        let guard = 0;
        while (
          (await tx.employee.findUnique({
            where: { organizationId_employeeCode: { organizationId, employeeCode: code } },
            select: { id: true },
          })) &&
          guard < 10
        ) {
          guard += 1;
          code = `EMP-${101 + count + guard}`;
        }
      } else {
        const exists = await tx.employee.findUnique({
          where: { organizationId_employeeCode: { organizationId, employeeCode: code } },
          select: { id: true },
        });
        if (exists) throw new ConflictException(`Employee code ${code} already exists`);
      }

      const emp = await tx.employee.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          employeeCode: code,
          fullName: input.fullName.trim(),
          roleTitle: input.roleTitle.trim(),
          departmentCode: input.departmentCode || "CRUSHER",
          phone: input.phone?.trim() || null,
          address: input.address?.trim() || null,
          employmentType: input.employmentType || "FULL_TIME",
          joiningDate: input.joiningDate ? new Date(input.joiningDate) : null,
          salaryType: input.salaryType || "MONTHLY",
          salaryRate: dec(input.salaryRate).toDecimalPlaces(2),
          assignedAssetRef: input.assignedAssetRef?.trim() || null,
          drivingLicenseNo: input.drivingLicenseNo?.trim() || null,
          identityDocRef: input.identityDocRef?.trim() || null,
          bankAccountRef: input.bankAccountRef?.trim() || null,
          emergencyContact: input.emergencyContact?.trim() || null,
        },
      });

      if (input.initialAttendance) {
        const workDate = new Date(
          input.initialWorkDate || new Date().toISOString().slice(0, 10)
        );
        await tx.attendanceRecord.upsert({
          where: { employeeId_workDate: { employeeId: emp.id, workDate } },
          update: {
            status: input.initialAttendance,
            shift: "DAY",
            workingHours:
              input.initialAttendance === "HALF_DAY"
                ? new Prisma.Decimal("4")
                : input.initialAttendance === "ABSENT"
                ? new Prisma.Decimal("0")
                : new Prisma.Decimal("8"),
            recordedById: userId,
          },
          create: {
            organizationId,
            employeeId: emp.id,
            workDate,
            status: input.initialAttendance,
            shift: "DAY",
            workingHours:
              input.initialAttendance === "HALF_DAY"
                ? new Prisma.Decimal("4")
                : input.initialAttendance === "ABSENT"
                ? new Prisma.Decimal("0")
                : new Prisma.Decimal("8"),
            overtimeHours: new Prisma.Decimal("0"),
            recordedById: userId,
          },
        });
      }

      return emp;
    });
  }

  async markCrusherAttendance(
    organizationId: string,
    userId: string,
    input: {
      employeeId: string;
      workDate: string;
      status: "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE" | "WEEKLY_OFF" | "OVERTIME";
      shift?: string;
      workingHours?: string;
      overtimeHours?: string;
      remarks?: string;
    }
  ) {
    const workDate = new Date(input.workDate);
    const defaultHrs =
      input.workingHours ||
      (input.status === "ABSENT" || input.status === "LEAVE" || input.status === "WEEKLY_OFF"
        ? "0"
        : input.status === "HALF_DAY"
        ? "4"
        : "8");
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const emp = await tx.employee.findFirst({
        where: { id: input.employeeId, organizationId },
        select: { id: true },
      });
      if (!emp) throw new NotFoundException("Employee not found");

      return tx.attendanceRecord.upsert({
        where: { employeeId_workDate: { employeeId: emp.id, workDate } },
        update: {
          status: input.status,
          shift: input.shift || "DAY",
          workingHours: dec(defaultHrs),
          overtimeHours: dec(input.overtimeHours || "0"),
          remarks: input.remarks?.trim() || null,
          recordedById: userId,
        },
        create: {
          organizationId,
          employeeId: emp.id,
          workDate,
          status: input.status,
          shift: input.shift || "DAY",
          workingHours: dec(defaultHrs),
          overtimeHours: dec(input.overtimeHours || "0"),
          remarks: input.remarks?.trim() || null,
          recordedById: userId,
        },
      });
    });
  }

  async markBulkCrusherAttendance(
    organizationId: string,
    userId: string,
    input: {
      workDate: string;
      items: Array<{
        employeeId: string;
        status: "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE" | "WEEKLY_OFF" | "OVERTIME";
      }>;
    }
  ) {
    const workDate = new Date(input.workDate);
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const results = [];
      for (const item of input.items) {
        const hrs =
          item.status === "ABSENT" || item.status === "LEAVE" || item.status === "WEEKLY_OFF"
            ? "0"
            : item.status === "HALF_DAY"
            ? "4"
            : "8";
        const row = await tx.attendanceRecord.upsert({
          where: { employeeId_workDate: { employeeId: item.employeeId, workDate } },
          update: {
            status: item.status,
            shift: "DAY",
            workingHours: dec(hrs),
            recordedById: userId,
          },
          create: {
            organizationId,
            employeeId: item.employeeId,
            workDate,
            status: item.status,
            shift: "DAY",
            workingHours: dec(hrs),
            overtimeHours: dec("0"),
            recordedById: userId,
          },
        });
        results.push(row);
      }
      return results;
    });
  }

  async issueEmployeeAdvance(
    organizationId: string,
    userId: string,
    input: {
      employeeId: string;
      advanceDate: string;
      amount: string;
      paymentMethod?: string;
      reason?: string;
    }
  ) {
    const amount = dec(input.amount).toDecimalPlaces(2);
    if (amount.lte(0)) throw new BadRequestException("Advance amount must be positive");

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const emp = await tx.employee.findFirst({
        where: { id: input.employeeId, organizationId },
        select: { id: true },
      });
      if (!emp) throw new NotFoundException("Employee not found");

      return tx.employeeAdvance.create({
        data: {
          organizationId,
          employeeId: emp.id,
          advanceDate: new Date(input.advanceDate),
          amount,
          paymentMethod: input.paymentMethod || "CASH",
          reason: input.reason?.trim() || null,
          status: "OPEN",
          createdById: userId,
        },
      });
    });
  }

  async recordAndPaySalary(
    organizationId: string,
    userId: string,
    input: {
      employeeId: string;
      salaryMonth: string;
      daysPresent?: string;
      overtimeHours?: string;
      basicSalary: string;
      overtimeAmount?: string;
      allowances?: string;
      deductions?: string;
      advanceAdjusted?: string;
      paidAmount?: string;
      paymentDate?: string;
      paymentMethod?: string;
      remarks?: string;
    }
  ) {
    const basic = dec(input.basicSalary).toDecimalPlaces(2);
    const ot = dec(input.overtimeAmount).toDecimalPlaces(2);
    const allow = dec(input.allowances).toDecimalPlaces(2);
    const ded = dec(input.deductions).toDecimalPlaces(2);
    const advAdj = dec(input.advanceAdjusted).toDecimalPlaces(2);

    const netSalary = basic
      .plus(ot)
      .plus(allow)
      .minus(ded)
      .minus(advAdj)
      .toDecimalPlaces(2);
    if (netSalary.lt(0)) {
      throw new BadRequestException("Net salary cannot be negative");
    }

    const paid =
      input.paidAmount !== undefined && input.paidAmount !== ""
        ? dec(input.paidAmount).toDecimalPlaces(2)
        : netSalary;
    if (paid.gt(netSalary)) {
      throw new BadRequestException("Paid salary exceeds calculated net salary");
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const emp = await tx.employee.findFirst({
        where: { id: input.employeeId, organizationId },
        select: { id: true, fullName: true, crusherPlantId: true },
      });
      if (!emp) throw new NotFoundException("Employee not found");

      const dup = await tx.salaryRecord.findUnique({
        where: {
          organizationId_employeeId_salaryMonth: {
            organizationId,
            employeeId: emp.id,
            salaryMonth: input.salaryMonth,
          },
        },
        select: { id: true },
      });
      if (dup) {
        throw new ConflictException(
          `Salary record already exists for ${emp.fullName} in ${input.salaryMonth}`
        );
      }

      // Apply advance adjustment against open employee advances (FIFO)
      if (advAdj.gt(0)) {
        const openAdvances = await tx.employeeAdvance.findMany({
          where: {
            organizationId,
            employeeId: emp.id,
            status: { in: ["OPEN", "PARTIAL"] },
          },
          orderBy: { advanceDate: "asc" },
        });
        let remainingToRecover = advAdj;
        for (const adv of openAdvances) {
          if (remainingToRecover.lte(0)) break;
          const advOpen = new Prisma.Decimal(adv.amount).minus(adv.recoveredAmount);
          const recoverHere = Prisma.Decimal.min(advOpen, remainingToRecover);
          const nextRec = new Prisma.Decimal(adv.recoveredAmount).plus(recoverHere);
          await tx.employeeAdvance.update({
            where: { id: adv.id },
            data: {
              recoveredAmount: nextRec,
              status: nextRec.gte(adv.amount) ? "RECOVERED" : "PARTIAL",
            },
          });
          remainingToRecover = remainingToRecover.minus(recoverHere);
        }
        if (remainingToRecover.gt(0)) {
          throw new ConflictException(
            `Advance adjustment ₹${advAdj.toFixed(2)} exceeds employee's open advances`
          );
        }
      }

      const sal = await tx.salaryRecord.create({
        data: {
          organizationId,
          employeeId: emp.id,
          salaryMonth: input.salaryMonth,
          daysPresent: dec(input.daysPresent),
          overtimeHours: dec(input.overtimeHours),
          basicSalary: basic,
          overtimeAmount: ot,
          allowances: allow,
          deductions: ded,
          advanceAdjusted: advAdj,
          netSalary,
          paidAmount: paid,
          paymentStatus: paid.gte(netSalary)
            ? "PAID"
            : paid.gt(0)
            ? "PARTIAL"
            : "UNPAID",
          paymentDate: input.paymentDate ? new Date(input.paymentDate) : new Date(),
          paymentMethod: input.paymentMethod || "BANK_TRANSFER",
          remarks: input.remarks?.trim() || null,
          createdById: userId,
        },
      });

      // Link paid salary cleanly via sourceModule="STAFF_SALARY" to prevent double counting
      if (paid.gt(0)) {
        await tx.expense.upsert({
          where: {
            organizationId_sourceModule_sourceRecordId: {
              organizationId,
              sourceModule: "STAFF_SALARY",
              sourceRecordId: sal.id,
            },
          },
          update: { amount: paid },
          create: {
            organizationId,
            crusherPlantId: emp.crusherPlantId,
            expenseNumber: `SAL-${input.salaryMonth}-${sal.id.slice(0, 6)}`,
            categoryCode: "STAFF_SALARY",
            category: "Staff Salary",
            description: `Salary ${input.salaryMonth} — ${emp.fullName}`,
            amount: paid,
            paidAmount: paid,
            paymentMethod: input.paymentMethod || "BANK_TRANSFER",
            expenseDate: input.paymentDate ? new Date(input.paymentDate) : new Date(),
            departmentCode: "CRUSHER",
            costBucket: "OVERHEAD",
            sourceModule: "STAFF_SALARY",
            sourceRecordId: sal.id,
            recordedById: userId,
          },
        });
      }

      return sal;
    });
  }

  async paySalaryRecord(
    organizationId: string,
    userId: string,
    salaryId: string,
    input: {
      paidAmount?: string;
      paymentMethod?: string;
      paymentDate?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.salaryRecord.findFirst({
        where: { id: salaryId, organizationId },
        include: { employee: { select: { fullName: true, crusherPlantId: true } } },
      });
      if (!existing) throw new NotFoundException("Salary record not found");

      const remaining = new Prisma.Decimal(existing.netSalary).minus(existing.paidAmount);
      if (remaining.lte(0)) {
        throw new ConflictException("Salary is already fully paid");
      }

      const addPay =
        input.paidAmount !== undefined && input.paidAmount !== ""
          ? dec(input.paidAmount).toDecimalPlaces(2)
          : remaining;
      if (addPay.lte(0) || addPay.gt(remaining)) {
        throw new BadRequestException(
          `Payment amount must be between 0.01 and ${remaining.toFixed(2)}`
        );
      }

      const nextPaid = new Prisma.Decimal(existing.paidAmount).plus(addPay).toDecimalPlaces(2);
      const nextStatus = nextPaid.gte(existing.netSalary) ? "PAID" : "PARTIAL";

      const updated = await tx.salaryRecord.update({
        where: { id: existing.id },
        data: {
          paidAmount: nextPaid,
          paymentStatus: nextStatus,
          paymentDate: input.paymentDate ? new Date(input.paymentDate) : new Date(),
          paymentMethod: input.paymentMethod || existing.paymentMethod || "CASH",
          version: { increment: 1 },
        },
      });

      await tx.expense.upsert({
        where: {
          organizationId_sourceModule_sourceRecordId: {
            organizationId,
            sourceModule: "STAFF_SALARY",
            sourceRecordId: existing.id,
          },
        },
        update: {
          amount: nextPaid,
          paidAmount: nextPaid,
          paymentMethod: input.paymentMethod || existing.paymentMethod || "CASH",
        },
        create: {
          organizationId,
          crusherPlantId: existing.employee.crusherPlantId,
          expenseNumber: `SAL-${existing.salaryMonth}-${existing.id.slice(0, 6)}`,
          categoryCode: "STAFF_SALARY",
          category: "Staff Salary",
          description: `Salary ${existing.salaryMonth} — ${existing.employee.fullName}`,
          amount: nextPaid,
          paidAmount: nextPaid,
          paymentMethod: input.paymentMethod || "CASH",
          expenseDate: input.paymentDate ? new Date(input.paymentDate) : new Date(),
          departmentCode: "CRUSHER",
          costBucket: "OVERHEAD",
          sourceModule: "STAFF_SALARY",
          sourceRecordId: existing.id,
          recordedById: userId,
        },
      });

      return updated;
    });
  }

  async getFirmAndComplianceOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [firm, customTypes, docs, renewals, vehicleDocs, royaltyTransits] =
        await Promise.all([
          tx.firmProfile.findUnique({ where: { organizationId } }),
          tx.complianceDocumentType.findMany({
            where: { organizationId, isActive: true },
            orderBy: { name: "asc" },
          }),
          tx.complianceDocument.findMany({
            where: { organizationId },
            include: {
              crusherPlant: { select: { code: true, name: true } },
              renewals: { orderBy: { renewalDate: "desc" }, take: 5 },
            },
            orderBy: [{ expiryDate: "asc" }, { createdAt: "desc" }],
          }),
          tx.complianceDocumentRenewal.findMany({
            where: { organizationId },
            include: {
              document: { select: { title: true, categoryCode: true } },
            },
            orderBy: { renewalDate: "desc" },
            take: 100,
          }),
          tx.vehicleDocument.findMany({
            where: { organizationId },
            include: { vehicle: { select: { registrationNo: true, model: true } } },
            orderBy: { expiryDate: "asc" },
          }),
          tx.royaltyTransitRecord.findMany({
            where: { organizationId },
            orderBy: { issueDate: "desc" },
            take: 100,
          }),
        ]);

      const typeMap = new Map<string, boolean>(
        BUILTIN_COMPLIANCE_CATEGORIES.map((c) => [c.code, c.requiresExpiry])
      );
      for (const ct of customTypes) {
        typeMap.set(ct.code, ct.requiresExpiry);
      }

      const enrichedDocs = docs.map((d) => {
        const requiresExp = typeMap.get(d.categoryCode) ?? true;
        return {
          ...d,
          computedStatus: computeComplianceDocStatus(
            d.expiryDate,
            d.isUnderRenewal,
            requiresExp
          ),
        };
      });

      const expiringOrExpired = enrichedDocs.filter((d) =>
        ["EXPIRING_SOON", "EXPIRED"].includes(d.computedStatus)
      );
      const upcomingRenewalCostRs = expiringOrExpired
        .reduce((s, d) => s.plus(d.renewalCost), new Prisma.Decimal(0))
        .toFixed(2);

      return {
        firmProfile: firm,
        builtinCategories: BUILTIN_COMPLIANCE_CATEGORIES,
        customCategories: customTypes,
        summary: {
          totalDocuments: enrichedDocs.length,
          validOrPermanent: enrichedDocs.filter((d) =>
            ["VALID", "PERMANENT"].includes(d.computedStatus)
          ).length,
          expiringSoon: enrichedDocs.filter((d) => d.computedStatus === "EXPIRING_SOON")
            .length,
          expired: enrichedDocs.filter((d) => d.computedStatus === "EXPIRED").length,
          underRenewal: enrichedDocs.filter((d) => d.computedStatus === "UNDER_RENEWAL")
            .length,
          upcomingRenewalCostRs,
        },
        documents: enrichedDocs,
        renewals,
        vehicleDocs: vehicleDocs.map((vd) => ({
          ...vd,
          computedStatus: computeComplianceDocStatus(vd.expiryDate, vd.isUnderRenewal, true),
        })),
        royaltyTransits,
      };
    });
  }

  async upsertFirmProfile(
    organizationId: string,
    input: {
      firmName: string;
      legalEntityName?: string;
      registrationNumber?: string;
      address: string;
      contactPhones: string;
      email?: string;
      ownerName?: string;
      gstin?: string;
      pan?: string;
      bankName?: string;
      bankAccountNo?: string;
      bankIfsc?: string;
      signatoryName?: string;
      slipHeaderNote?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.firmProfile.upsert({
        where: { organizationId },
        update: {
          firmName: input.firmName.trim(),
          legalEntityName: input.legalEntityName?.trim() || null,
          registrationNumber: input.registrationNumber?.trim() || null,
          address: input.address.trim(),
          contactPhones: input.contactPhones.trim(),
          email: input.email?.trim() || null,
          ownerName: input.ownerName?.trim() || null,
          gstin: input.gstin?.trim().toUpperCase() || null,
          pan: input.pan?.trim().toUpperCase() || null,
          bankName: input.bankName?.trim() || null,
          bankAccountNo: input.bankAccountNo?.trim() || null,
          bankIfsc: input.bankIfsc?.trim().toUpperCase() || null,
          signatoryName: input.signatoryName?.trim() || null,
          slipHeaderNote: input.slipHeaderNote?.trim() || null,
        },
        create: {
          organizationId,
          firmName: input.firmName.trim(),
          legalEntityName: input.legalEntityName?.trim() || null,
          registrationNumber: input.registrationNumber?.trim() || null,
          address: input.address.trim(),
          contactPhones: input.contactPhones.trim(),
          email: input.email?.trim() || null,
          ownerName: input.ownerName?.trim() || null,
          gstin: input.gstin?.trim().toUpperCase() || null,
          pan: input.pan?.trim().toUpperCase() || null,
          bankName: input.bankName?.trim() || null,
          bankAccountNo: input.bankAccountNo?.trim() || null,
          bankIfsc: input.bankIfsc?.trim().toUpperCase() || null,
          signatoryName: input.signatoryName?.trim() || null,
          slipHeaderNote: input.slipHeaderNote?.trim() || null,
        },
      })
    );
  }

  async createComplianceDocument(
    organizationId: string,
    input: {
      crusherPlantId?: string;
      categoryCode: string;
      title: string;
      registrationNumber?: string;
      issuingAuthority?: string;
      associatedAssetType?: string;
      associatedAssetRef?: string;
      issueDate?: string;
      expiryDate?: string;
      renewalCost?: string;
      responsibleEmployee?: string;
      remarks?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.complianceDocument.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          categoryCode: input.categoryCode.trim().toUpperCase(),
          title: input.title.trim(),
          registrationNumber: input.registrationNumber?.trim().toUpperCase() || null,
          issuingAuthority: input.issuingAuthority?.trim() || null,
          associatedAssetType: input.associatedAssetType || "FIRM",
          associatedAssetRef: input.associatedAssetRef?.trim() || null,
          issueDate: input.issueDate ? new Date(input.issueDate) : null,
          // Note: permanent docs may omit expiryDate completely (Section 26)
          expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
          renewalCost: dec(input.renewalCost).toDecimalPlaces(2),
          responsibleEmployee: input.responsibleEmployee?.trim() || null,
          remarks: input.remarks?.trim() || null,
        },
      })
    );
  }

  async renewComplianceDocument(
    organizationId: string,
    userId: string,
    documentId: string,
    input: {
      newNumber: string;
      renewalDate: string;
      newIssueDate?: string;
      newExpiryDate?: string;
      govtFee: string;
      serviceCharges?: string;
      receiptRef?: string;
    }
  ) {
    const govtFee = dec(input.govtFee).toDecimalPlaces(2);
    const service = dec(input.serviceCharges).toDecimalPlaces(2);
    const totalCost = govtFee.plus(service).toDecimalPlaces(2);

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.complianceDocument.findFirst({
        where: { id: documentId, organizationId },
      });
      if (!existing) throw new NotFoundException("Compliance document not found");

      const renewal = await tx.complianceDocumentRenewal.create({
        data: {
          organizationId,
          documentId: existing.id,
          previousNumber: existing.registrationNumber,
          previousExpiry: existing.expiryDate,
          newNumber: input.newNumber.trim().toUpperCase(),
          newIssueDate: input.newIssueDate ? new Date(input.newIssueDate) : null,
          newExpiryDate: input.newExpiryDate ? new Date(input.newExpiryDate) : null,
          renewalDate: new Date(input.renewalDate),
          govtFee,
          serviceCharges: service,
          totalCost,
          receiptRef: input.receiptRef?.trim() || null,
          recordedById: userId,
        },
      });

      const updatedDoc = await tx.complianceDocument.update({
        where: { id: existing.id },
        data: {
          registrationNumber: input.newNumber.trim().toUpperCase(),
          issueDate: input.newIssueDate ? new Date(input.newIssueDate) : existing.issueDate,
          expiryDate: input.newExpiryDate ? new Date(input.newExpiryDate) : existing.expiryDate,
          renewalDate: new Date(input.renewalDate),
          renewalCost: totalCost,
          isUnderRenewal: false,
          version: { increment: 1 },
        },
      });

      if (totalCost.gt(0)) {
        await tx.expense.upsert({
          where: {
            organizationId_sourceModule_sourceRecordId: {
              organizationId,
              sourceModule: "COMPLIANCE_RENEWAL",
              sourceRecordId: renewal.id,
            },
          },
          update: { amount: totalCost },
          create: {
            organizationId,
            crusherPlantId: existing.crusherPlantId,
            expenseNumber: `REN-${renewal.id.slice(0, 6)}`,
            categoryCode: "RENEWAL_CHARGES",
            category: "Renewal Charges",
            description: `Renewal: ${existing.title} (${existing.categoryCode})`,
            amount: totalCost,
            paidAmount: totalCost,
            expenseDate: new Date(input.renewalDate),
            departmentCode: "CRUSHER",
            costBucket: "OVERHEAD",
            sourceModule: "COMPLIANCE_RENEWAL",
            sourceRecordId: renewal.id,
            recordedById: userId,
          },
        });
      }

      return { renewal, document: updatedDoc };
    });
  }

  async recordRoyaltyTransit(
    organizationId: string,
    userId: string,
    input: {
      challanNumber: string;
      transitDocNo?: string;
      sourceName?: string;
      materialName: string;
      quantity: string;
      unitCode: string;
      royaltyAmount?: string;
      issueDate: string;
      validUntil?: string;
      linkedDispatchOrTrip?: string;
      remarks?: string;
    }
  ) {
    const qty = dec(input.quantity);
    if (qty.lte(0)) throw new BadRequestException("Quantity must be positive");

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const challanNo = input.challanNumber.trim().toUpperCase();
      const dup = await tx.royaltyTransitRecord.findUnique({
        where: { organizationId_challanNumber: { organizationId, challanNumber: challanNo } },
        select: { id: true },
      });
      if (dup) throw new ConflictException(`Royalty challan ${challanNo} already exists`);

      return tx.royaltyTransitRecord.create({
        data: {
          organizationId,
          challanNumber: challanNo,
          transitDocNo: input.transitDocNo?.trim().toUpperCase() || null,
          sourceName: input.sourceName?.trim() || null,
          materialName: input.materialName.trim(),
          quantity: qty,
          unitCode: input.unitCode.trim().toUpperCase(),
          royaltyAmount: dec(input.royaltyAmount).toDecimalPlaces(2),
          issueDate: new Date(input.issueDate),
          validUntil: input.validUntil ? new Date(input.validUntil) : null,
          linkedDispatchOrTrip: input.linkedDispatchOrTrip?.trim() || null,
          remarks: input.remarks?.trim() || null,
          createdById: userId,
        },
      });
    });
  }

  async updateCrusherEmployee(
    organizationId: string,
    employeeId: string,
    input: {
      fullName?: string;
      roleTitle?: string;
      phone?: string;
      address?: string;
      employmentType?: string;
      salaryType?: string;
      salaryRate?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.employee.findFirst({
        where: { id: employeeId, organizationId },
      });
      if (!existing) throw new NotFoundException("Employee not found");

      return tx.employee.update({
        where: { id: employeeId },
        data: {
          ...(input.fullName?.trim() ? { fullName: input.fullName.trim() } : {}),
          ...(input.roleTitle?.trim() ? { roleTitle: input.roleTitle.trim() } : {}),
          ...(input.phone !== undefined ? { phone: input.phone.trim() || null } : {}),
          ...(input.address !== undefined ? { address: input.address.trim() || null } : {}),
          ...(input.employmentType ? { employmentType: input.employmentType } : {}),
          ...(input.salaryType ? { salaryType: input.salaryType } : {}),
          ...(input.salaryRate !== undefined
            ? { salaryRate: dec(input.salaryRate).toDecimalPlaces(2) }
            : {}),
          version: { increment: 1 },
        },
      });
    });
  }

  async deleteCrusherEmployee(organizationId: string, employeeId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.employee.findFirst({
        where: { id: employeeId, organizationId },
      });
      if (!existing) throw new NotFoundException("Employee not found");
      try {
        await tx.employee.delete({ where: { id: employeeId } });
      } catch {
        await tx.employee.update({
          where: { id: employeeId },
          data: { isActive: false, version: { increment: 1 } },
        });
      }
      return { deleted: true };
    });
  }
}
