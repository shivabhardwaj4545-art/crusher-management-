import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { resolveOrCreateMaterialInTx } from "./resolve-material.helper";

@Injectable()
export class CrusherConfigService {
  constructor(private readonly prisma: PrismaService) {}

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
          where: { organizationId },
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
          code: { notIn: ["CEM-OPC53", "EL-XLPE-11KV", "STEEL-TMT"] },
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
}
