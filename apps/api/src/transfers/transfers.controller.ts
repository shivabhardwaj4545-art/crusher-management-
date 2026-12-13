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
import { Type } from "class-transformer";
import {
  IsArray,
  IsNumberString,
  IsUUID,
  ValidateNested,
} from "class-validator";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { RequirePermission } from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { TransfersService } from "./transfers.service";

class TransferItemDto {
  @IsUUID()
  materialId!: string;

  @IsNumberString()
  requestedQty!: string;
}

class CreateTransferDto {
  @IsUUID()
  fromDeptId!: string;

  @IsUUID()
  toDeptId!: string;

  @IsUUID()
  fromWarehouseId!: string;

  @IsUUID()
  toWarehouseId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TransferItemDto)
  items!: TransferItemDto[];
}

@Controller("api/v1/transfers")
@UseGuards(AuthGuard, PermissionsGuard)
export class TransfersController {
  constructor(private readonly transfersService: TransfersService) {}

  @Get()
  @RequirePermission("transfers", "read")
  @Header("Cache-Control", "private, no-store")
  list(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.transfersService.listTransfers(req.user.organizationId);
  }

  @Post()
  @UseGuards(CsrfGuard)
  @RequirePermission("transfers", "create")
  @Header("Cache-Control", "private, no-store")
  create(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: CreateTransferDto
  ) {
    return this.transfersService.createTransfer(
      req.user.organizationId,
      req.user.userId,
      dto
    );
  }

  @Post(":id/approve")
  @UseGuards(CsrfGuard)
  @RequirePermission("transfers", "approve")
  @Header("Cache-Control", "private, no-store")
  approve(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.transfersService.approveTransfer(
      req.user.organizationId,
      id,
      req.user.userId
    );
  }

  @Post(":id/dispatch")
  @UseGuards(CsrfGuard)
  @RequirePermission("transfers", "manage")
  @Header("Cache-Control", "private, no-store")
  dispatch(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.transfersService.dispatchTransfer(
      req.user.organizationId,
      id,
      req.user.userId
    );
  }

  @Post(":id/receive")
  @UseGuards(CsrfGuard)
  @RequirePermission("transfers", "manage")
  @Header("Cache-Control", "private, no-store")
  receive(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    return this.transfersService.receiveTransfer(
      req.user.organizationId,
      id,
      req.user.userId
    );
  }
}
