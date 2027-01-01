import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ArrayMinSize, IsArray, IsIn, IsNumberString, IsOptional, IsString, IsUUID, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequireOwner, RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { CrusherHrComplianceService } from "./crusher-hr-compliance.service";

class CreateCrusherEmployeeDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsOptional()
  @IsString()
  employeeCode?: string;

  @IsString()
  fullName!: string;

  @IsString()
  roleTitle!: string;

  @IsOptional()
  @IsString()
  departmentCode?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  employmentType?: string;

  @IsOptional()
  @IsString()
  joiningDate?: string;

  @IsOptional()
  @IsIn(["MONTHLY", "DAILY", "PER_TRIP"])
  salaryType?: string;

  @IsOptional()
  @IsNumberString()
  salaryRate?: string;

  @IsOptional()
  @IsString()
  assignedAssetRef?: string;

  @IsOptional()
  @IsString()
  drivingLicenseNo?: string;

  @IsOptional()
  @IsString()
  identityDocRef?: string;

  @IsOptional()
  @IsString()
  bankAccountRef?: string;

  @IsOptional()
  @IsString()
  emergencyContact?: string;

  @IsOptional()
  @IsIn(["PRESENT", "ABSENT", "LATE", "HALF_DAY"])
  initialAttendance?: "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY";

  @IsOptional()
  @IsString()
  initialWorkDate?: string;
}

class MarkCrusherAttendanceDto {
  @IsUUID()
  employeeId!: string;

  @IsString()
  workDate!: string;

  @IsIn(["PRESENT", "ABSENT", "LATE", "HALF_DAY", "LEAVE", "WEEKLY_OFF", "OVERTIME"])
  status!: "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE" | "WEEKLY_OFF" | "OVERTIME";

  @IsOptional()
  @IsString()
  shift?: string;

  @IsOptional()
  @IsNumberString()
  workingHours?: string;

  @IsOptional()
  @IsNumberString()
  overtimeHours?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

class BulkAttendanceItemDto {
  @IsUUID()
  employeeId!: string;

  @IsIn(["PRESENT", "ABSENT", "LATE", "HALF_DAY", "LEAVE", "WEEKLY_OFF", "OVERTIME"])
  status!: "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE" | "WEEKLY_OFF" | "OVERTIME";
}

class MarkBulkAttendanceDto {
  @IsString()
  workDate!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BulkAttendanceItemDto)
  items!: BulkAttendanceItemDto[];
}

class PaySalaryDto {
  @IsOptional()
  @IsNumberString()
  paidAmount?: string;

  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @IsOptional()
  @IsString()
  paymentDate?: string;
}

class IssueAdvanceDto {
  @IsUUID()
  employeeId!: string;

  @IsString()
  advanceDate!: string;

  @IsNumberString()
  amount!: string;

  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

class RecordSalaryDto {
  @IsUUID()
  employeeId!: string;

  @IsString()
  salaryMonth!: string;

  @IsOptional()
  @IsNumberString()
  daysPresent?: string;

  @IsOptional()
  @IsNumberString()
  overtimeHours?: string;

  @IsNumberString()
  basicSalary!: string;

  @IsOptional()
  @IsNumberString()
  overtimeAmount?: string;

  @IsOptional()
  @IsNumberString()
  allowances?: string;

  @IsOptional()
  @IsNumberString()
  deductions?: string;

  @IsOptional()
  @IsNumberString()
  advanceAdjusted?: string;

  @IsOptional()
  @IsNumberString()
  paidAmount?: string;

  @IsOptional()
  @IsString()
  paymentDate?: string;

  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

class UpsertFirmProfileDto {
  @IsString()
  firmName!: string;

  @IsOptional()
  @IsString()
  legalEntityName?: string;

  @IsOptional()
  @IsString()
  registrationNumber?: string;

  @IsString()
  address!: string;

  @IsString()
  contactPhones!: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  ownerName?: string;

  @IsOptional()
  @IsString()
  gstin?: string;

  @IsOptional()
  @IsString()
  pan?: string;

  @IsOptional()
  @IsString()
  bankName?: string;

  @IsOptional()
  @IsString()
  bankAccountNo?: string;

  @IsOptional()
  @IsString()
  bankIfsc?: string;

  @IsOptional()
  @IsString()
  signatoryName?: string;

  @IsOptional()
  @IsString()
  slipHeaderNote?: string;
}

class CreateComplianceDocDto {
  @IsOptional()
  @IsUUID()
  crusherPlantId?: string;

  @IsString()
  categoryCode!: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  registrationNumber?: string;

  @IsOptional()
  @IsString()
  issuingAuthority?: string;

  @IsOptional()
  @IsIn(["FIRM", "PLANT", "SOURCE", "VEHICLE", "MACHINERY"])
  associatedAssetType?: string;

  @IsOptional()
  @IsString()
  associatedAssetRef?: string;

  @IsOptional()
  @IsString()
  issueDate?: string;

  @IsOptional()
  @IsString()
  expiryDate?: string;

  @IsOptional()
  @IsNumberString()
  renewalCost?: string;

  @IsOptional()
  @IsString()
  responsibleEmployee?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

class RenewComplianceDocDto {
  @IsString()
  newNumber!: string;

  @IsString()
  renewalDate!: string;

  @IsOptional()
  @IsString()
  newIssueDate?: string;

  @IsOptional()
  @IsString()
  newExpiryDate?: string;

  @IsNumberString()
  govtFee!: string;

  @IsOptional()
  @IsNumberString()
  serviceCharges?: string;

  @IsOptional()
  @IsString()
  receiptRef?: string;
}

class RecordRoyaltyTransitDto {
  @IsString()
  challanNumber!: string;

  @IsOptional()
  @IsString()
  transitDocNo?: string;

  @IsOptional()
  @IsString()
  sourceName?: string;

  @IsString()
  materialName!: string;

  @IsNumberString()
  quantity!: string;

  @IsString()
  unitCode!: string;

  @IsOptional()
  @IsNumberString()
  royaltyAmount?: string;

  @IsString()
  issueDate!: string;

  @IsOptional()
  @IsString()
  validUntil?: string;

  @IsOptional()
  @IsString()
  linkedDispatchOrTrip?: string;

  @IsOptional()
  @IsString()
  remarks?: string;
}

class UpdateCrusherEmployeeDto {
  @IsOptional() @IsString() fullName?: string;
  @IsOptional() @IsString() roleTitle?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() employmentType?: string;
  @IsOptional() @IsString() salaryType?: string;
  @IsOptional() @IsNumberString() salaryRate?: string;
}

@Controller("api/v1/crusher/admin")
@UseGuards(AuthGuard, PermissionsGuard)
export class CrusherHrComplianceController {
  constructor(private readonly svc: CrusherHrComplianceService) {}

  @Get("hr")
  @RequirePermission("hr", "read")
  @Header("Cache-Control", "private, no-store")
  getHr(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.getHrOverview(req.user.organizationId, {
      userId: req.user.userId,
    });
  }

  @Post("employees")
  @UseGuards(CsrfGuard)
  @RequirePermission("hr", "create")
  @Header("Cache-Control", "private, no-store")
  createEmployee(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateCrusherEmployeeDto
  ) {
    return this.svc.createCrusherEmployee(req.user.organizationId, req.user.userId, dto);
  }

  @Patch("employees/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  updateEmployee(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() body: UpdateCrusherEmployeeDto
  ) {
    return this.svc.updateCrusherEmployee(req.user.organizationId, id, body);
  }

  @Delete("employees/:id")
  @UseGuards(CsrfGuard)
  @RequireOwner()
  @Header("Cache-Control", "private, no-store")
  deleteEmployee(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.svc.deleteCrusherEmployee(req.user.organizationId, id);
  }

  @Post("attendance")
  @UseGuards(CsrfGuard)
  @RequirePermission("hr", "create")
  @Header("Cache-Control", "private, no-store")
  markAttendance(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: MarkCrusherAttendanceDto
  ) {
    return this.svc.markCrusherAttendance(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("attendance/bulk")
  @UseGuards(CsrfGuard)
  @RequirePermission("hr", "create")
  @Header("Cache-Control", "private, no-store")
  markBulkAttendance(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: MarkBulkAttendanceDto
  ) {
    return this.svc.markBulkCrusherAttendance(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("advances")
  @UseGuards(CsrfGuard)
  @RequirePermission("hr", "create")
  @Header("Cache-Control", "private, no-store")
  issueAdvance(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: IssueAdvanceDto
  ) {
    return this.svc.issueEmployeeAdvance(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("salary")
  @UseGuards(CsrfGuard)
  @RequirePermission("hr", "create")
  @Header("Cache-Control", "private, no-store")
  recordSalary(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RecordSalaryDto
  ) {
    return this.svc.recordAndPaySalary(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("salary/:id/pay")
  @UseGuards(CsrfGuard)
  @RequirePermission("hr", "create")
  @Header("Cache-Control", "private, no-store")
  paySalary(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: PaySalaryDto
  ) {
    return this.svc.paySalaryRecord(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Get("firm-header")
  @RequirePermission("crusher", "read")
  @Header("Cache-Control", "private, no-store")
  getFirmHeader(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.getFirmHeader(req.user.organizationId);
  }

  @Get("compliance")
  @RequirePermission("compliance", "read")
  @Header("Cache-Control", "private, no-store")
  getCompliance(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.svc.getFirmAndComplianceOverview(req.user.organizationId);
  }

  @Put("firm-profile")
  @UseGuards(CsrfGuard)
  @RequirePermission("compliance", "manage")
  @Header("Cache-Control", "private, no-store")
  upsertFirm(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: UpsertFirmProfileDto
  ) {
    return this.svc.upsertFirmProfile(req.user.organizationId, dto);
  }

  @Post("compliance/documents")
  @UseGuards(CsrfGuard)
  @RequirePermission("compliance", "create")
  @Header("Cache-Control", "private, no-store")
  createComplianceDoc(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateComplianceDocDto
  ) {
    return this.svc.createComplianceDocument(req.user.organizationId, dto);
  }

  @Post("compliance/documents/:id/renew")
  @UseGuards(CsrfGuard)
  @RequirePermission("compliance", "create")
  @Header("Cache-Control", "private, no-store")
  renewComplianceDoc(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: RenewComplianceDocDto
  ) {
    return this.svc.renewComplianceDocument(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }

  @Post("compliance/royalty-transits")
  @UseGuards(CsrfGuard)
  @RequirePermission("compliance", "create")
  @Header("Cache-Control", "private, no-store")
  recordRoyaltyTransit(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RecordRoyaltyTransitDto
  ) {
    return this.svc.recordRoyaltyTransit(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }
}
