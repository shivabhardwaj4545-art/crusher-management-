import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { PrismaService } from "../prisma/prisma.service";
import { resolveOrCreateMaterialInTx } from "./resolve-material.helper";

const execFileAsync = promisify(execFile);
const BACKUP_FILE_RE = /^jadumoni_erp_\d{4}-\d{2}-\d{2}_\d{6}\.sql\.gz$/;

@Injectable()
export class CrusherConfigService implements OnModuleInit, OnModuleDestroy {
  private localBackupTimer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (
      process.env.NODE_ENV === "test" ||
      process.env.AUTO_LOCAL_BACKUP === "false"
    ) {
      return;
    }

    // Outside Docker (no /backups volume from db_backup container), schedule local daily pg_dump at 02:00+
    const runningInBackupContainerEnv = fs.existsSync("/backups");
    if (!runningInBackupContainerEnv && this.findPgDumpPath() && process.env.DATABASE_URL) {
      this.localBackupTimer = setInterval(() => {
        void this.runScheduledLocalCheck();
      }, 60 * 60 * 1000);
      this.localBackupTimer.unref();
    }
  }

  onModuleDestroy() {
    if (this.localBackupTimer) {
      clearInterval(this.localBackupTimer);
      this.localBackupTimer = undefined;
    }
  }

  async getMasterOverview(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [
        plants,
        categories,
        units,
        materials,
        sources,
        suppliersCount,
        customersCount,
        rolesCount,
        openTicketsCount,
        balances,
      ] = await Promise.all([
        tx.crusherPlant.findMany({
          where: { organizationId },
          include: { branch: { select: { code: true, name: true } } },
          orderBy: { code: "asc" },
        }),
        tx.materialCategory.findMany({
          where: { organizationId },
          orderBy: { code: "asc" },
        }),
        tx.unitOfMeasure.findMany({
          where: { organizationId, code: { in: ["CM", "TRIP"] } },
          orderBy: { code: "asc" },
        }),
        tx.material.findMany({
          where: { organizationId },
          include: {
            unit: { select: { id: true, code: true, name: true } },
            category: { select: { id: true, code: true, name: true } },
            taxConfig: { select: { id: true, code: true, name: true, ratePercent: true } },
            unitConversions: {
              include: {
                fromUnit: { select: { id: true, code: true, name: true } },
                toUnit: { select: { id: true, code: true, name: true } },
              },
            },
          },
          orderBy: [{ classification: "asc" }, { name: "asc" }],
        }),
        tx.materialSource.findMany({
          where: { organizationId },
          include: {
            crusherPlant: { select: { id: true, code: true, name: true } },
            materials: {
              include: {
                material: {
                  select: { id: true, code: true, name: true, unit: { select: { code: true } } },
                },
              },
            },
          },
          orderBy: { code: "asc" },
        }),
        tx.businessParty.count({ where: { organizationId, isSupplier: true, isActive: true } }),
        tx.businessParty.count({ where: { organizationId, isCustomer: true, isActive: true } }),
        tx.role.count({ where: { organizationId } }),
        tx.weighbridgeTicket.count({ where: { organizationId } }),
        tx.inventoryBalance.findMany({
          where: { organizationId },
          include: {
            warehouse: { select: { id: true, code: true, name: true, warehouseType: true } },
            material: {
              select: {
                id: true,
                code: true,
                name: true,
                classification: true,
                reorderLevel: true,
                unit: { select: { code: true } },
              },
            },
          },
          take: 100,
        }),
      ]);

      return {
        counts: {
          plants: plants.length,
          units: units.length,
          rawMaterials: materials.filter((m) => m.classification === "RAW_MATERIAL").length,
          finishedGoods: materials.filter((m) => m.classification === "FINISHED_GOOD").length,
          sources: sources.length,
          suppliers: suppliersCount,
          customers: customersCount,
          roles: rolesCount,
          weighbridgeTickets: openTicketsCount,
        },
        plants,
        categories,
        units,
        materials,
        sources,
        lowStockMaterials: balances.filter((b) =>
          new Prisma.Decimal(b.quantityOnHand).lte(new Prisma.Decimal(b.material.reorderLevel))
        ),
      };
    });
  }

  listPlants(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.crusherPlant.findMany({
        where: { organizationId },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          _count: { select: { warehouses: true, sources: true } },
        },
        orderBy: { code: "asc" },
      })
    );
  }

  async createPlant(
    organizationId: string,
    actorId: string,
    input: {
      branchId?: string;
      code: string;
      name: string;
      location?: string;
      address?: string;
      hasWeighbridge?: boolean;
      weighbridgeMode?: string;
      invoiceTiming?: string;
      productionCadence?: string;
    }
  ) {
    const code = input.code.trim().toUpperCase();
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.crusherPlant.findUnique({
        where: { organizationId_code: { organizationId, code } },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(`Crusher plant code ${code} already exists`);
      }

      const branchId =
        input.branchId ??
        (
          await tx.branch.findFirst({
            where: { organizationId },
            select: { id: true },
          })
        )?.id;
      if (!branchId) {
        throw new BadRequestException("No branch found for organization");
      }

      const plant = await tx.crusherPlant.create({
        data: {
          organizationId,
          branchId,
          code,
          name: input.name.trim(),
          location: input.location?.trim() || null,
          address: input.address?.trim() || null,
          hasWeighbridge: input.hasWeighbridge ?? false,
          weighbridgeMode: input.weighbridgeMode ?? "MANUAL",
          invoiceTiming: input.invoiceTiming ?? "AT_DISPATCH",
          productionCadence: input.productionCadence ?? "DAILY",
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.plant.created",
          resource: "crusher_plants",
          resourceId: plant.id,
          metadata: { code: plant.code, name: plant.name },
        },
      });

      return plant;
    });
  }

  async updatePlant(
    organizationId: string,
    actorId: string,
    plantId: string,
    input: {
      name?: string;
      location?: string | null;
      address?: string | null;
      hasWeighbridge?: boolean;
      weighbridgeMode?: string;
      invoiceTiming?: string;
      productionCadence?: string;
      isActive?: boolean;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.crusherPlant.findFirst({
        where: { id: plantId, organizationId },
      });
      if (!existing) throw new NotFoundException("Crusher plant not found");

      const updated = await tx.crusherPlant.update({
        where: { id: plantId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.hasWeighbridge !== undefined ? { hasWeighbridge: input.hasWeighbridge } : {}),
          ...(input.weighbridgeMode !== undefined ? { weighbridgeMode: input.weighbridgeMode } : {}),
          ...(input.invoiceTiming !== undefined ? { invoiceTiming: input.invoiceTiming } : {}),
          ...(input.productionCadence !== undefined ? { productionCadence: input.productionCadence } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          version: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.plant.updated",
          resource: "crusher_plants",
          resourceId: plantId,
          metadata: { code: updated.code, isActive: updated.isActive },
        },
      });

      return updated;
    });
  }

  listCategories(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.materialCategory.findMany({
        where: { organizationId },
        orderBy: { code: "asc" },
      })
    );
  }

  createCategory(
    organizationId: string,
    input: { code: string; name: string; description?: string }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.materialCategory.create({
        data: {
          organizationId,
          code: input.code.trim().toUpperCase(),
          name: input.name.trim(),
          description: input.description?.trim() || null,
        },
      })
    );
  }

  listMaterials(organizationId: string, classification?: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.material.findMany({
        where: {
          organizationId,
          isActive: true,
          ...(classification ? { classification } : {}),
        },
        include: {
          unit: { select: { id: true, code: true, name: true } },
          category: { select: { id: true, code: true, name: true } },
          taxConfig: { select: { id: true, code: true, name: true, ratePercent: true } },
          unitConversions: {
            include: {
              fromUnit: { select: { id: true, code: true, name: true } },
              toUnit: { select: { id: true, code: true, name: true } },
            },
          },
        },
        orderBy: [{ classification: "asc" }, { name: "asc" }],
      })
    );
  }

  async createMaterial(
    organizationId: string,
    actorId: string,
    input: {
      unitId: string;
      categoryId?: string;
      taxConfigId?: string;
      code: string;
      name: string;
      localName?: string;
      classification: string;
      canPurchase?: boolean;
      canSell?: boolean;
      canConsumeInProd?: boolean;
      canProduceInProd?: boolean;
      defaultPurchaseRate?: string;
      defaultSellingRate?: string;
      tripPurchaseRate?: string;
      tripSellingRate?: string;
      reorderLevel?: string;
      hsnCode?: string;
      description?: string;
    }
  ) {
    const code = input.code.trim().toUpperCase();
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.material.findUnique({
        where: { organizationId_code: { organizationId, code } },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(`Material code ${code} already exists`);
      }

      const mat = await tx.material.create({
        data: {
          organizationId,
          unitId: input.unitId,
          categoryId: input.categoryId || null,
          taxConfigId: input.taxConfigId || null,
          code,
          name: input.name.trim(),
          localName: input.localName?.trim() || null,
          classification: input.classification,
          canPurchase: input.canPurchase ?? true,
          canSell: input.canSell ?? true,
          canConsumeInProd: input.canConsumeInProd ?? false,
          canProduceInProd: input.canProduceInProd ?? false,
          defaultPurchaseRate: new Prisma.Decimal(input.defaultPurchaseRate || "0"),
          defaultSellingRate: new Prisma.Decimal(input.defaultSellingRate || "0"),
          tripPurchaseRate: new Prisma.Decimal(input.tripPurchaseRate || "0"),
          tripSellingRate: new Prisma.Decimal(input.tripSellingRate || "0"),
          reorderLevel: new Prisma.Decimal(input.reorderLevel || "0"),
          hsnCode: input.hsnCode?.trim() || null,
          description: input.description?.trim() || null,
        },
        include: {
          unit: { select: { id: true, code: true, name: true } },
          category: { select: { id: true, code: true, name: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.material.created",
          resource: "materials",
          resourceId: mat.id,
          metadata: { code: mat.code, classification: mat.classification },
        },
      });

      return mat;
    });
  }

  async resolveOrCreateMaterial(
    organizationId: string,
    actorId: string,
    input: {
      name: string;
      unitCode?: string;
      classification?: "RAW_MATERIAL" | "FINISHED_GOOD";
      defaultPurchaseRate?: string;
      defaultSellingRate?: string;
      tripPurchaseRate?: string;
      tripSellingRate?: string;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      resolveOrCreateMaterialInTx(tx, organizationId, actorId, {
        name: input.name,
        unitCode: input.unitCode,
        classification: input.classification ?? "RAW_MATERIAL",
        canPurchase: true,
        canSell: true,
        canConsumeInProd: true,
        defaultPurchaseRate: input.defaultPurchaseRate,
        defaultSellingRate: input.defaultSellingRate,
        tripPurchaseRate: input.tripPurchaseRate,
        tripSellingRate: input.tripSellingRate,
      })
    );
  }

  async updateMaterial(
    organizationId: string,
    actorId: string,
    materialId: string,
    input: {
      name?: string;
      localName?: string | null;
      categoryId?: string | null;
      taxConfigId?: string | null;
      classification?: string;
      canPurchase?: boolean;
      canSell?: boolean;
      canConsumeInProd?: boolean;
      canProduceInProd?: boolean;
      defaultPurchaseRate?: string;
      defaultSellingRate?: string;
      tripPurchaseRate?: string;
      tripSellingRate?: string;
      reorderLevel?: string;
      hsnCode?: string | null;
      description?: string | null;
      isActive?: boolean;
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.material.findFirst({
        where: { id: materialId, organizationId },
      });
      if (!existing) throw new NotFoundException("Material not found");

      const updated = await tx.material.update({
        where: { id: materialId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.localName !== undefined ? { localName: input.localName } : {}),
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.taxConfigId !== undefined ? { taxConfigId: input.taxConfigId } : {}),
          ...(input.classification !== undefined ? { classification: input.classification } : {}),
          ...(input.canPurchase !== undefined ? { canPurchase: input.canPurchase } : {}),
          ...(input.canSell !== undefined ? { canSell: input.canSell } : {}),
          ...(input.canConsumeInProd !== undefined
            ? { canConsumeInProd: input.canConsumeInProd }
            : {}),
          ...(input.canProduceInProd !== undefined
            ? { canProduceInProd: input.canProduceInProd }
            : {}),
          ...(input.defaultPurchaseRate !== undefined
            ? { defaultPurchaseRate: new Prisma.Decimal(input.defaultPurchaseRate || "0") }
            : {}),
          ...(input.defaultSellingRate !== undefined
            ? { defaultSellingRate: new Prisma.Decimal(input.defaultSellingRate || "0") }
            : {}),
          ...(input.tripPurchaseRate !== undefined
            ? { tripPurchaseRate: new Prisma.Decimal(input.tripPurchaseRate || "0") }
            : {}),
          ...(input.tripSellingRate !== undefined
            ? { tripSellingRate: new Prisma.Decimal(input.tripSellingRate || "0") }
            : {}),
          ...(input.reorderLevel !== undefined
            ? { reorderLevel: new Prisma.Decimal(input.reorderLevel || "0") }
            : {}),
          ...(input.hsnCode !== undefined ? { hsnCode: input.hsnCode } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          version: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.material.updated",
          resource: "materials",
          resourceId: materialId,
          metadata: { code: updated.code, isActive: updated.isActive },
        },
      });

      return updated;
    });
  }

  async addUnitConversion(
    organizationId: string,
    actorId: string,
    materialId: string,
    input: {
      fromUnitId: string;
      toUnitId: string;
      conversionFactor: string;
      densityNote?: string;
    }
  ) {
    const factor = new Prisma.Decimal(input.conversionFactor);
    if (factor.lte(0)) {
      throw new BadRequestException("Conversion factor must be positive");
    }
    if (input.fromUnitId === input.toUnitId) {
      throw new BadRequestException("From and To units must differ");
    }

    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const mat = await tx.material.findFirst({
        where: { id: materialId, organizationId },
        select: { id: true, code: true },
      });
      if (!mat) throw new NotFoundException("Material not found");

      const conv = await tx.materialUnitConversion.upsert({
        where: {
          materialId_fromUnitId_toUnitId: {
            materialId,
            fromUnitId: input.fromUnitId,
            toUnitId: input.toUnitId,
          },
        },
        update: {
          conversionFactor: factor,
          densityNote: input.densityNote?.trim() || null,
          isApproved: true,
        },
        create: {
          organizationId,
          materialId,
          fromUnitId: input.fromUnitId,
          toUnitId: input.toUnitId,
          conversionFactor: factor,
          densityNote: input.densityNote?.trim() || null,
          isApproved: true,
        },
        include: {
          fromUnit: { select: { code: true, name: true } },
          toUnit: { select: { code: true, name: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.material_conversion.saved",
          resource: "material_unit_conversions",
          resourceId: conv.id,
          metadata: {
            materialCode: mat.code,
            from: conv.fromUnit.code,
            to: conv.toUnit.code,
            factor: factor.toFixed(6),
          },
        },
      });

      return conv;
    });
  }

  listSources(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.materialSource.findMany({
        where: { organizationId },
        include: {
          crusherPlant: { select: { id: true, code: true, name: true } },
          materials: {
            include: {
              material: {
                select: { id: true, code: true, name: true, unit: { select: { code: true } } },
              },
            },
          },
        },
        orderBy: { code: "asc" },
      })
    );
  }

  async createSource(
    organizationId: string,
    actorId: string,
    input: {
      crusherPlantId?: string;
      code: string;
      name: string;
      location?: string;
      address?: string;
      ownershipType: string;
      landownerName?: string;
      landownerContact?: string;
      miningPermitNo?: string;
      leaseAgreementRef?: string;
      approvedLimitQty?: string;
      permitValidFrom?: string;
      permitValidUntil?: string;
      royaltyRatePerUnit?: string;
      royaltyUnitCode?: string;
      notes?: string;
      materialIds?: string[];
    }
  ) {
    const code = input.code.trim().toUpperCase();
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.materialSource.findUnique({
        where: { organizationId_code: { organizationId, code } },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(`Source code ${code} already exists`);
      }

      const source = await tx.materialSource.create({
        data: {
          organizationId,
          crusherPlantId: input.crusherPlantId || null,
          code,
          name: input.name.trim(),
          location: input.location?.trim() || null,
          address: input.address?.trim() || null,
          ownershipType: input.ownershipType,
          landownerName: input.landownerName?.trim() || null,
          landownerContact: input.landownerContact?.trim() || null,
          miningPermitNo: input.miningPermitNo?.trim() || null,
          leaseAgreementRef: input.leaseAgreementRef?.trim() || null,
          approvedLimitQty: input.approvedLimitQty
            ? new Prisma.Decimal(input.approvedLimitQty)
            : null,
          permitValidFrom: input.permitValidFrom ? new Date(input.permitValidFrom) : null,
          permitValidUntil: input.permitValidUntil ? new Date(input.permitValidUntil) : null,
          royaltyRatePerUnit: new Prisma.Decimal(input.royaltyRatePerUnit || "0"),
          royaltyUnitCode: input.royaltyUnitCode?.trim().toUpperCase() || null,
          notes: input.notes?.trim() || null,
        },
      });

      if (input.materialIds?.length) {
        const validMats = await tx.material.findMany({
          where: { organizationId, id: { in: input.materialIds } },
          select: { id: true },
        });
        if (validMats.length > 0) {
          await tx.materialSourceItem.createMany({
            data: validMats.map((m) => ({
              organizationId,
              sourceId: source.id,
              materialId: m.id,
            })),
            skipDuplicates: true,
          });
        }
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.source.created",
          resource: "material_sources",
          resourceId: source.id,
          metadata: { code: source.code, ownershipType: source.ownershipType },
        },
      });

      return source;
    });
  }

  async updateSource(
    organizationId: string,
    actorId: string,
    sourceId: string,
    input: {
      name?: string;
      location?: string | null;
      address?: string | null;
      ownershipType?: string;
      landownerName?: string | null;
      landownerContact?: string | null;
      miningPermitNo?: string | null;
      leaseAgreementRef?: string | null;
      approvedLimitQty?: string | null;
      permitValidFrom?: string | null;
      permitValidUntil?: string | null;
      royaltyRatePerUnit?: string;
      royaltyUnitCode?: string | null;
      notes?: string | null;
      isActive?: boolean;
      materialIds?: string[];
    }
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.materialSource.findFirst({
        where: { id: sourceId, organizationId },
      });
      if (!existing) throw new NotFoundException("Material source not found");

      const updated = await tx.materialSource.update({
        where: { id: sourceId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.ownershipType !== undefined ? { ownershipType: input.ownershipType } : {}),
          ...(input.landownerName !== undefined ? { landownerName: input.landownerName } : {}),
          ...(input.landownerContact !== undefined ? { landownerContact: input.landownerContact } : {}),
          ...(input.miningPermitNo !== undefined ? { miningPermitNo: input.miningPermitNo } : {}),
          ...(input.leaseAgreementRef !== undefined ? { leaseAgreementRef: input.leaseAgreementRef } : {}),
          ...(input.approvedLimitQty !== undefined
            ? {
                approvedLimitQty: input.approvedLimitQty
                  ? new Prisma.Decimal(input.approvedLimitQty)
                  : null,
              }
            : {}),
          ...(input.permitValidFrom !== undefined
            ? { permitValidFrom: input.permitValidFrom ? new Date(input.permitValidFrom) : null }
            : {}),
          ...(input.permitValidUntil !== undefined
            ? { permitValidUntil: input.permitValidUntil ? new Date(input.permitValidUntil) : null }
            : {}),
          ...(input.royaltyRatePerUnit !== undefined
            ? { royaltyRatePerUnit: new Prisma.Decimal(input.royaltyRatePerUnit || "0") }
            : {}),
          ...(input.royaltyUnitCode !== undefined ? { royaltyUnitCode: input.royaltyUnitCode } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          version: { increment: 1 },
        },
      });

      if (input.materialIds !== undefined) {
        await tx.materialSourceItem.deleteMany({
          where: { organizationId, sourceId },
        });
        if (input.materialIds.length > 0) {
          const validMats = await tx.material.findMany({
            where: { organizationId, id: { in: input.materialIds } },
            select: { id: true },
          });
          if (validMats.length > 0) {
            await tx.materialSourceItem.createMany({
              data: validMats.map((m) => ({
                organizationId,
                sourceId,
                materialId: m.id,
              })),
              skipDuplicates: true,
            });
          }
        }
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.source.updated",
          resource: "material_sources",
          resourceId: sourceId,
          metadata: { code: updated.code, isActive: updated.isActive },
        },
      });

      return updated;
    });
  }

  listRoles(organizationId: string) {
    return this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.role.findMany({
        where: { organizationId },
        include: {
          permissions: {
            select: { id: true, resource: true, action: true },
            orderBy: [{ resource: "asc" }, { action: "asc" }],
          },
          _count: { select: { assignments: true } },
        },
        orderBy: { code: "asc" },
      })
    );
  }

  resolveBackupDir(): string {
    if (process.env.BACKUP_DIR?.trim()) {
      return process.env.BACKUP_DIR.trim();
    }
    if (fs.existsSync("/backups")) {
      return "/backups";
    }
    return path.resolve(process.cwd(), "backups");
  }

  private findPgDumpPath(): string | null {
    const candidates = [
      "/opt/homebrew/opt/postgresql@16/bin/pg_dump",
      "/opt/homebrew/bin/pg_dump",
      "/usr/local/bin/pg_dump",
      "/usr/bin/pg_dump",
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  }

  private getRetentionDays(): number {
    const raw = Number(process.env.BACKUP_RETENTION_DAYS ?? 14);
    return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 365) : 14;
  }

  private async runScheduledLocalCheck() {
    try {
      const now = new Date();
      if (now.getHours() < 2) return;
      const backupDir = this.resolveBackupDir();
      const todayPrefix = `jadumoni_erp_${now.toISOString().slice(0, 10)}_`;
      if (fs.existsSync(backupDir)) {
        const existing = fs
          .readdirSync(backupDir)
          .some((f) => f.startsWith(todayPrefix) && f.endsWith(".sql.gz"));
        if (existing) return;
      }
      await this.executePgDumpToDisk();
    } catch {
      // Scheduled check never crashes API process
    }
  }

  private async executePgDumpToDisk() {
    const pgDump = this.findPgDumpPath();
    if (!pgDump) {
      throw new BadRequestException(
        "Automated daily pg_dump runs in the db_backup Docker container. Use 'Download Instant Backup (JSON)' for an immediate browser download."
      );
    }
    const dbUrl = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new BadRequestException("DATABASE_URL is not configured");
    }

    const parsed = new URL(dbUrl);
    const dbName = parsed.pathname.replace(/^\//, "");
    const backupDir = this.resolveBackupDir();
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o755 });

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
      now.getHours()
    )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const fileName = `jadumoni_erp_${stamp}.sql.gz`;
    const targetPath = path.join(backupDir, fileName);

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...(parsed.password ? { PGPASSWORD: decodeURIComponent(parsed.password) } : {}),
    };

    const { stdout } = await execFileAsync(
      pgDump,
      [
        "-h",
        parsed.hostname || "127.0.0.1",
        "-p",
        parsed.port || "5432",
        "-U",
        decodeURIComponent(parsed.username || "postgres"),
        "-d",
        dbName,
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-privileges",
      ],
      { maxBuffer: 64 * 1024 * 1024, env }
    );

    const gz = gzipSync(Buffer.from(stdout, "utf8"), { level: 9 });
    fs.writeFileSync(targetPath, gz, { mode: 0o644 });

    // Retention cleanup
    const cutoffMs = Date.now() - this.getRetentionDays() * 86_400_000;
    for (const entry of fs.readdirSync(backupDir)) {
      if (!BACKUP_FILE_RE.test(entry)) continue;
      const fp = path.join(backupDir, entry);
      const st = fs.statSync(fp);
      if (st.mtimeMs < cutoffMs) {
        fs.unlinkSync(fp);
      }
    }

    const st = fs.statSync(targetPath);
    return {
      fileName,
      sizeBytes: st.size,
      createdAt: st.mtime.toISOString(),
    };
  }

  listDatabaseBackups() {
    const backupDir = this.resolveBackupDir();
    const files: Array<{ fileName: string; sizeBytes: number; createdAt: string }> = [];

    if (fs.existsSync(backupDir)) {
      for (const name of fs.readdirSync(backupDir)) {
        if (!BACKUP_FILE_RE.test(name)) continue;
        try {
          const stat = fs.statSync(path.join(backupDir, name));
          if (stat.isFile()) {
            files.push({
              fileName: name,
              sizeBytes: stat.size,
              createdAt: stat.mtime.toISOString(),
            });
          }
        } catch {
          // ignore transient file
        }
      }
    }

    files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      schedule: "Daily at 02:00 AM IST",
      retentionDays: this.getRetentionDays(),
      backupDir,
      canTriggerSqlDump: Boolean(this.findPgDumpPath()),
      files,
    };
  }

  async runManualSqlBackup(organizationId: string, actorId: string) {
    const created = await this.executePgDumpToDisk();
    await this.prisma.runInTenantTransaction(organizationId, (tx) =>
      tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.backup.sql_created",
          resource: "database_backups",
          resourceId: created.fileName,
          metadata: created,
        },
      })
    );
    return created;
  }

  resolveSafeBackupFilePath(fileName: string) {
    const clean = path.basename(fileName.trim());
    if (!BACKUP_FILE_RE.test(clean)) {
      throw new BadRequestException("Invalid backup filename");
    }
    const backupDir = path.resolve(this.resolveBackupDir());
    const fullPath = path.resolve(backupDir, clean);
    if (!fullPath.startsWith(`${backupDir}${path.sep}`)) {
      throw new BadRequestException("Invalid backup file path");
    }
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException("Backup file not found");
    }
    const stat = fs.statSync(fullPath);
    return { fullPath, fileName: clean, sizeBytes: stat.size };
  }

  async exportTenantJsonBackup(organizationId: string, actorId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const [
        organization,
        plants,
        warehouses,
        units,
        categories,
        materials,
        parties,
        sources,
        sourcingRecords,
        productionBatches,
        customerOrders,
        salesDispatches,
        invoices,
        customerPayments,
        purchaseInvoices,
        supplierPayments,
        expenses,
        vehicles,
        fuelTanks,
        fuelPurchases,
        fuelIssues,
        drivers,
        employees,
      ] = await Promise.all([
        tx.organization.findUnique({ where: { id: organizationId } }),
        tx.crusherPlant.findMany({ where: { organizationId } }),
        tx.warehouse.findMany({ where: { organizationId } }),
        tx.unitOfMeasure.findMany({ where: { organizationId } }),
        tx.materialCategory.findMany({ where: { organizationId } }),
        tx.material.findMany({ where: { organizationId } }),
        tx.businessParty.findMany({ where: { organizationId } }),
        tx.materialSource.findMany({
          where: { organizationId },
          include: { materials: true },
        }),
        tx.sourcingRecord.findMany({
          where: { organizationId },
          include: { items: true },
        }),
        tx.crusherProductionBatch.findMany({
          where: { organizationId },
          include: { inputs: true, outputs: true },
        }),
        tx.customerOrder.findMany({
          where: { organizationId },
          include: { items: true },
        }),
        tx.salesDispatch.findMany({
          where: { organizationId },
          include: { items: true },
        }),
        tx.invoice.findMany({
          where: { organizationId },
          include: { items: true, dispatchAllocations: true },
        }),
        tx.customerPayment.findMany({
          where: { organizationId },
          include: { allocations: true },
        }),
        tx.purchaseInvoice.findMany({ where: { organizationId } }),
        tx.supplierPayment.findMany({
          where: { organizationId },
          include: { allocations: true },
        }),
        tx.expense.findMany({ where: { organizationId } }),
        tx.vehicle.findMany({ where: { organizationId } }),
        tx.fuelTank.findMany({ where: { organizationId } }),
        tx.fuelPurchase.findMany({ where: { organizationId } }),
        tx.fuelIssue.findMany({ where: { organizationId } }),
        tx.driver.findMany({ where: { organizationId } }),
        tx.employee.findMany({ where: { organizationId } }),
      ]);

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.backup.json_exported",
          resource: "database_backups",
          resourceId: organizationId,
        },
      });

      return {
        exportedAt: new Date().toISOString(),
        schemaVersion: 1,
        organizationId,
        data: {
          organization,
          plants,
          warehouses,
          units,
          categories,
          materials,
          parties,
          sources,
          sourcingRecords,
          productionBatches,
          customerOrders,
          salesDispatches,
          invoices,
          customerPayments,
          purchaseInvoices,
          supplierPayments,
          expenses,
          vehicles,
          fuelTanks,
          fuelPurchases,
          fuelIssues,
          drivers,
          employees,
        },
      };
    });
  }

  async deleteMaterial(
    organizationId: string,
    actorId: string,
    materialId: string
  ) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.material.findFirst({
        where: { id: materialId, organizationId },
        select: { id: true, code: true, name: true },
      });
      if (!existing) throw new NotFoundException("Material not found");

      try {
        await tx.material.delete({ where: { id: materialId } });
      } catch {
        await tx.material.update({
          where: { id: materialId },
          data: { isActive: false, version: { increment: 1 } },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.material.deleted_by_owner",
          resource: "materials",
          resourceId: materialId,
          metadata: { code: existing.code, name: existing.name },
        },
      });
      return { deleted: true };
    });
  }

  async deleteSource(organizationId: string, actorId: string, sourceId: string) {
    return this.prisma.runInTenantTransaction(organizationId, async (tx) => {
      const existing = await tx.materialSource.findFirst({
        where: { id: sourceId, organizationId },
        select: { id: true, code: true, name: true },
      });
      if (!existing) throw new NotFoundException("Source not found");

      try {
        await tx.materialSourceItem.deleteMany({ where: { sourceId } });
        await tx.materialSource.delete({ where: { id: sourceId } });
      } catch {
        await tx.materialSource.update({
          where: { id: sourceId },
          data: { isActive: false, version: { increment: 1 } },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorId,
          action: "crusher.source.deleted_by_owner",
          resource: "material_sources",
          resourceId: sourceId,
          metadata: { code: existing.code, name: existing.name },
        },
      });
      return { deleted: true };
    });
  }
}
