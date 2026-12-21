import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import * as argon2 from "argon2";
import { Prisma } from "@prisma/client";
import { CRUSHER_ROLE_DEFINITIONS } from "../crusher-config/crusher-rbac.constants";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";

const DEPARTMENT_ROLE_CODES = CRUSHER_ROLE_DEFINITIONS.map((r) => r.code);

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  async listEmployeeLogins(organizationId: string, departmentCode?: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const users = await tx.user.findMany({
        where: {
          organizationId,
          roleAssignments: {
            some: {
              role: { code: "SITE_EMPLOYEE" },
              ...(departmentCode
                ? { department: { code: departmentCode.toUpperCase() } }
                : {}),
            },
          },
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          isActive: true,
          createdAt: true,
          roleAssignments: {
            select: {
              department: { select: { id: true, code: true, name: true } },
              role: { select: { code: true, name: true } },
            },
          },
          projectAssignments: {
            select: {
              project: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  status: true,
                  department: { select: { code: true, name: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      });

      return users.map((u) => ({
        id: u.id,
        loginId: u.email,
        fullName: u.fullName,
        isActive: u.isActive,
        createdAt: u.createdAt,
        department: u.roleAssignments.find((r) => r.department)?.department ?? null,
        assignedProjects: u.projectAssignments.map((pa) => pa.project),
      }));
    });
  }

  async createEmployeeLogin(
    organizationId: string,
    actorId: string,
    input: {
      loginId: string;
      fullName: string;
      password: string;
      departmentCode?: string;
      departmentId?: string;
      projectIds?: string[];
    }
  ) {
    const normalizedLoginId = input.loginId.trim().toLowerCase();
    if (normalizedLoginId.length < 3) {
      throw new BadRequestException("Login ID must be at least 3 characters");
    }

    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
    });

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.user.findFirst({
        where: { email: normalizedLoginId },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(
          `Login ID "${normalizedLoginId}" is already in use`
        );
      }

      const department = input.departmentId
        ? await tx.department.findFirst({
            where: { id: input.departmentId, organizationId },
          })
        : input.departmentCode
          ? await tx.department.findFirst({
              where: {
                organizationId,
                code: input.departmentCode.trim().toUpperCase(),
              },
            })
          : null;

      if (!department) {
        throw new BadRequestException("Valid department is required");
      }

      // Ensure SITE_EMPLOYEE role and minimal permissions exist
      const siteRole = await tx.role.upsert({
        where: {
          organizationId_code: { organizationId, code: "SITE_EMPLOYEE" },
        },
        update: {},
        create: {
          organizationId,
          code: "SITE_EMPLOYEE",
          name: "Site Employee",
          isSystem: true,
          requiresMfa: false,
        },
      });

      for (const action of ["read", "create"]) {
        await tx.rolePermission.upsert({
          where: {
            roleId_resource_action: {
              roleId: siteRole.id,
              resource: "site_updates",
              action,
            },
          },
          update: {},
          create: {
            organizationId,
            roleId: siteRole.id,
            resource: "site_updates",
            action,
          },
        });
      }

      const createdUser = await tx.user.create({
        data: {
          organizationId,
          email: normalizedLoginId,
          fullName: input.fullName.trim(),
          passwordHash,
          isActive: true,
        },
      });

      await tx.userRoleAssignment.create({
        data: {
          organizationId,
          userId: createdUser.id,
          roleId: siteRole.id,
          departmentId: department.id,
        },
      });

      const validProjectIds = input.projectIds?.length
        ? (
            await tx.project.findMany({
              where: {
                organizationId,
                id: { in: input.projectIds },
              },
              select: { id: true },
            })
          ).map((p) => p.id)
        : [];

      if (validProjectIds.length > 0) {
        await tx.projectAssignment.createMany({
          data: validProjectIds.map((projectId) => ({
            organizationId,
            projectId,
            userId: createdUser.id,
          })),
          skipDuplicates: true,
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "user.employee_login.created",
          resource: "users",
          resourceId: createdUser.id,
          metadata: {
            loginId: normalizedLoginId,
            departmentCode: department.code,
            projectCount: validProjectIds.length,
          },
        },
      });

      return {
        id: createdUser.id,
        loginId: createdUser.email,
        fullName: createdUser.fullName,
        isActive: createdUser.isActive,
        department: {
          id: department.id,
          code: department.code,
          name: department.name,
        },
        assignedProjectIds: validProjectIds,
      };
    });
  }

  async updateEmployeeLogin(
    organizationId: string,
    actorId: string,
    userId: string,
    input: {
      fullName?: string;
      password?: string;
      isActive?: boolean;
      projectIds?: string[];
    }
  ) {
    const newPasswordHash = input.password
      ? await argon2.hash(input.password, { type: argon2.argon2id })
      : undefined;

    const { updated, revokedJtis } = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const target = await tx.user.findFirst({
          where: { id: userId, organizationId },
          include: {
            roleAssignments: { include: { role: true } },
          },
        });

        if (!target) {
          throw new NotFoundException("Employee login not found");
        }

        const isSiteEmployee = target.roleAssignments.some(
          (r) => r.role.code === "SITE_EMPLOYEE"
        );
        if (!isSiteEmployee) {
          throw new BadRequestException(
            "Only site employee logins can be modified here"
          );
        }

        const user = await tx.user.update({
          where: { id: target.id },
          data: {
            ...(input.fullName !== undefined
              ? { fullName: input.fullName.trim() }
              : {}),
            ...(newPasswordHash !== undefined
              ? { passwordHash: newPasswordHash }
              : {}),
            ...(input.isActive !== undefined
              ? { isActive: input.isActive }
              : {}),
          },
          select: {
            id: true,
            email: true,
            fullName: true,
            isActive: true,
          },
        });

        if (input.projectIds !== undefined) {
          await tx.projectAssignment.deleteMany({
            where: { organizationId, userId: target.id },
          });

          if (input.projectIds.length > 0) {
            const validProjects = await tx.project.findMany({
              where: { organizationId, id: { in: input.projectIds } },
              select: { id: true },
            });
            if (validProjects.length > 0) {
              await tx.projectAssignment.createMany({
                data: validProjects.map((p) => ({
                  organizationId,
                  projectId: p.id,
                  userId: target.id,
                })),
                skipDuplicates: true,
              });
            }
          }
        }

        let jtis: string[] = [];
        if (input.isActive === false || newPasswordHash !== undefined) {
          const activeSessions = await tx.userSession.findMany({
            where: { organizationId, userId: target.id, revokedAt: null },
            select: { jti: true },
          });
          jtis = activeSessions.map((s) => s.jti);
          if (jtis.length > 0) {
            await tx.userSession.updateMany({
              where: { organizationId, userId: target.id, revokedAt: null },
              data: { revokedAt: new Date() },
            });
          }
        }

        await tx.auditLog.create({
          data: {
            organizationId,
            actorId,
            action: "user.employee_login.updated",
            resource: "users",
            resourceId: target.id,
            metadata: {
              isActive: input.isActive,
              passwordReset: Boolean(newPasswordHash),
              projectsUpdated: input.projectIds !== undefined,
            },
          },
        });

        return { updated: user, revokedJtis: jtis };
      }
    );

    await Promise.all(
      revokedJtis.map((jti) =>
        this.redis.set(RedisService.revokedSessionKey(jti), "1", 15 * 60)
      )
    );

    return {
      id: updated.id,
      loginId: updated.email,
      fullName: updated.fullName,
      isActive: updated.isActive,
    };
  }

  private async upsertCrusherRoleInTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    roleCode: string
  ) {
    const def = CRUSHER_ROLE_DEFINITIONS.find((r) => r.code === roleCode);
    if (!def) {
      throw new BadRequestException(`Invalid Crusher department role: ${roleCode}`);
    }

    const roleRow = await tx.role.upsert({
      where: { organizationId_code: { organizationId, code: def.code } },
      update: { name: def.name, requiresMfa: def.requiresMfa },
      create: {
        organizationId,
        code: def.code,
        name: def.name,
        isSystem: true,
        requiresMfa: def.requiresMfa,
      },
    });

    await tx.rolePermission.deleteMany({
      where: {
        roleId: roleRow.id,
        NOT: {
          OR: def.permissions.map((p) => ({
            resource: p.resource,
            action: p.action,
          })),
        },
      },
    });

    for (const perm of def.permissions) {
      await tx.rolePermission.upsert({
        where: {
          roleId_resource_action: {
            roleId: roleRow.id,
            resource: perm.resource,
            action: perm.action,
          },
        },
        update: {},
        create: {
          organizationId,
          roleId: roleRow.id,
          resource: perm.resource,
          action: perm.action,
        },
      });
    }

    return { roleRow, def };
  }

  async listCrusherDepartmentLogins(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const users = await tx.user.findMany({
        where: {
          organizationId,
          roleAssignments: {
            some: { role: { code: { in: DEPARTMENT_ROLE_CODES } } },
          },
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          isActive: true,
          createdAt: true,
          roleAssignments: {
            select: {
              role: { select: { code: true, name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      });

      const roles = CRUSHER_ROLE_DEFINITIONS.filter((r) => r.code !== "AUDITOR").map(
        (r) => ({
          code: r.code,
          name: r.name,
          description: r.description ?? "",
          homePath: r.homePath ?? "/crusher",
        })
      );

      return {
        roles,
        users: users
          .filter(
            (u) => !u.roleAssignments.some((ra) => ra.role.code === "OWNER")
          )
          .map((u) => {
            const deptRoles = u.roleAssignments
              .filter((ra) => DEPARTMENT_ROLE_CODES.includes(ra.role.code))
              .map((ra) => ra.role);
            const firstRole = deptRoles[0];
            return {
              id: u.id,
              loginId: u.email,
              fullName: u.fullName,
              isActive: u.isActive,
              createdAt: u.createdAt,
              roleCode: firstRole?.code ?? "",
              roleName: deptRoles.map((r) => r.name).join(" + ") || "",
              roleCodes: deptRoles.map((r) => r.code),
              roleNames: deptRoles.map((r) => r.name),
            };
          }),
      };
    });
  }

  private resolveDepartmentRoleCodes(roleCode?: string, roleCodes?: string[]): string[] {
    const raw = [
      ...(Array.isArray(roleCodes) ? roleCodes : []),
      ...(roleCode ? [roleCode] : []),
    ]
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
    return Array.from(new Set(raw));
  }

  async createCrusherDepartmentLogin(
    organizationId: string,
    actorId: string,
    input: {
      loginId: string;
      fullName: string;
      password: string;
      roleCode?: string;
      roleCodes?: string[];
    }
  ) {
    const normalizedLoginId = input.loginId.trim().toLowerCase();
    if (normalizedLoginId.length < 3) {
      throw new BadRequestException("Login ID must be at least 3 characters");
    }
    const requestedCodes = this.resolveDepartmentRoleCodes(input.roleCode, input.roleCodes);
    if (requestedCodes.length === 0) {
      throw new BadRequestException("Select at least one sub-department for this employee");
    }

    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
    });

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.user.findFirst({
        where: { email: normalizedLoginId },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(
          `Login ID "${normalizedLoginId}" is already in use`
        );
      }

      const resolvedDefs: Array<{ roleRow: { id: string }; def: { code: string; name: string } }> = [];
      for (const code of requestedCodes) {
        resolvedDefs.push(await this.upsertCrusherRoleInTx(tx, organizationId, code));
      }

      const crusherDept = await tx.department.findFirst({
        where: { organizationId, code: "CRUSHER" },
        select: { id: true },
      });

      const createdUser = await tx.user.create({
        data: {
          organizationId,
          email: normalizedLoginId,
          fullName: input.fullName.trim(),
          passwordHash,
          isActive: true,
        },
      });

      for (const r of resolvedDefs) {
        await tx.userRoleAssignment.create({
          data: {
            organizationId,
            userId: createdUser.id,
            roleId: r.roleRow.id,
            departmentId: crusherDept?.id ?? null,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "user.crusher_login.created",
          resource: "users",
          resourceId: createdUser.id,
          metadata: {
            loginId: normalizedLoginId,
            roleCodes: resolvedDefs.map((r) => r.def.code),
          },
        },
      });

      return {
        id: createdUser.id,
        loginId: createdUser.email,
        fullName: createdUser.fullName,
        isActive: createdUser.isActive,
        roleCode: resolvedDefs[0].def.code,
        roleName: resolvedDefs.map((r) => r.def.name).join(" + "),
        roleCodes: resolvedDefs.map((r) => r.def.code),
        roleNames: resolvedDefs.map((r) => r.def.name),
      };
    });
  }

  async updateCrusherDepartmentLogin(
    organizationId: string,
    actorId: string,
    userId: string,
    input: {
      fullName?: string;
      password?: string;
      roleCode?: string;
      roleCodes?: string[];
      isActive?: boolean;
    }
  ) {
    const newPasswordHash = input.password
      ? await argon2.hash(input.password, { type: argon2.argon2id })
      : undefined;

    const hasRoleUpdate =
      input.roleCodes !== undefined || input.roleCode !== undefined;
    const requestedCodes = hasRoleUpdate
      ? this.resolveDepartmentRoleCodes(input.roleCode, input.roleCodes)
      : [];
    if (hasRoleUpdate && requestedCodes.length === 0) {
      throw new BadRequestException("Select at least one sub-department for this employee");
    }

    const { updated, revokedJtis } = await this.prisma.runInTenantTransaction(
      organizationId,
      async (tx) => {
        const target = await tx.user.findFirst({
          where: { id: userId, organizationId },
          include: {
            roleAssignments: { include: { role: true } },
          },
        });
        if (!target) {
          throw new NotFoundException("Department login not found");
        }
        if (target.roleAssignments.some((ra) => ra.role.code === "OWNER")) {
          throw new BadRequestException("Owner account cannot be modified here");
        }

        const user = await tx.user.update({
          where: { id: target.id },
          data: {
            ...(input.fullName !== undefined
              ? { fullName: input.fullName.trim() }
              : {}),
            ...(newPasswordHash !== undefined
              ? { passwordHash: newPasswordHash }
              : {}),
            ...(input.isActive !== undefined
              ? { isActive: input.isActive }
              : {}),
          },
          select: {
            id: true,
            email: true,
            fullName: true,
            isActive: true,
          },
        });

        let assignedRoleCodes = target.roleAssignments
          .filter((ra) => DEPARTMENT_ROLE_CODES.includes(ra.role.code))
          .map((ra) => ra.role.code);
        let assignedRoleNames = target.roleAssignments
          .filter((ra) => DEPARTMENT_ROLE_CODES.includes(ra.role.code))
          .map((ra) => ra.role.name);

        if (hasRoleUpdate) {
          const resolvedDefs: Array<{ roleRow: { id: string }; def: { code: string; name: string } }> = [];
          for (const code of requestedCodes) {
            resolvedDefs.push(await this.upsertCrusherRoleInTx(tx, organizationId, code));
          }
          const crusherDept = await tx.department.findFirst({
            where: { organizationId, code: "CRUSHER" },
            select: { id: true },
          });
          await tx.userRoleAssignment.deleteMany({
            where: { organizationId, userId: target.id },
          });
          for (const r of resolvedDefs) {
            await tx.userRoleAssignment.create({
              data: {
                organizationId,
                userId: target.id,
                roleId: r.roleRow.id,
                departmentId: crusherDept?.id ?? null,
              },
            });
          }
          assignedRoleCodes = resolvedDefs.map((r) => r.def.code);
          assignedRoleNames = resolvedDefs.map((r) => r.def.name);
        }

        let jtis: string[] = [];
        if (
          input.isActive === false ||
          newPasswordHash !== undefined ||
          hasRoleUpdate
        ) {
          const activeSessions = await tx.userSession.findMany({
            where: { organizationId, userId: target.id, revokedAt: null },
            select: { jti: true },
          });
          jtis = activeSessions.map((s) => s.jti);
          if (jtis.length > 0) {
            await tx.userSession.updateMany({
              where: { organizationId, userId: target.id, revokedAt: null },
              data: { revokedAt: new Date() },
            });
          }
        }

        await tx.auditLog.create({
          data: {
            organizationId,
            actorId,
            action: "user.crusher_login.updated",
            resource: "users",
            resourceId: target.id,
            metadata: {
              roleCodes: assignedRoleCodes,
              isActive: input.isActive,
              passwordReset: Boolean(newPasswordHash),
            },
          },
        });

        return {
          updated: {
            ...user,
            roleCode: assignedRoleCodes[0] ?? "",
            roleName: assignedRoleNames.join(" + "),
            roleCodes: assignedRoleCodes,
            roleNames: assignedRoleNames,
          },
          revokedJtis: jtis,
        };
      }
    );

    await Promise.all(
      revokedJtis.map((jti) =>
        this.redis.set(RedisService.revokedSessionKey(jti), "1", 15 * 60)
      )
    );

    return {
      id: updated.id,
      loginId: updated.email,
      fullName: updated.fullName,
      isActive: updated.isActive,
      roleCode: updated.roleCode,
      roleName: updated.roleName,
      roleCodes: updated.roleCodes,
      roleNames: updated.roleNames,
    };
  }
}
