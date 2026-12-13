import {
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { AuthenticatedUser, AuthGuard } from "../auth/auth.guard";
import { CsrfGuard } from "../auth/csrf.guard";
import { PrismaService } from "../prisma/prisma.service";

@Controller("api/v1/notifications")
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  list(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query("limit") limitParam?: string
  ) {
    const limit = Math.min(50, Math.max(1, Number(limitParam ?? 30) || 30));
    const orgId = req.user.organizationId;

    return this.prisma.runInTenantTransaction(orgId, (tx) =>
      tx.notification.findMany({
        where: { organizationId: orgId, userId: req.user.userId },
        orderBy: { createdAt: "desc" },
        take: limit,
      })
    );
  }

  @Patch("read-all")
  @UseGuards(CsrfGuard)
  @Header("Cache-Control", "private, no-store")
  markAllRead(@Req() req: Request & { user: AuthenticatedUser }) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, async (tx) => {
      const res = await tx.notification.updateMany({
        where: {
          organizationId: orgId,
          userId: req.user.userId,
          readAt: null,
        },
        data: { readAt: new Date() },
      });
      return { updated: res.count };
    });
  }

  @Patch(":id/read")
  @UseGuards(CsrfGuard)
  @Header("Cache-Control", "private, no-store")
  markOneRead(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param("id") id: string
  ) {
    const orgId = req.user.organizationId;
    return this.prisma.runInTenantTransaction(orgId, async (tx) => {
      await tx.notification.updateMany({
        where: {
          id,
          organizationId: orgId,
          userId: req.user.userId,
          readAt: null,
        },
        data: { readAt: new Date() },
      });
      return { id, read: true };
    });
  }
}
