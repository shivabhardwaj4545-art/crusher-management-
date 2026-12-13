import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class HrService {
  constructor(private readonly prisma: PrismaService) {}

  listEmployees(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.employee.findMany({
        where: { organizationId, isActive: true },
        orderBy: { employeeCode: "asc" },
        take: 200,
      })
    );
  }

  createEmployee(
    organizationId: string,
    employeeCode: string,
    fullName: string,
    roleTitle: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.employee.create({
        data: {
          organizationId,
          employeeCode: employeeCode.trim().toUpperCase(),
          fullName,
          roleTitle,
        },
      })
    );
  }

  listAttendance(organizationId: string, workDate?: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.attendanceRecord.findMany({
        where: {
          organizationId,
          ...(workDate ? { workDate: new Date(workDate) } : {}),
        },
        include: {
          employee: { select: { employeeCode: true, fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      })
    );
  }

  markAttendance(
    organizationId: string,
    employeeId: string,
    workDate: string,
    status: "PRESENT" | "ABSENT" | "HALF_DAY",
    recordedById: string
  ) {
    const date = new Date(workDate);
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.attendanceRecord.upsert({
        where: { employeeId_workDate: { employeeId, workDate: date } },
        update: { status, recordedById },
        create: {
          organizationId,
          employeeId,
          workDate: date,
          status,
          recordedById,
        },
      })
    );
  }
}
