import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import * as argon2 from "argon2";
import { createHash, randomUUID } from "crypto";
import jwt from "jsonwebtoken";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { AuthenticatedUser } from "./auth.guard";
import { generateTotpSecret, verifyTotpCode } from "./totp";

interface LoginMeta {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

function sha256(val: string): string {
  return createHash("sha256").update(val).digest("hex");
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  async login(
    email: string,
    password: string,
    mfaCode: string | undefined,
    meta: LoginMeta
  ) {
    const normalizedEmail = email.trim().toLowerCase();
    // Lookup user by email (in multi-org, email+org or unique email)
    const user = await this.prisma.user.findFirst({
      where: { email: normalizedEmail, isActive: true },
      include: {
        roleAssignments: {
          include: {
            role: true,
            department: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    if (!user) {
      // Never reveal whether an account exists
      throw new UnauthorizedException("Invalid credentials");
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.recordLoginAttempt(
        user.organizationId,
        user.id,
        normalizedEmail,
        false,
        "account_locked",
        meta
      );
      throw new UnauthorizedException("Invalid credentials");
    }

    const validPassword = await argon2.verify(user.passwordHash, password);
    if (!validPassword) {
      const nextFailures = user.failedLoginAttempts + 1;
      const shouldLock = nextFailures >= MAX_FAILED_ATTEMPTS;

      await this.prisma.runInTenantTransaction(user.organizationId, (tx) =>
        tx.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: nextFailures,
            lockedUntil: shouldLock
              ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000)
              : null,
          },
        })
      );

      await this.recordLoginAttempt(
        user.organizationId,
        user.id,
        normalizedEmail,
        false,
        shouldLock ? "locked_threshold_reached" : "bad_password",
        meta
      );
      throw new UnauthorizedException("Invalid credentials");
    }

    // Check TOTP MFA if enabled
    if (user.mfaEnabled) {
      if (!mfaCode) {
        return {
          mfaRequired: true as const,
        };
      }
      if (!user.mfaSecret || !verifyTotpCode(user.mfaSecret, mfaCode)) {
        await this.recordLoginAttempt(
          user.organizationId,
          user.id,
          normalizedEmail,
          false,
          "invalid_mfa",
          meta
        );
        throw new UnauthorizedException("Invalid MFA code");
      }
    }

    // Reset failure counter & create session
    const familyId = randomUUID();
    const jti = randomUUID();
    const refreshToken = this.signRefreshToken({
      userId: user.id,
      organizationId: user.organizationId,
      familyId,
      jti,
    });

    const session = await this.prisma.runInTenantTransaction(
      user.organizationId,
      async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: 0, lockedUntil: null },
        });

        const created = await tx.userSession.create({
          data: {
            organizationId: user.organizationId,
            userId: user.id,
            familyId,
            jti,
            tokenHash: sha256(refreshToken),
            ipAddress: meta.ipAddress?.slice(0, 64),
            userAgent: meta.userAgent?.slice(0, 256),
            expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
          },
        });

        await tx.loginHistory.create({
          data: {
            organizationId: user.organizationId,
            userId: user.id,
            email: normalizedEmail,
            success: true,
            ipAddress: meta.ipAddress?.slice(0, 64),
            userAgent: meta.userAgent?.slice(0, 256),
          },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "auth.login",
            resource: "user_sessions",
            resourceId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress?.slice(0, 64),
            userAgent: meta.userAgent?.slice(0, 256),
          },
        });

        return created;
      }
    );

    const accessToken = this.signAccessToken({
      userId: user.id,
      organizationId: user.organizationId,
      email: user.email,
      jti,
      sessionId: session.id,
    });

    const roles = user.roleAssignments.map((r) => r.role.code);
    const deptAssignment = user.roleAssignments.find((r) => r.department);
    const isSiteEmployee =
      roles.includes("SITE_EMPLOYEE") &&
      !roles.includes("OWNER") &&
      !roles.includes("ADMIN");

    return {
      mfaRequired: false as const,
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        organizationId: user.organizationId,
        mfaEnabled: user.mfaEnabled,
        roles,
        department: deptAssignment?.department ?? null,
        isSiteEmployee,
      },
    };
  }

  async refresh(refreshToken: string, meta: LoginMeta) {
    const refreshSecret = process.env.JWT_REFRESH_SECRET;
    if (!refreshSecret) {
      throw new UnauthorizedException("Refresh configuration missing");
    }

    let decoded: {
      userId: string;
      organizationId: string;
      familyId: string;
      jti: string;
    };
    try {
      decoded = jwt.verify(refreshToken, refreshSecret) as typeof decoded;
    } catch {
      throw new UnauthorizedException("Invalid or expired refresh token");
    }

    const existing = await this.prisma.runInTenantTransaction(
      decoded.organizationId,
      (tx) =>
        tx.userSession.findUnique({
          where: { jti: decoded.jti },
          include: { user: true },
        })
    );

    // Refresh-token reuse detection: if revoked or hash mismatch, revoke entire family!
    if (
      !existing ||
      existing.revokedAt !== null ||
      existing.tokenHash !== sha256(refreshToken) ||
      existing.expiresAt < new Date()
    ) {
      await this.revokeSessionFamily(decoded.organizationId, decoded.familyId);
      throw new UnauthorizedException(
        "Refresh token reuse detected; session family revoked"
      );
    }

    const newJti = randomUUID();
    const nextRefreshToken = this.signRefreshToken({
      userId: existing.userId,
      organizationId: existing.organizationId,
      familyId: existing.familyId,
      jti: newJti,
    });

    const newSession = await this.prisma.runInTenantTransaction(
      existing.organizationId,
      async (tx) => {
        await tx.userSession.update({
          where: { id: existing.id },
          data: { revokedAt: new Date() },
        });

        return tx.userSession.create({
          data: {
            organizationId: existing.organizationId,
            userId: existing.userId,
            familyId: existing.familyId,
            jti: newJti,
            tokenHash: sha256(nextRefreshToken),
            ipAddress: meta.ipAddress?.slice(0, 64),
            userAgent: meta.userAgent?.slice(0, 256),
            expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
          },
        });
      }
    );

    await this.redis.set(
      RedisService.revokedSessionKey(existing.jti),
      "1",
      ACCESS_TTL_SECONDS
    );

    const accessToken = this.signAccessToken({
      userId: existing.userId,
      organizationId: existing.organizationId,
      email: existing.user.email,
      jti: newJti,
      sessionId: newSession.id,
    });

    return { accessToken, refreshToken: nextRefreshToken };
  }

  async logout(user: AuthenticatedUser, meta: LoginMeta) {
    await this.prisma.runInTenantTransaction(
      user.organizationId,
      async (tx) => {
        await tx.userSession.updateMany({
          where: {
            organizationId: user.organizationId,
            userId: user.userId,
            jti: user.jti,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            actorId: user.userId,
            action: "auth.logout",
            resource: "user_sessions",
            resourceId: user.sessionId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress?.slice(0, 64),
            userAgent: meta.userAgent?.slice(0, 256),
          },
        });
      }
    );

    await this.redis.set(
      RedisService.revokedSessionKey(user.jti),
      "1",
      ACCESS_TTL_SECONDS
    );
  }

  async getProfile(authUser: AuthenticatedUser) {
    const dbUser = await this.prisma.runInTenantTransaction(
      authUser.organizationId,
      (tx) =>
        tx.user.findFirst({
          where: { id: authUser.userId, organizationId: authUser.organizationId, isActive: true },
          include: {
            roleAssignments: {
              include: {
                role: { include: { permissions: true } },
                department: { select: { id: true, code: true, name: true } },
              },
            },
          },
        })
    );

    if (!dbUser) {
      throw new UnauthorizedException("User account inactive or missing");
    }

    const roles = dbUser.roleAssignments.map((r) => r.role.code);
    const deptAssignment = dbUser.roleAssignments.find((r) => r.department);
    const isSiteEmployee =
      roles.includes("SITE_EMPLOYEE") &&
      !roles.includes("OWNER") &&
      !roles.includes("ADMIN");

    const permSet = new Set<string>();
    for (const assignment of dbUser.roleAssignments) {
      for (const p of assignment.role.permissions) {
        permSet.add(`${p.resource}:${p.action}`);
      }
    }

    return {
      ...authUser,
      email: dbUser.email,
      fullName: dbUser.fullName,
      roles,
      permissions: Array.from(permSet),
      department: deptAssignment?.department ?? null,
      isSiteEmployee,
    };
  }

  async updateOwnCredentials(
    authUser: AuthenticatedUser,
    input: {
      currentPassword: string;
      email?: string;
      fullName?: string;
      newPassword?: string;
    },
    meta: LoginMeta
  ) {
    const nextEmail = input.email?.trim().toLowerCase();
    const nextFullName = input.fullName?.trim();
    const nextPassword = input.newPassword;

    if (!nextEmail && !nextFullName && !nextPassword) {
      throw new BadRequestException(
        "Provide a new login email/ID, name, or password to update"
      );
    }

    if (nextEmail !== undefined && nextEmail.length < 3) {
      throw new BadRequestException("Login ID / Email must be at least 3 characters");
    }

    if (nextFullName !== undefined && nextFullName.length < 2) {
      throw new BadRequestException("Display name must be at least 2 characters");
    }

    if (nextPassword !== undefined && nextPassword.length < 6) {
      throw new BadRequestException("New password must be at least 6 characters");
    }

    const existingUser = await this.prisma.runInTenantTransaction(
      authUser.organizationId,
      (tx) =>
        tx.user.findFirst({
          where: {
            id: authUser.userId,
            organizationId: authUser.organizationId,
            isActive: true,
          },
          include: {
            roleAssignments: {
              include: {
                role: true,
                department: { select: { id: true, code: true, name: true } },
              },
            },
          },
        })
    );

    if (!existingUser) {
      throw new UnauthorizedException("User account inactive or missing");
    }

    const passwordMatches = await argon2.verify(
      existingUser.passwordHash,
      input.currentPassword
    );
    if (!passwordMatches) {
      throw new UnauthorizedException("Current password is incorrect");
    }

    const emailChanged = Boolean(nextEmail && nextEmail !== existingUser.email);
    const nameChanged = Boolean(
      nextFullName && nextFullName !== existingUser.fullName
    );
    const passwordChanged = Boolean(nextPassword);

    if (!emailChanged && !nameChanged && !passwordChanged) {
      throw new BadRequestException("No credential changes detected");
    }

    if (emailChanged && nextEmail) {
      const conflict = await this.prisma.user.findFirst({
        where: {
          email: nextEmail,
          id: { not: existingUser.id },
        },
        select: { id: true },
      });
      if (conflict) {
        throw new ConflictException(
          "Another account already uses that Login ID / Email"
        );
      }
    }

    const nextPasswordHash = nextPassword
      ? await argon2.hash(nextPassword, { type: argon2.argon2id })
      : undefined;

    const familyId = randomUUID();
    const jti = randomUUID();
    const refreshToken = this.signRefreshToken({
      userId: existingUser.id,
      organizationId: existingUser.organizationId,
      familyId,
      jti,
    });

    const { updatedUser, newSession, revokedJtis } =
      await this.prisma.runInTenantTransaction(
        existingUser.organizationId,
        async (tx) => {
          const updated = await tx.user.update({
            where: { id: existingUser.id },
            data: {
              ...(emailChanged && nextEmail ? { email: nextEmail } : {}),
              ...(nameChanged && nextFullName ? { fullName: nextFullName } : {}),
              ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
              failedLoginAttempts: 0,
              lockedUntil: null,
              version: { increment: 1 },
            },
          });

          const priorActive = await tx.userSession.findMany({
            where: {
              organizationId: existingUser.organizationId,
              userId: existingUser.id,
              revokedAt: null,
            },
            select: { id: true, jti: true },
          });

          if (priorActive.length > 0) {
            await tx.userSession.updateMany({
              where: {
                id: { in: priorActive.map((s) => s.id) },
              },
              data: { revokedAt: new Date() },
            });
          }

          const createdSession = await tx.userSession.create({
            data: {
              organizationId: existingUser.organizationId,
              userId: existingUser.id,
              familyId,
              jti,
              tokenHash: sha256(refreshToken),
              ipAddress: meta.ipAddress?.slice(0, 64),
              userAgent: meta.userAgent?.slice(0, 256),
              expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
            },
          });

          await tx.auditLog.create({
            data: {
              organizationId: existingUser.organizationId,
              actorId: existingUser.id,
              action: "auth.credentials.updated",
              resource: "users",
              resourceId: existingUser.id,
              requestId: meta.requestId,
              ipAddress: meta.ipAddress?.slice(0, 64),
              userAgent: meta.userAgent?.slice(0, 256),
              metadata: {
                emailChanged,
                nameChanged,
                passwordChanged,
              },
            },
          });

          return {
            updatedUser: updated,
            newSession: createdSession,
            revokedJtis: priorActive.map((s) => s.jti),
          };
        }
      );

    await Promise.all(
      revokedJtis.map((oldJti) =>
        this.redis.set(
          RedisService.revokedSessionKey(oldJti),
          "1",
          ACCESS_TTL_SECONDS
        )
      )
    );

    const accessToken = this.signAccessToken({
      userId: updatedUser.id,
      organizationId: updatedUser.organizationId,
      email: updatedUser.email,
      jti,
      sessionId: newSession.id,
    });

    const roles = existingUser.roleAssignments.map((r) => r.role.code);
    const deptAssignment = existingUser.roleAssignments.find((r) => r.department);
    const isSiteEmployee =
      roles.includes("SITE_EMPLOYEE") &&
      !roles.includes("OWNER") &&
      !roles.includes("ADMIN");

    return {
      accessToken,
      refreshToken,
      user: {
        id: updatedUser.id,
        email: updatedUser.email,
        fullName: updatedUser.fullName,
        organizationId: updatedUser.organizationId,
        mfaEnabled: updatedUser.mfaEnabled,
        roles,
        department: deptAssignment?.department ?? null,
        isSiteEmployee,
      },
    };
  }

  async listSessions(user: AuthenticatedUser) {
    return this.prisma.runInTenantTransaction(user.organizationId, (tx) =>
      tx.userSession.findMany({
        where: {
          organizationId: user.organizationId,
          userId: user.userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: {
          id: true,
          jti: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
          expiresAt: true,
        },
        orderBy: { createdAt: "desc" },
      })
    );
  }

  async revokeSessionById(user: AuthenticatedUser, sessionId: string) {
    const target = await this.prisma.runInTenantTransaction(
      user.organizationId,
      (tx) =>
        tx.userSession.findFirst({
          where: {
            id: sessionId,
            organizationId: user.organizationId,
            userId: user.userId,
          },
        })
    );

    if (!target) {
      throw new ForbiddenException("Session not found");
    }

    await this.prisma.runInTenantTransaction(user.organizationId, (tx) =>
      tx.userSession.update({
        where: { id: target.id },
        data: { revokedAt: new Date() },
      })
    );

    await this.redis.set(
      RedisService.revokedSessionKey(target.jti),
      "1",
      ACCESS_TTL_SECONDS
    );
    return { revoked: true };
  }

  async setupMfa(user: AuthenticatedUser) {
    const secret = generateTotpSecret();
    await this.prisma.runInTenantTransaction(user.organizationId, (tx) =>
      tx.user.update({
        where: { id: user.userId },
        data: { mfaSecret: secret },
      })
    );

    const otpauthUrl = `otpauth://totp/JB_Electronics:${encodeURIComponent(
      user.email
    )}?secret=${secret}&issuer=JB+Electronics`;

    return { secret, otpauthUrl };
  }

  async enableMfa(user: AuthenticatedUser, code: string) {
    const dbUser = await this.prisma.runInTenantTransaction(
      user.organizationId,
      (tx) => tx.user.findUnique({ where: { id: user.userId } })
    );

    if (!dbUser?.mfaSecret || !verifyTotpCode(dbUser.mfaSecret, code)) {
      throw new UnauthorizedException("Invalid MFA verification code");
    }

    await this.prisma.runInTenantTransaction(user.organizationId, (tx) =>
      tx.user.update({
        where: { id: user.userId },
        data: { mfaEnabled: true },
      })
    );

    return { mfaEnabled: true };
  }

  private async revokeSessionFamily(organizationId: string, familyId: string) {
    const sessions = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const list = await tx.userSession.findMany({
          where: { organizationId, familyId, revokedAt: null },
        });
        await tx.userSession.updateMany({
          where: { organizationId, familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return list;
      }
    );

    await Promise.all(
      sessions.map((s) =>
        this.redis.set(
          RedisService.revokedSessionKey(s.jti),
          "1",
          ACCESS_TTL_SECONDS
        )
      )
    );
  }

  private async recordLoginAttempt(
    organizationId: string,
    userId: string | null,
    email: string,
    success: boolean,
    reason: string,
    meta: LoginMeta
  ) {
    await this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.loginHistory.create({
        data: {
          organizationId,
          userId,
          email,
          success,
          reason,
          ipAddress: meta.ipAddress?.slice(0, 64),
          userAgent: meta.userAgent?.slice(0, 256),
        },
      })
    );
  }

  private signAccessToken(payload: AuthenticatedUser): string {
    const secret = process.env.JWT_ACCESS_SECRET ?? "dev-access-secret-change";
    return jwt.sign(payload, secret, { expiresIn: ACCESS_TTL_SECONDS });
  }

  private signRefreshToken(payload: {
    userId: string;
    organizationId: string;
    familyId: string;
    jti: string;
  }): string {
    const secret = process.env.JWT_REFRESH_SECRET ?? "dev-refresh-secret-change";
    return jwt.sign(payload, secret, { expiresIn: REFRESH_TTL_SECONDS });
  }
}
