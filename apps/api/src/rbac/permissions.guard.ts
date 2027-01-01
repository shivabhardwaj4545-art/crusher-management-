import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Request } from "express";
import { AuthenticatedUser } from "../auth/auth.guard";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import {
  PERMISSION_KEY,
  REQUIRE_OWNER_KEY,
  RequiredPermission,
} from "./permissions.decorator";

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<
      RequiredPermission | undefined
    >(PERMISSION_KEY, [context.getHandler(), context.getClass()]);
    const requireOwner =
      this.reflector.getAllAndOverride<boolean | undefined>(
        REQUIRE_OWNER_KEY,
        [context.getHandler(), context.getClass()]
      ) === true;

    if (!required && !requireOwner) {
      return true;
    }

    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    const user = req.user;
    if (!user) {
      throw new ForbiddenException("Missing authenticated user context");
    }

    if (requireOwner) {
      const isOwner = await this.isOwnerUser(
        user.organizationId,
        user.userId
      );
      if (!isOwner) {
        throw new ForbiddenException(
          "Only the main OWNER account can edit or delete records"
        );
      }
    }

    if (!required) {
      return true;
    }

    const perms = await this.getUserPermissions(
      user.organizationId,
      user.userId
    );
    const needed = `${required.resource}:${required.action}`;
    const wildcard = `${required.resource}:*`;
    const superWildcard = `*:*`;

    if (
      perms.includes(superWildcard) ||
      perms.includes(wildcard) ||
      perms.includes(needed)
    ) {
      return true;
    }

    throw new ForbiddenException(
      `Insufficient permission: requires ${needed}`
    );
  }

  async isOwnerUser(
    organizationId: string,
    userId: string
  ): Promise<boolean> {
    const assignments = await this.prisma.runInTenantTransaction(
      organizationId,
      (tx) =>
        tx.userRoleAssignment.findMany({
          where: { organizationId, userId },
          include: {
            role: { select: { code: true } },
          },
        })
    );
    return assignments.some((a) => a.role.code === "OWNER");
  }

  async getUserPermissions(
    organizationId: string,
    userId: string
  ): Promise<string[]> {
    const cacheKey = RedisService.permKey(organizationId, userId);
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as string[];
      } catch {
        // Ignore malformed cache
      }
    }

    const assignments = await this.prisma.runInTenantTransaction(
      organizationId,
      (tx) =>
        tx.userRoleAssignment.findMany({
          where: { organizationId, userId },
          include: {
            role: {
              include: {
                permissions: true,
              },
            },
          },
        })
    );

    const set = new Set<string>();
    for (const assignment of assignments) {
      for (const perm of assignment.role.permissions) {
        set.add(`${perm.resource}:${perm.action}`);
      }
    }

    const list = Array.from(set);
    await this.redis.set(cacheKey, JSON.stringify(list), 120);
    return list;
  }
}
