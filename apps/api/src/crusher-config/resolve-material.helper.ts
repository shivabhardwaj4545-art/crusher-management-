import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

export interface ResolveMaterialInput {
  name: string;
  unitCode?: string;
  classification?: "RAW_MATERIAL" | "FINISHED_GOOD";
  canPurchase?: boolean;
  canSell?: boolean;
  canConsumeInProd?: boolean;
  canProduceInProd?: boolean;
  defaultPurchaseRate?: string;
  defaultSellingRate?: string;
  tripPurchaseRate?: string;
  tripSellingRate?: string;
}

export interface ResolvedMaterialRecord {
  id: string;
  code: string;
  name: string;
  classification: string;
  defaultPurchaseRate: Prisma.Decimal;
  defaultSellingRate: Prisma.Decimal;
  tripPurchaseRate?: Prisma.Decimal;
  tripSellingRate?: Prisma.Decimal;
  unit: { id: string; code: string; name: string };
}

/**
 * Finds an existing material by name (case-insensitive) inside the tenant
 * transaction or creates a new one cleanly so Purchases, Own Source, Production,
 * Material Rates, and Sales always share one consistent Material Master.
 */
export async function resolveOrCreateMaterialInTx(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string,
  input: ResolveMaterialInput
): Promise<ResolvedMaterialRecord> {
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new BadRequestException("Material name is required");
  }

  const existing = await tx.material.findFirst({
    where: {
      organizationId,
      name: { equals: cleanName, mode: "insensitive" },
    },
    include: {
      unit: { select: { id: true, code: true, name: true } },
    },
  });

  const rawUnitCode = (input.unitCode || "CM").trim().toUpperCase();
  const desiredUnitCode: "CM" | "TRIP" =
    rawUnitCode === "TRIP" || rawUnitCode === "TRIPS" ? "TRIP" : "CM";

  if (existing) {
    const patchData: Prisma.MaterialUpdateInput = {};
    if (input.canPurchase && !existing.canPurchase) patchData.canPurchase = true;
    if (input.canSell && !existing.canSell) patchData.canSell = true;
    if (input.canConsumeInProd && !existing.canConsumeInProd) {
      patchData.canConsumeInProd = true;
    }
    if (input.canProduceInProd && !existing.canProduceInProd) {
      patchData.canProduceInProd = true;
    }
    if (desiredUnitCode === "TRIP") {
      const tripBuy = input.tripPurchaseRate ?? input.defaultPurchaseRate;
      if (
        tripBuy &&
        Number(tripBuy) > 0 &&
        new Prisma.Decimal(existing.tripPurchaseRate ?? 0).lte(0)
      ) {
        patchData.tripPurchaseRate = new Prisma.Decimal(tripBuy);
      }
      const tripSell = input.tripSellingRate ?? input.defaultSellingRate;
      if (
        tripSell &&
        Number(tripSell) > 0 &&
        new Prisma.Decimal(existing.tripSellingRate ?? 0).lte(0)
      ) {
        patchData.tripSellingRate = new Prisma.Decimal(tripSell);
      }
    } else {
      if (
        input.defaultPurchaseRate &&
        Number(input.defaultPurchaseRate) > 0 &&
        new Prisma.Decimal(existing.defaultPurchaseRate).lte(0)
      ) {
        patchData.defaultPurchaseRate = new Prisma.Decimal(input.defaultPurchaseRate);
      }
      if (
        input.defaultSellingRate &&
        Number(input.defaultSellingRate) > 0 &&
        new Prisma.Decimal(existing.defaultSellingRate).lte(0)
      ) {
        patchData.defaultSellingRate = new Prisma.Decimal(input.defaultSellingRate);
      }
    }
    if (!existing.isActive) {
      patchData.isActive = true;
    }

    if (Object.keys(patchData).length > 0) {
      const updated = await tx.material.update({
        where: { id: existing.id },
        data: { ...patchData, version: { increment: 1 } },
        include: { unit: { select: { id: true, code: true, name: true } } },
      });
      return updated;
    }
    return existing;
  }

  let unit = await tx.unitOfMeasure.findFirst({
    where: { organizationId, code: { equals: desiredUnitCode, mode: "insensitive" } },
    select: { id: true, code: true, name: true },
  });
  if (!unit) {
    unit = await tx.unitOfMeasure.create({
      data: {
        organizationId,
        code: desiredUnitCode,
        name: desiredUnitCode === "TRIP" ? "Trip" : "Cubic Meter (CM)",
      },
      select: { id: true, code: true, name: true },
    });
  }

  const slug = cleanName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 16);
  const candidateCode = `${slug || "MAT"}-${Math.floor(100 + Math.random() * 900)}`;

  const classification = input.classification || "RAW_MATERIAL";
  const created = await tx.material.create({
    data: {
      organizationId,
      unitId: unit.id,
      code: candidateCode,
      name: cleanName,
      classification,
      canPurchase: input.canPurchase ?? true,
      canSell: input.canSell ?? true,
      canConsumeInProd: input.canConsumeInProd ?? classification === "RAW_MATERIAL",
      canProduceInProd: input.canProduceInProd ?? classification === "FINISHED_GOOD",
      defaultPurchaseRate: new Prisma.Decimal(
        desiredUnitCode === "TRIP" && !input.tripPurchaseRate
          ? "0"
          : input.defaultPurchaseRate || "0"
      ),
      defaultSellingRate: new Prisma.Decimal(
        desiredUnitCode === "TRIP" && !input.tripSellingRate
          ? "0"
          : input.defaultSellingRate || "0"
      ),
      tripPurchaseRate: new Prisma.Decimal(
        input.tripPurchaseRate ||
          (desiredUnitCode === "TRIP" ? input.defaultPurchaseRate || "0" : "0")
      ),
      tripSellingRate: new Prisma.Decimal(
        input.tripSellingRate ||
          (desiredUnitCode === "TRIP" ? input.defaultSellingRate || "0" : "0")
      ),
      reorderLevel: new Prisma.Decimal("0"),
      isActive: true,
    },
    include: { unit: { select: { id: true, code: true, name: true } } },
  });

  await tx.auditLog.create({
    data: {
      organizationId,
      actorId,
      action: "crusher.material.created",
      resource: "materials",
      resourceId: created.id,
      metadata: {
        code: created.code,
        name: created.name,
        classification: created.classification,
        autoCreated: true,
      },
    },
  });

  return created;
}
