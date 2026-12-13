import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsDateString, IsIn, IsString, IsUUID } from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { HrService } from "./hr.service";

class CreateEmployeeDto {
  @IsString()
  employeeCode!: string;

  @IsString()
  fullName!: string;

  @IsString()
  roleTitle!: string;
}

class MarkAttendanceDto {
  @IsUUID()
  employeeId!: string;

  @IsDateString()
  workDate!: string;

  @IsIn(["PRESENT", "ABSENT", "HALF_DAY"])
  status!: "PRESENT" | "ABSENT" | "HALF_DAY";
}

@Controller("api/v1/hr")
@UseGuards(AuthGuard, PermissionsGuard)
export class HrController {
  constructor(private readonly hrService: HrService) {}

  @Get("employees")
  @RequirePermission("hr", "read")
  @Header("Cache-Control", "private, no-store")
  employees(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.hrService.listEmployees(req.user.organizationId);
  }

  @Post("employees")
  @UseGuards(CsrfGuard)
  @RequirePermission("hr", "manage")
  @Header("Cache-Control", "private, no-store")
  createEmployee(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateEmployeeDto
  ) {
    return this.hrService.createEmployee(
      req.user.organizationId,
      dto.employeeCode,
      dto.fullName,
      dto.roleTitle
    );
  }

  @Get("attendance")
  @RequirePermission("hr", "read")
  @Header("Cache-Control", "private, no-store")
  attendance(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("workDate") workDate?: string
  ) {
    return this.hrService.listAttendance(req.user.organizationId, workDate);
  }

  @Post("attendance")
  @UseGuards(CsrfGuard)
  @RequirePermission("hr", "create")
  @Header("Cache-Control", "private, no-store")
  markAttendance(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: MarkAttendanceDto
  ) {
    return this.hrService.markAttendance(
      req.user.organizationId,
      dto.employeeId,
      dto.workDate,
      dto.status,
      req.user.userId
    );
  }
}
