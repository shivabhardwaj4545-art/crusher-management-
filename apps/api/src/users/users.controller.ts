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
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { UsersService } from "./users.service";

class CreateEmployeeLoginDto {
  @IsString()
  @MinLength(3)
  loginId!: string;

  @IsString()
  @MinLength(2)
  fullName!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsOptional()
  @IsString()
  departmentCode?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  projectIds?: string[];
}

class UpdateEmployeeLoginDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  projectIds?: string[];
}

@Controller("api/v1/users")
@UseGuards(AuthGuard, PermissionsGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermission("users", "manage")
  @Header("Cache-Control", "private, no-store")
  list(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("departmentCode") departmentCode?: string
  ) {
    return this.usersService.listEmployeeLogins(
      req.user.organizationId,
      departmentCode
    );
  }

  @Post()
  @UseGuards(CsrfGuard)
  @RequirePermission("users", "manage")
  @Header("Cache-Control", "private, no-store")
  create(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateEmployeeLoginDto
  ) {
    return this.usersService.createEmployeeLogin(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Patch(":id")
  @UseGuards(CsrfGuard)
  @RequirePermission("users", "manage")
  @Header("Cache-Control", "private, no-store")
  update(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string,
    @Body() dto: UpdateEmployeeLoginDto
  ) {
    return this.usersService.updateEmployeeLogin(
      req.user.organizationId,
      req.user.userId,
      id,
      dto
    );
  }
}
