import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Type } from "class-transformer";
import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { ProjectsService } from "./projects.service";

class CreateProjectDto {
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsString()
  departmentCode?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsString()
  code?: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsNumberString()
  budgetAmount?: string;

  @IsOptional()
  @IsIn(["ACTIVE", "ON_HOLD", "COMPLETED"])
  status?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  deadlineDate?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID()
  defaultWarehouseId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  assignedUserIds?: string[];
}

class UpdateProjectDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsIn(["ACTIVE", "ON_HOLD", "COMPLETED"])
  status?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string | null;

  @IsOptional()
  @IsDateString()
  deadlineDate?: string | null;

  @IsOptional()
  @IsString()
  location?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsNumberString()
  budgetAmount?: string;

  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  assignedUserIds?: string[];
}

class AddBoqDto {
  @IsUUID()
  unitId!: string;

  @IsString()
  itemCode!: string;

  @IsString()
  description!: string;

  @IsNumberString()
  plannedQty!: string;

  @IsNumberString()
  unitRate!: string;
}

class DprUsageDto {
  @IsOptional()
  @IsUUID()
  materialId?: string;

  @IsOptional()
  @IsString()
  materialName?: string;

  @IsOptional()
  @IsString()
  unitLabel?: string;

  @IsOptional()
  @IsUUID()
  boqItemId?: string;

  @IsNumberString()
  quantityUsed!: string;
}

class SubmitDprDto {
  @IsUUID()
  projectId!: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsDateString()
  reportDate!: string;

  @IsString()
  workSummary!: string;

  @IsOptional()
  @IsString()
  tomorrowPlan?: string;

  @IsOptional()
  @IsString()
  otherDetails?: string;

  @IsInt()
  @Min(0)
  labourCount!: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DprUsageDto)
  usages!: DprUsageDto[];
}

@Controller("api/v1/projects")
@UseGuards(AuthGuard, PermissionsGuard)
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  @RequirePermission("projects", "read")
  @Header("Cache-Control", "private, no-store")
  list(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("departmentId") departmentId?: string,
    @Query("departmentCode") departmentCode?: string
  ) {
    return this.projectsService.listProjects(
      req.user.organizationId,
      departmentId,
      departmentCode
    );
  }

  @Post()
  @UseGuards(CsrfGuard)
  @RequirePermission("projects", "manage")
  @Header("Cache-Control", "private, no-store")
  create(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateProjectDto
  ) {
    return this.projectsService.createProject(req.user.organizationId, dto);
  }

  @Patch(":id")
  @UseGuards(CsrfGuard)
  @RequirePermission("projects", "manage")
  @Header("Cache-Control", "private, no-store")
  update(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") projectId: string,
    @Body() dto: UpdateProjectDto
  ) {
    return this.projectsService.updateProject(
      req.user.organizationId,
      projectId,
      dto
    );
  }

  @Post(":id/boq")
  @UseGuards(CsrfGuard)
  @RequirePermission("projects", "manage")
  @Header("Cache-Control", "private, no-store")
  addBoq(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") projectId: string,
    @Body() dto: AddBoqDto
  ) {
    return this.projectsService.addBoqItem(
      req.user.organizationId,
      projectId,
      dto.unitId,
      dto.itemCode,
      dto.description,
      dto.plannedQty,
      dto.unitRate
    );
  }

  @Get("dprs")
  @RequirePermission("dpr", "read")
  @Header("Cache-Control", "private, no-store")
  listDprs(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("projectId") projectId?: string,
    @Query("departmentCode") departmentCode?: string
  ) {
    return this.projectsService.listDprs(
      req.user.organizationId,
      projectId,
      departmentCode
    );
  }

  @Post("dprs")
  @UseGuards(CsrfGuard)
  @RequirePermission("dpr", "create")
  @Header("Cache-Control", "private, no-store")
  submitDpr(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: SubmitDprDto
  ) {
    return this.projectsService.submitDpr(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post("dprs/:dprId/approve")
  @UseGuards(CsrfGuard)
  @RequirePermission("dpr", "approve")
  @Header("Cache-Control", "private, no-store")
  approveDpr(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("dprId") dprId: string
  ) {
    return this.projectsService.approveDpr(
      req.user.organizationId,
      dprId,
      req.user.userId
    );
  }
}
