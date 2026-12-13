import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsNumberString, IsOptional, IsString } from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { ApprovalsService } from "./approvals.service";

class CreateRuleDto {
  @IsString()
  resource!: string;

  @IsNumberString()
  minAmount!: string;

  @IsString()
  requiredRoleCode!: string;
}

class RequestApprovalDto {
  @IsString()
  resource!: string;

  @IsString()
  resourceId!: string;

  @IsNumberString()
  amount!: string;
}

class DecideApprovalDto {
  @IsIn(["APPROVED", "REJECTED"])
  decision!: "APPROVED" | "REJECTED";

  @IsOptional()
  @IsString()
  remarks?: string;
}

@Controller("api/v1/approvals")
@UseGuards(AuthGuard, PermissionsGuard)
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @Get()
  @RequirePermission("approvals", "read")
  @Header("Cache-Control", "private, no-store")
  list(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.approvalsService.listPending(req.user.organizationId);
  }

  @Post("rules")
  @UseGuards(CsrfGuard)
  @RequirePermission("approvals", "manage")
  @Header("Cache-Control", "private, no-store")
  createRule(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateRuleDto
  ) {
    return this.approvalsService.createRule(
      req.user.organizationId,
      dto.resource,
      dto.minAmount,
      dto.requiredRoleCode
    );
  }

  @Post()
  @UseGuards(CsrfGuard)
  @RequirePermission("approvals", "create")
  @Header("Cache-Control", "private, no-store")
  request(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: RequestApprovalDto
  ) {
    return this.approvalsService.requestApproval(
      req.user.organizationId,
      req.user.userId,
      dto.resource,
      dto.resourceId,
      dto.amount
    );
  }

  @Post(":id/decide")
  @UseGuards(CsrfGuard)
  @RequirePermission("approvals", "approve")
  @Header("Cache-Control", "private, no-store")
  decide(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: DecideApprovalDto
  ) {
    return this.approvalsService.decideApproval(
      req.user.organizationId,
      id,
      req.user.userId,
      dto.decision,
      dto.remarks
    );
  }
}
