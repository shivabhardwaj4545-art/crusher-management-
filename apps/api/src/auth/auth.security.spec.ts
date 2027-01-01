import {
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import * as argon2 from "argon2";
import jwt from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { CsrfGuard } from "./csrf.guard";
import { generateTotpCode, generateTotpSecret, verifyTotpCode } from "./totp";
import {
  PERMISSION_KEY,
  REQUIRE_OWNER_KEY,
} from "../rbac/permissions.decorator";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RedisService } from "../redis/redis.service";

function mockHttpContext(req: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({}),
    }),
    getHandler: () => (() => {}),
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

describe("Phase 1 Security Controls", () => {
  it("AuthGuard rejects requests without token (auth bypass blocked)", async () => {
    const redis = { get: vi.fn().mockResolvedValue(null) } as unknown as RedisService;
    const guard = new AuthGuard(redis);

    await expect(
      guard.canActivate(mockHttpContext({ cookies: {}, headers: {} }))
    ).rejects.toThrow(UnauthorizedException);
  });

  it("AuthGuard rejects revoked sessions in Redis", async () => {
    process.env.JWT_ACCESS_SECRET = "test-secret-key-min-32-chars-long";
    const token = jwt.sign(
      {
        userId: "u1",
        organizationId: "org1",
        email: "a@b.com",
        jti: "revoked-jti",
        sessionId: "s1",
      },
      process.env.JWT_ACCESS_SECRET
    );

    const redis = { get: vi.fn().mockResolvedValue("1") } as unknown as RedisService;
    const guard = new AuthGuard(redis);

    await expect(
      guard.canActivate(
        mockHttpContext({ cookies: { aikodx_access: token }, headers: {} })
      )
    ).rejects.toThrow("Session has been revoked");
  });

  it("CsrfGuard blocks cookie-authenticated POST without matching X-CSRF-Token", () => {
    const guard = new CsrfGuard();
    expect(() =>
      guard.canActivate(
        mockHttpContext({
          method: "POST",
          cookies: { aikodx_access: "abc", aikodx_csrf: "csrf-token-12345678" },
          headers: {},
        })
      )
    ).toThrow(ForbiddenException);

    expect(
      guard.canActivate(
        mockHttpContext({
          method: "POST",
          cookies: { aikodx_access: "abc", aikodx_csrf: "csrf-token-12345678" },
          headers: {
            "x-csrf-token": "csrf-token-12345678",
            origin: "http://localhost:3000",
          },
        })
      )
    ).toBe(true);
  });

  it("CsrfGuard permits same-origin proxied domains and blocks cross-origin attackers", () => {
    const guard = new CsrfGuard();
    const csrf = "csrf-token-12345678";

    expect(
      guard.canActivate(
        mockHttpContext({
          method: "POST",
          cookies: { aikodx_access: "abc", aikodx_csrf: csrf },
          headers: {
            "x-csrf-token": csrf,
            origin: "http://0ro1wzwrkri42zw4n0bff7jn.189.72.145.199.sslip.io",
            host: "0ro1wzwrkri42zw4n0bff7jn.189.72.145.199.sslip.io",
          },
        })
      )
    ).toBe(true);

    expect(
      guard.canActivate(
        mockHttpContext({
          method: "PATCH",
          cookies: { aikodx_access: "abc", aikodx_csrf: csrf },
          headers: {
            "x-csrf-token": csrf,
            origin: "https://erp.company.in",
            "x-forwarded-host": "erp.company.in",
            host: "api:4000",
          },
        })
      )
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        mockHttpContext({
          method: "POST",
          cookies: { aikodx_access: "abc", aikodx_csrf: csrf },
          headers: {
            "x-csrf-token": csrf,
            origin: "https://evil.com",
            host: "0ro1wzwrkri42zw4n0bff7jn.189.72.145.199.sslip.io",
          },
        })
      )
    ).toThrow("Origin not permitted");
  });

  it("PermissionsGuard blocks missing permissions and allows exact/wildcard", async () => {
    const reflector = {
      getAllAndOverride: () => ({ resource: "sessions", action: "manage" }),
    } as unknown as Reflector;

    const redis = {
      get: vi.fn().mockResolvedValue(JSON.stringify(["sessions:read"])),
      set: vi.fn(),
    } as unknown as RedisService;

    const guard = new PermissionsGuard(reflector, {} as never, redis);

    await expect(
      guard.canActivate(
        mockHttpContext({
          user: { userId: "u1", organizationId: "org1" },
        })
      )
    ).rejects.toThrow(ForbiddenException);

    const redisWildcard = {
      get: vi.fn().mockResolvedValue(JSON.stringify(["*:*"])),
      set: vi.fn(),
    } as unknown as RedisService;

    const ownerGuard = new PermissionsGuard(
      reflector,
      {} as never,
      redisWildcard
    );
    await expect(
      ownerGuard.canActivate(
        mockHttpContext({
          user: { userId: "u1", organizationId: "org1" },
        })
      )
    ).resolves.toBe(true);
  });

  it("AuthService.refresh revokes entire session family on token reuse", async () => {
    process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars";
    const refreshToken = jwt.sign(
      {
        userId: "u1",
        organizationId: "org1",
        familyId: "fam-1",
        jti: "jti-used",
      },
      process.env.JWT_REFRESH_SECRET
    );

    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const findMany = vi.fn().mockResolvedValue([{ jti: "jti-active" }]);
    const prisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          userSession: {
            findUnique: vi.fn().mockResolvedValue({
              id: "s1",
              userId: "u1",
              organizationId: "org1",
              familyId: "fam-1",
              jti: "jti-used",
              revokedAt: new Date(), // already rotated -> reuse!
              tokenHash: "mismatch",
              expiresAt: new Date(Date.now() + 60_000),
            }),
            findMany,
            updateMany,
          },
        })
      ),
    };

    const redis = { set: vi.fn() } as unknown as RedisService;
    const service = new AuthService(prisma as never, redis);

    await expect(service.refresh(refreshToken, {})).rejects.toThrow(
      "Refresh token reuse detected"
    );
    expect(updateMany).toHaveBeenCalled();
    expect(redis.set).toHaveBeenCalledWith(
      "sess:revoked:jti-active",
      "1",
      expect.any(Number)
    );
  });

  it("TOTP MFA generates and verifies 6-digit codes", () => {
    const secret = generateTotpSecret();
    const step = Math.floor(Date.now() / 1000 / 30);
    const code = generateTotpCode(secret, step);
    expect(verifyTotpCode(secret, code)).toBe(true);
    expect(verifyTotpCode(secret, "000000")).toBe(false);
  });

  it("AuthService.updateOwnCredentials rejects wrong current password and blocks duplicate email", async () => {
    const hash = await argon2.hash("OldSecret@123", { type: argon2.argon2id });
    const prisma = {
      user: { findFirst: vi.fn().mockResolvedValue({ id: "u-other" }) },
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          user: {
            findFirst: vi.fn().mockResolvedValue({
              id: "u1",
              organizationId: "org1",
              email: "owner@aikodx.local",
              fullName: "JB Groups",
              passwordHash: hash,
              mfaEnabled: false,
              roleAssignments: [{ role: { code: "OWNER" }, department: null }],
            }),
          },
        })
      ),
    };
    const service = new AuthService(prisma as never, { set: vi.fn() } as never);

    await expect(
      service.updateOwnCredentials(
        { userId: "u1", organizationId: "org1", email: "owner@aikodx.local", jti: "j1", sessionId: "s1" },
        { currentPassword: "WrongPassword", newPassword: "NewSecret@456" },
        {}
      )
    ).rejects.toThrow("Current password is incorrect");

    await expect(
      service.updateOwnCredentials(
        { userId: "u1", organizationId: "org1", email: "owner@aikodx.local", jti: "j1", sessionId: "s1" },
        { currentPassword: "OldSecret@123", email: "taken@jbelectronics.in" },
        {}
      )
    ).rejects.toThrow(ConflictException);
  });

  it("AuthService.updateOwnCredentials updates email/password, revokes prior sessions, and rotates tokens", async () => {
    process.env.JWT_ACCESS_SECRET = "test-access-secret-min-32-chars-ok";
    process.env.JWT_REFRESH_SECRET = "test-refresh-secret-min-32-chars-ok";
    const oldHash = await argon2.hash("OldSecret@123", { type: argon2.argon2id });
    const userUpdate = vi.fn().mockImplementation(async ({ data }) => ({
      id: "u1",
      organizationId: "org1",
      email: data.email ?? "owner@aikodx.local",
      fullName: data.fullName ?? "JB Groups",
      passwordHash: data.passwordHash ?? oldHash,
      mfaEnabled: false,
    }));
    const sessionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const sessionCreate = vi.fn().mockResolvedValue({ id: "s-new" });
    const auditCreate = vi.fn().mockResolvedValue({ id: "a1" });

    const prisma = {
      user: { findFirst: vi.fn().mockResolvedValue(null) },
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          user: {
            findFirst: vi.fn().mockResolvedValue({
              id: "u1",
              organizationId: "org1",
              email: "owner@aikodx.local",
              fullName: "JB Groups",
              passwordHash: oldHash,
              mfaEnabled: false,
              roleAssignments: [{ role: { code: "OWNER" }, department: null }],
            }),
            update: userUpdate,
          },
          userSession: {
            findMany: vi.fn().mockResolvedValue([{ id: "s-old", jti: "jti-old" }]),
            updateMany: sessionUpdateMany,
            create: sessionCreate,
          },
          auditLog: { create: auditCreate },
        })
      ),
    };
    const redis = { set: vi.fn().mockResolvedValue("OK") };
    const service = new AuthService(prisma as never, redis as never);

    const res = await service.updateOwnCredentials(
      { userId: "u1", organizationId: "org1", email: "owner@aikodx.local", jti: "jti-old", sessionId: "s-old" },
      {
        currentPassword: "OldSecret@123",
        email: "admin@jbelectronics.in",
        fullName: "JB Admin",
        newPassword: "NewSecret@789",
      },
      {}
    );

    expect(res.user.email).toBe("admin@jbelectronics.in");
    expect(res.user.fullName).toBe("JB Admin");
    expect(userUpdate).toHaveBeenCalled();
    const updateArg = userUpdate.mock.calls[0][0].data;
    expect(await argon2.verify(updateArg.passwordHash, "NewSecret@789")).toBe(true);
    expect(sessionUpdateMany).toHaveBeenCalled();
    expect(redis.set).toHaveBeenCalledWith("sess:revoked:jti-old", "1", 900);
    expect(sessionCreate).toHaveBeenCalled();
    expect(auditCreate).toHaveBeenCalled();
  });

  it("PermissionsGuard enforces @RequireOwner() strictly for OWNER role only", async () => {
    const reflector = {
      getAllAndOverride: vi.fn((key: string) => {
        if (key === REQUIRE_OWNER_KEY) return true;
        if (key === PERMISSION_KEY) return { resource: "crusher_sales", action: "update" };
        return undefined;
      }),
    } as unknown as Reflector;
    const redis = {
      get: vi.fn().mockResolvedValue(JSON.stringify(["*:*"])),
    } as unknown as RedisService;

    const nonOwnerPrisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          userRoleAssignment: {
            findMany: vi.fn().mockResolvedValue([{ role: { code: "CRUSHER_MANAGER" } }]),
          },
        })
      ),
    };
    const nonOwnerGuard = new PermissionsGuard(reflector, nonOwnerPrisma as never, redis);
    await expect(
      nonOwnerGuard.canActivate(
        mockHttpContext({
          user: { userId: "u-mgr", organizationId: "org-1", email: "crusher.emp1", jti: "j1", sessionId: "s1" },
        })
      )
    ).rejects.toThrow("Only the main OWNER account can edit or delete records");

    const ownerPrisma = {
      runInTenantTransaction: vi.fn(async (_orgId, fn) =>
        fn({
          userRoleAssignment: {
            findMany: vi.fn().mockResolvedValue([{ role: { code: "OWNER" } }]),
          },
        })
      ),
    };
    const ownerGuard = new PermissionsGuard(reflector, ownerPrisma as never, redis);
    await expect(
      ownerGuard.canActivate(
        mockHttpContext({
          user: { userId: "u-own", organizationId: "org-1", email: "owner@jbgroups", jti: "j2", sessionId: "s2" },
        })
      )
    ).resolves.toBe(true);
  });
});
