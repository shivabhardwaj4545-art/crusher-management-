import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Type } from "class-transformer";
import {
  IsArray,
  IsDateString,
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
  @IsUUID()
  departmentId!: string;

  @IsUUID()
  branchId!: string;

  @IsString()
  code!: string;

  @IsString()
  name!: string;

  @IsNumberString()
  budgetAmount!: string;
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
  @IsUUID()
  materialId!: string;

  @IsOptional()
  @IsUUID()
  boqItemId?: string;

  @IsNumberString()
  quantityUsed!: string;
}

class SubmitDprDto {
  @IsUUID()
  projectId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsDateString()
  reportDate!: string;

  @IsString()
  workSummary!: string;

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
    @Query("departmentId") departmentId?: string
  ) {
    return this.projectsService.listProjects(
      req.user.organizationId,
      departmentId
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
    return this.projectsService.createProject(
      req.user.organizationId,
      dto.departmentId,
      dto.branchId,
      dto.code,
      dto.name,
      dto.budgetAmount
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
    @Query("projectId") projectId?: string
  ) {
    return this.projectsService.listDprs(req.user.organizationId, projectId);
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
