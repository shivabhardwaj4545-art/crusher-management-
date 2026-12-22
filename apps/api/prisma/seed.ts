import { Prisma, PrismaClient } from "@prisma/client";
import * as argon2 from "argon2";
import { CRUSHER_ROLE_DEFINITIONS } from "../src/crusher-config/crusher-rbac.constants";

const prisma = new PrismaClient();

async function main() {
  const org = await prisma.organization.upsert({
    where: { slug: "aikodx-demo" },
    update: { name: "JB Electronics" },
    create: {
      name: "JB Electronics",
      slug: "aikodx-demo",
    },
  });

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_org_id', ${org.id}, true)`;

    // 1. Legal Entities & Financial Years (Section 4 & 31)
    await tx.legalEntity.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "INFRA" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "INFRA",
        name: "JB Electronics Infra & Electricals",
        gstin: "29AABCA1234F1Z5",
        pan: "AABCA1234F",
        stateCode: "29",
      },
    });
    await tx.legalEntity.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CRUSH" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "CRUSH",
        name: "JB Electronics Crushers & Aggregates",
        gstin: "29AABCA5678G1Z2",
        pan: "AABCA5678G",
        stateCode: "29",
      },
    });

    await tx.financialYear.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "FY 2026-27" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "FY 2026-27",
        startDate: new Date("2026-04-01"),
        endDate: new Date("2027-03-31"),
        isCurrent: true,
      },
    });

    // 2. Departments & Branches
    const civilDept = await tx.department.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CIVIL" } },
      update: {},
      create: { organizationId: org.id, code: "CIVIL", name: "Civil Construction" },
    });
    const elecDept = await tx.department.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "ELECTRICAL" } },
      update: {},
      create: { organizationId: org.id, code: "ELECTRICAL", name: "Electrical" },
    });
    const crusherDept = await tx.department.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CRUSHER" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "CRUSHER",
        name: "Stone Crusher & Construction Materials",
      },
    });

    const hqBranch = await tx.branch.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "HQ" } },
      update: {},
      create: { organizationId: org.id, code: "HQ", name: "Headquarters" },
    });

    // 3. Roles & Seeded Users
    const ownerRole = await tx.role.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "OWNER" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "OWNER",
        name: "Business Owner",
        isSystem: true,
        requiresMfa: true,
      },
    });
    await tx.rolePermission.upsert({
      where: {
        roleId_resource_action: { roleId: ownerRole.id, resource: "*", action: "*" },
      },
      update: {},
      create: { organizationId: org.id, roleId: ownerRole.id, resource: "*", action: "*" },
    });

    const viewerRole = await tx.role.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "VIEWER" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "VIEWER",
        name: "Viewer",
        isSystem: true,
        requiresMfa: false,
      },
    });
    await tx.rolePermission.upsert({
      where: {
        roleId_resource_action: {
          roleId: viewerRole.id,
          resource: "sessions",
          action: "read",
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        roleId: viewerRole.id,
        resource: "sessions",
        action: "read",
      },
    });
    await tx.rolePermission.upsert({
      where: {
        roleId_resource_action: {
          roleId: viewerRole.id,
          resource: "dashboard",
          action: "read",
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        roleId: viewerRole.id,
        resource: "dashboard",
        action: "read",
      },
    });

    const siteEmpRole = await tx.role.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "SITE_EMPLOYEE" } },
      update: {},
      create: {
        organizationId: org.id,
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
            roleId: siteEmpRole.id,
            resource: "site_updates",
            action,
          },
        },
        update: {},
        create: {
          organizationId: org.id,
          roleId: siteEmpRole.id,
          resource: "site_updates",
          action,
        },
      });
    }

    // 3b. Seed Crusher Department Granular Roles & Permissions
    for (const roleDef of CRUSHER_ROLE_DEFINITIONS) {
      const roleRow = await tx.role.upsert({
        where: { organizationId_code: { organizationId: org.id, code: roleDef.code } },
        update: { name: roleDef.name },
        create: {
          organizationId: org.id,
          code: roleDef.code,
          name: roleDef.name,
          isSystem: true,
          requiresMfa: roleDef.requiresMfa,
        },
      });
      for (const perm of roleDef.permissions) {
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
            organizationId: org.id,
            roleId: roleRow.id,
            resource: perm.resource,
            action: perm.action,
          },
        });
      }
    }

    const ownerPass = process.env.SEED_OWNER_PASSWORD ?? "Owner@aiKODX2026!";
    const viewerPass = process.env.SEED_VIEWER_PASSWORD ?? "Viewer@aiKODX2026!";

    const ownerUser = await tx.user.upsert({
      where: {
        organizationId_email: { organizationId: org.id, email: "owner@aikodx.local" },
      },
      update: { fullName: "JB Electronics" },
      create: {
        organizationId: org.id,
        email: "owner@aikodx.local",
        fullName: "JB Electronics",
        passwordHash: await argon2.hash(ownerPass, { type: argon2.argon2id }),
      },
    });
    if (
      !(await tx.userRoleAssignment.findFirst({
        where: { userId: ownerUser.id, roleId: ownerRole.id },
      }))
    ) {
      await tx.userRoleAssignment.create({
        data: { organizationId: org.id, userId: ownerUser.id, roleId: ownerRole.id },
      });
    }

    const viewerUser = await tx.user.upsert({
      where: {
        organizationId_email: { organizationId: org.id, email: "viewer@aikodx.local" },
      },
      update: {},
      create: {
        organizationId: org.id,
        email: "viewer@aikodx.local",
        fullName: "Demo Viewer",
        passwordHash: await argon2.hash(viewerPass, { type: argon2.argon2id }),
      },
    });
    if (
      !(await tx.userRoleAssignment.findFirst({
        where: { userId: viewerUser.id, roleId: viewerRole.id },
      }))
    ) {
      await tx.userRoleAssignment.create({
        data: { organizationId: org.id, userId: viewerUser.id, roleId: viewerRole.id },
      });
    }

    // 4. Units, Crusher Plant, Warehouses, Categories & Materials
    const m3Unit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "M3" } },
      update: {},
      create: { organizationId: org.id, code: "M3", name: "Cubic Metre (m³)" },
    });
    const mtUnit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "MT" } },
      update: {},
      create: { organizationId: org.id, code: "MT", name: "Metric Tonne" },
    });
    const kgUnit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "KG" } },
      update: {},
      create: { organizationId: org.id, code: "KG", name: "Kilogram" },
    });
    const cftUnit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CFT" } },
      update: {},
      create: { organizationId: org.id, code: "CFT", name: "Cubic Feet (CFT)" },
    });
    const ltrUnit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "LTR" } },
      update: {},
      create: { organizationId: org.id, code: "LTR", name: "Litre" },
    });
    await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "PCS" } },
      update: {},
      create: { organizationId: org.id, code: "PCS", name: "Pieces" },
    });
    const bagUnit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "BAG" } },
      update: {},
      create: { organizationId: org.id, code: "BAG", name: "50kg Bag" },
    });
    await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "LOAD" } },
      update: {},
      create: { organizationId: org.id, code: "LOAD", name: "Truckload" },
    });
    const mtrUnit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "MTR" } },
      update: {},
      create: { organizationId: org.id, code: "MTR", name: "Metre" },
    });

    const crusherPlant = await tx.crusherPlant.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CRU-PLANT-01" } },
      update: {},
      create: {
        organizationId: org.id,
        branchId: hqBranch.id,
        code: "CRU-PLANT-01",
        name: "Primary Stone Crusher Plant [DEMO]",
        location: "Ramanagara Quarry Belt",
        address: "Plot 14, Industrial Quarry Zone, Ramanagara",
        hasWeighbridge: false,
        weighbridgeMode: "MANUAL",
        invoiceTiming: "AT_DISPATCH",
        productionCadence: "DAILY",
      },
    });

    const whCivil = await tx.warehouse.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "WH-CIVIL" } },
      update: {},
      create: {
        organizationId: org.id,
        branchId: hqBranch.id,
        code: "WH-CIVIL",
        name: "Civil Central Yard [DEMO]",
        warehouseType: "SITE",
      },
    });
    const whCrusher = await tx.warehouse.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "WH-CRUSH" } },
      update: { crusherPlantId: crusherPlant.id, warehouseType: "FINISHED_YARD" },
      create: {
        organizationId: org.id,
        branchId: hqBranch.id,
        crusherPlantId: crusherPlant.id,
        code: "WH-CRUSH",
        name: "Crusher Finished Stockpile [DEMO]",
        warehouseType: "FINISHED_YARD",
      },
    });
    const whCrusherRaw = await tx.warehouse.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "WH-CRUSH-RAW" } },
      update: { crusherPlantId: crusherPlant.id, warehouseType: "RAW_YARD" },
      create: {
        organizationId: org.id,
        branchId: hqBranch.id,
        crusherPlantId: crusherPlant.id,
        code: "WH-CRUSH-RAW",
        name: "Crusher Raw Hopper Yard [DEMO]",
        warehouseType: "RAW_YARD",
      },
    });

    const catRaw = await tx.materialCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "RAW_STONE" } },
      update: {},
      create: { organizationId: org.id, code: "RAW_STONE", name: "Raw Stone & Gravel" },
    });
    const catAgg = await tx.materialCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "AGGREGATES" } },
      update: {},
      create: { organizationId: org.id, code: "AGGREGATES", name: "Crushed Aggregates & Gitty" },
    });
    const catSand = await tx.materialCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "SAND_DUST" } },
      update: {},
      create: { organizationId: org.id, code: "SAND_DUST", name: "Sand & Crusher Dust" },
    });
    const catFuel = await tx.materialCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "FUEL" } },
      update: {},
      create: { organizationId: org.id, code: "FUEL", name: "Fuel & Lubricants" },
    });

    const matCement = await tx.material.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CEM-OPC53" } },
      update: {},
      create: {
        organizationId: org.id,
        unitId: bagUnit.id,
        code: "CEM-OPC53",
        name: "OPC 53 Grade Cement [DEMO]",
        classification: "RAW_MATERIAL",
        canPurchase: true,
        canSell: false,
        reorderLevel: new Prisma.Decimal("200"),
      },
    });
    const matAgg20 = await tx.material.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "AGG-20MM" } },
      update: {
        categoryId: catAgg.id,
        classification: "FINISHED_GOOD",
        canPurchase: false,
        canSell: true,
        canProduceInProd: true,
        defaultSellingRate: new Prisma.Decimal("780.00"),
      },
      create: {
        organizationId: org.id,
        unitId: mtUnit.id,
        categoryId: catAgg.id,
        code: "AGG-20MM",
        name: "Aggregate – 20mm [DEMO]",
        classification: "FINISHED_GOOD",
        canPurchase: false,
        canSell: true,
        canProduceInProd: true,
        defaultSellingRate: new Prisma.Decimal("780.00"),
        reorderLevel: new Prisma.Decimal("150"),
      },
    });
    const matCable = await tx.material.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "EL-XLPE-11KV" } },
      update: {},
      create: {
        organizationId: org.id,
        unitId: mtrUnit.id,
        code: "EL-XLPE-11KV",
        name: "11kV XLPE Armoured Cable [DEMO]",
        classification: "RAW_MATERIAL",
        reorderLevel: new Prisma.Decimal("500"),
      },
    });

    const crusherMaterialsSeed = [
      {
        code: "SAND-GRAVEL",
        name: "Sand Gravel [DEMO]",
        localName: "Baalu Bajri",
        unitId: mtUnit.id,
        categoryId: catRaw.id,
        classification: "RAW_MATERIAL",
        canPurchase: true,
        canSell: false,
        canConsumeInProd: true,
        canProduceInProd: false,
        defaultPurchaseRate: "320.00",
        defaultSellingRate: "0.00",
        reorder: "250",
      },
      {
        code: "RAW-STONE",
        name: "Raw Stone [DEMO]",
        localName: "Kachcha Patthar",
        unitId: mtUnit.id,
        categoryId: catRaw.id,
        classification: "RAW_MATERIAL",
        canPurchase: true,
        canSell: false,
        canConsumeInProd: true,
        canProduceInProd: false,
        defaultPurchaseRate: "290.00",
        defaultSellingRate: "0.00",
        reorder: "400",
      },
      {
        code: "BOULDERS",
        name: "Boulders [DEMO]",
        localName: "Boulder",
        unitId: mtUnit.id,
        categoryId: catRaw.id,
        classification: "RAW_MATERIAL",
        canPurchase: true,
        canSell: false,
        canConsumeInProd: true,
        canProduceInProd: false,
        defaultPurchaseRate: "310.00",
        defaultSellingRate: "0.00",
        reorder: "300",
      },
      {
        code: "SOLING",
        name: "Soling [DEMO]",
        localName: "Soling Stone",
        unitId: mtUnit.id,
        categoryId: catRaw.id,
        classification: "RAW_MATERIAL",
        canPurchase: true,
        canSell: true,
        canConsumeInProd: true,
        canProduceInProd: false,
        defaultPurchaseRate: "380.00",
        defaultSellingRate: "540.00",
        reorder: "200",
      },
      {
        code: "FG-SAND",
        name: "Sand [DEMO]",
        localName: "Washed / Crushed Sand",
        unitId: cftUnit.id,
        categoryId: catSand.id,
        classification: "FINISHED_GOOD",
        canPurchase: false,
        canSell: true,
        canConsumeInProd: false,
        canProduceInProd: true,
        defaultPurchaseRate: "0.00",
        defaultSellingRate: "48.00",
        reorder: "2000",
      },
      {
        code: "AGG-6MM",
        name: "Aggregate – 6mm [DEMO]",
        localName: "6mm Dana",
        unitId: mtUnit.id,
        categoryId: catAgg.id,
        classification: "FINISHED_GOOD",
        canPurchase: false,
        canSell: true,
        canConsumeInProd: false,
        canProduceInProd: true,
        defaultPurchaseRate: "0.00",
        defaultSellingRate: "820.00",
        reorder: "120",
      },
      {
        code: "AGG-10MM",
        name: "Aggregate – 10mm [DEMO]",
        localName: "10mm Gitty",
        unitId: mtUnit.id,
        categoryId: catAgg.id,
        classification: "FINISHED_GOOD",
        canPurchase: false,
        canSell: true,
        canConsumeInProd: false,
        canProduceInProd: true,
        defaultPurchaseRate: "0.00",
        defaultSellingRate: "800.00",
        reorder: "150",
      },
      {
        code: "AGG-30MM",
        name: "Aggregate – 30mm [DEMO]",
        localName: "30mm Gitty",
        unitId: mtUnit.id,
        categoryId: catAgg.id,
        classification: "FINISHED_GOOD",
        canPurchase: false,
        canSell: true,
        canConsumeInProd: false,
        canProduceInProd: true,
        defaultPurchaseRate: "0.00",
        defaultSellingRate: "750.00",
        reorder: "100",
      },
      {
        code: "FG-MIX-GITTY",
        name: "Mix Gitty [DEMO]",
        localName: "GSB / Mix Gitty",
        unitId: mtUnit.id,
        categoryId: catAgg.id,
        classification: "FINISHED_GOOD",
        canPurchase: false,
        canSell: true,
        canConsumeInProd: false,
        canProduceInProd: true,
        defaultPurchaseRate: "0.00",
        defaultSellingRate: "690.00",
        reorder: "120",
      },
      {
        code: "FG-DUST",
        name: "Dust [DEMO]",
        localName: "Crusher Dust",
        unitId: mtUnit.id,
        categoryId: catSand.id,
        classification: "FINISHED_GOOD",
        canPurchase: false,
        canSell: true,
        canConsumeInProd: false,
        canProduceInProd: true,
        defaultPurchaseRate: "0.00",
        defaultSellingRate: "520.00",
        reorder: "200",
      },
      {
        code: "FG-6MM-GITTY",
        name: "6mm Gitty [DEMO]",
        localName: "6mm Chips (Separate SKU)",
        unitId: mtUnit.id,
        categoryId: catAgg.id,
        classification: "FINISHED_GOOD",
        canPurchase: false,
        canSell: true,
        canConsumeInProd: false,
        canProduceInProd: true,
        defaultPurchaseRate: "0.00",
        defaultSellingRate: "840.00",
        reorder: "100",
      },
      {
        code: "FUEL-DIESEL",
        name: "High Speed Diesel [DEMO]",
        localName: "HSD Diesel",
        unitId: ltrUnit.id,
        categoryId: catFuel.id,
        classification: "CONSUMABLE",
        canPurchase: true,
        canSell: false,
        canConsumeInProd: true,
        canProduceInProd: false,
        defaultPurchaseRate: "91.50",
        defaultSellingRate: "0.00",
        reorder: "500",
      },
    ];

    const seededMatByCode: Record<string, string> = {};
    for (const m of crusherMaterialsSeed) {
      const mat = await tx.material.upsert({
        where: { organizationId_code: { organizationId: org.id, code: m.code } },
        update: {
          categoryId: m.categoryId,
          localName: m.localName,
          classification: m.classification,
          canPurchase: m.canPurchase,
          canSell: m.canSell,
          canConsumeInProd: m.canConsumeInProd,
          canProduceInProd: m.canProduceInProd,
        },
        create: {
          organizationId: org.id,
          unitId: m.unitId,
          categoryId: m.categoryId,
          code: m.code,
          name: m.name,
          localName: m.localName,
          classification: m.classification,
          canPurchase: m.canPurchase,
          canSell: m.canSell,
          canConsumeInProd: m.canConsumeInProd,
          canProduceInProd: m.canProduceInProd,
          defaultPurchaseRate: new Prisma.Decimal(m.defaultPurchaseRate),
          defaultSellingRate: new Prisma.Decimal(m.defaultSellingRate),
          reorderLevel: new Prisma.Decimal(m.reorder),
        },
      });
      seededMatByCode[m.code] = mat.id;
    }

    // Verified unit conversion example (MT <-> KG only; never unverified volume-to-weight)
    await tx.materialUnitConversion.upsert({
      where: {
        materialId_fromUnitId_toUnitId: {
          materialId: matAgg20.id,
          fromUnitId: mtUnit.id,
          toUnitId: kgUnit.id,
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        materialId: matAgg20.id,
        fromUnitId: mtUnit.id,
        toUnitId: kgUnit.id,
        conversionFactor: new Prisma.Decimal("1000.000000"),
        densityNote: "Exact SI mass conversion (1 MT = 1000 KG)",
        isApproved: true,
      },
    });
    void m3Unit;

    // 4b. Own Material Sources (Section 6.4)
    const srcOwn1 = await tx.materialSource.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "SRC-OWN-01" } },
      update: {},
      create: {
        organizationId: org.id,
        crusherPlantId: crusherPlant.id,
        code: "SRC-OWN-01",
        name: "Ramanagara Quarry Pit-1 [DEMO]",
        location: "Ramanagara Survey No. 42",
        address: "Quarry Ridge Road, Ramanagara",
        ownershipType: "OWNED",
        miningPermitNo: "MP-KA-2026-019",
        approvedLimitQty: new Prisma.Decimal("50000.0000"),
        permitValidFrom: new Date("2026-01-01"),
        permitValidUntil: new Date("2028-12-31"),
        royaltyRatePerUnit: new Prisma.Decimal("65.00"),
        royaltyUnitCode: "MT",
      },
    });
    const srcLease1 = await tx.materialSource.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "SRC-LEASE-01" } },
      update: {},
      create: {
        organizationId: org.id,
        crusherPlantId: crusherPlant.id,
        code: "SRC-LEASE-01",
        name: "Kanakapura Gravel Riverbed Lease [DEMO]",
        location: "Kanakapura Block B",
        ownershipType: "LEASED",
        landownerName: "Shivanna Gowda",
        landownerContact: "+91-98451-22334",
        leaseAgreementRef: "LEASE-KNK-2026-04",
        miningPermitNo: "MP-KA-2026-088",
        approvedLimitQty: new Prisma.Decimal("25000.0000"),
        permitValidFrom: new Date("2026-02-01"),
        permitValidUntil: new Date("2027-06-30"),
        royaltyRatePerUnit: new Prisma.Decimal("55.00"),
        royaltyUnitCode: "MT",
      },
    });

    for (const link of [
      { sourceId: srcOwn1.id, matCode: "RAW-STONE" },
      { sourceId: srcOwn1.id, matCode: "BOULDERS" },
      { sourceId: srcLease1.id, matCode: "SAND-GRAVEL" },
      { sourceId: srcLease1.id, matCode: "SOLING" },
    ]) {
      const mId = seededMatByCode[link.matCode];
      if (mId) {
        await tx.materialSourceItem.upsert({
          where: { sourceId_materialId: { sourceId: link.sourceId, materialId: mId } },
          update: {},
          create: {
            organizationId: org.id,
            sourceId: link.sourceId,
            materialId: mId,
          },
        });
      }
    }

    // Seed initial Raw Material stock at WH-CRUSH-RAW
    if (seededMatByCode["RAW-STONE"]) {
      await tx.inventoryBalance.upsert({
        where: {
          organizationId_warehouseId_materialId: {
            organizationId: org.id,
            warehouseId: whCrusherRaw.id,
            materialId: seededMatByCode["RAW-STONE"],
          },
        },
        update: {},
        create: {
          organizationId: org.id,
          warehouseId: whCrusherRaw.id,
          materialId: seededMatByCode["RAW-STONE"],
          quantityOnHand: new Prisma.Decimal("1800.0000"),
        },
      });
    }
    if (seededMatByCode["SAND-GRAVEL"]) {
      await tx.inventoryBalance.upsert({
        where: {
          organizationId_warehouseId_materialId: {
            organizationId: org.id,
            warehouseId: whCrusherRaw.id,
            materialId: seededMatByCode["SAND-GRAVEL"],
          },
        },
        update: {},
        create: {
          organizationId: org.id,
          warehouseId: whCrusherRaw.id,
          materialId: seededMatByCode["SAND-GRAVEL"],
          quantityOnHand: new Prisma.Decimal("950.0000"),
        },
      });
    }

    await tx.material.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "SAND-M" } },
      update: {},
      create: {
        organizationId: org.id,
        unitId: mtUnit.id,
        code: "SAND-M",
        name: "Manufactured Sand (M-Sand) [DEMO]",
        classification: "FINISHED_GOOD",
        reorderLevel: new Prisma.Decimal("100"),
      },
    });
    await tx.material.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "STEEL-TMT" } },
      update: {},
      create: {
        organizationId: org.id,
        unitId: mtUnit.id,
        code: "STEEL-TMT",
        name: "TMT Steel Rebar Fe500 [DEMO]",
        classification: "RAW_MATERIAL",
        reorderLevel: new Prisma.Decimal("20"),
      },
    });

    await tx.inventoryBalance.upsert({
      where: {
        organizationId_warehouseId_materialId: {
          organizationId: org.id,
          warehouseId: whCivil.id,
          materialId: matCement.id,
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        warehouseId: whCivil.id,
        materialId: matCement.id,
        quantityOnHand: new Prisma.Decimal("1450.0000"),
      },
    });
    await tx.inventoryBalance.upsert({
      where: {
        organizationId_warehouseId_materialId: {
          organizationId: org.id,
          warehouseId: whCrusher.id,
          materialId: matAgg20.id,
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        warehouseId: whCrusher.id,
        materialId: matAgg20.id,
        quantityOnHand: new Prisma.Decimal("2840.0000"),
      },
    });
    await tx.inventoryBalance.upsert({
      where: {
        organizationId_warehouseId_materialId: {
          organizationId: org.id,
          warehouseId: whCivil.id,
          materialId: matCable.id,
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        warehouseId: whCivil.id,
        materialId: matCable.id,
        quantityOnHand: new Prisma.Decimal("3200.0000"),
      },
    });

    // 5. Projects across Civil, Electrical, and Crusher departments
    const dayMs = 86_400_000;
    const nowMs = Date.now();
    const demoProjects = [
      {
        deptId: civilDept.id,
        code: "CIV-001",
        name: "NH-48 Four-Lane Widening [DEMO]",
        budget: "45000000.00",
        status: "ACTIVE",
        location: "Tumkur Highway Km 42",
        startDate: new Date(nowMs - 45 * dayMs),
        deadlineDate: new Date(nowMs + 75 * dayMs),
      },
      {
        deptId: civilDept.id,
        code: "CIV-002",
        name: "Tech Park Commercial Tower [DEMO]",
        budget: "68000000.00",
        status: "ACTIVE",
        location: "Whitefield Sector 3",
        startDate: new Date(nowMs - 20 * dayMs),
        deadlineDate: new Date(nowMs + 120 * dayMs),
      },
      {
        deptId: civilDept.id,
        code: "CIV-003",
        name: "Municipal Storm Drain Network [DEMO]",
        budget: "22000000.00",
        status: "ACTIVE",
        location: "Yelahanka Zone B",
        startDate: new Date(nowMs - 30 * dayMs),
        deadlineDate: new Date(nowMs + 40 * dayMs),
      },
      {
        deptId: civilDept.id,
        code: "CIV-004",
        name: "Warehouse Concrete Apron [DEMO]",
        budget: "14500000.00",
        status: "COMPLETED",
        location: "Peenya Industrial Area",
        startDate: new Date(nowMs - 90 * dayMs),
        deadlineDate: new Date(nowMs - 10 * dayMs),
      },
      {
        deptId: elecDept.id,
        code: "ELE-001",
        name: "33/11kV Substation Commissioning [DEMO]",
        budget: "19500000.00",
        status: "ACTIVE",
        location: "Devanahalli Grid",
        startDate: new Date(nowMs - 25 * dayMs),
        deadlineDate: new Date(nowMs + 50 * dayMs),
      },
      {
        deptId: elecDept.id,
        code: "ELE-002",
        name: "Smart LED Streetlight Phase-1 [DEMO]",
        budget: "8400000.00",
        status: "COMPLETED",
        location: "Outer Ring Road",
        startDate: new Date(nowMs - 80 * dayMs),
        deadlineDate: new Date(nowMs - 5 * dayMs),
      },
      {
        deptId: elecDept.id,
        code: "ELE-003",
        name: "Industrial HT Cable Laying [DEMO]",
        budget: "12600000.00",
        status: "ACTIVE",
        location: "Dobbaspet Phase 2",
        startDate: new Date(nowMs - 15 * dayMs),
        deadlineDate: new Date(nowMs + 60 * dayMs),
      },
      {
        deptId: crusherDept.id,
        code: "CRU-001",
        name: "Primary Quarry Crushing & Screening [DEMO]",
        budget: "28000000.00",
        status: "ACTIVE",
        location: "Ramanagara Quarry Unit-1",
        startDate: new Date(nowMs - 60 * dayMs),
        deadlineDate: new Date(nowMs + 90 * dayMs),
      },
      {
        deptId: crusherDept.id,
        code: "CRU-002",
        name: "M-Sand Plant Stockpile Supply [DEMO]",
        budget: "16000000.00",
        status: "ACTIVE",
        location: "Kanakapura Crusher Yard",
        startDate: new Date(nowMs - 10 * dayMs),
        deadlineDate: new Date(nowMs + 80 * dayMs),
      },
    ];

    const createdProjects: Record<string, { id: string; code: string; deptId: string }> = {};
    for (const p of demoProjects) {
      const proj = await tx.project.upsert({
        where: { organizationId_code: { organizationId: org.id, code: p.code } },
        update: {
          startDate: p.startDate,
          deadlineDate: p.deadlineDate,
          location: p.location,
        },
        create: {
          organizationId: org.id,
          departmentId: p.deptId,
          branchId: hqBranch.id,
          code: p.code,
          name: p.name,
          budgetAmount: new Prisma.Decimal(p.budget),
          status: p.status,
          startDate: p.startDate,
          deadlineDate: p.deadlineDate,
          location: p.location,
          defaultWarehouseId: p.deptId === crusherDept.id ? whCrusher.id : whCivil.id,
        },
      });
      createdProjects[p.code] = { id: proj.id, code: proj.code, deptId: p.deptId };
    }

    // 5b. Demo Site Employee Logins (one per department) + Project Assignments
    const empPassHash = await argon2.hash(
      process.env.SEED_EMPLOYEE_PASSWORD ?? "Employee@123",
      { type: argon2.argon2id }
    );
    const demoSiteUsers = [
      {
        loginId: "civil.emp1",
        fullName: "Ramesh Kumar (Civil)",
        deptId: civilDept.id,
        projectCodes: ["CIV-001", "CIV-002"],
      },
      {
        loginId: "elec.emp1",
        fullName: "Arun Nair (Electrical)",
        deptId: elecDept.id,
        projectCodes: ["ELE-001", "ELE-003"],
      },
      {
        loginId: "crusher.emp1",
        fullName: "Mahesh Gowda (Crusher)",
        deptId: crusherDept.id,
        projectCodes: ["CRU-001", "CRU-002"],
      },
    ];

    for (const emp of demoSiteUsers) {
      const empUser = await tx.user.upsert({
        where: {
          organizationId_email: { organizationId: org.id, email: emp.loginId },
        },
        update: {},
        create: {
          organizationId: org.id,
          email: emp.loginId,
          fullName: emp.fullName,
          passwordHash: empPassHash,
        },
      });
      if (
        !(await tx.userRoleAssignment.findFirst({
          where: { userId: empUser.id, roleId: siteEmpRole.id },
        }))
      ) {
        await tx.userRoleAssignment.create({
          data: {
            organizationId: org.id,
            userId: empUser.id,
            roleId: siteEmpRole.id,
            departmentId: emp.deptId,
          },
        });
      }
      for (const code of emp.projectCodes) {
        const proj = createdProjects[code];
        if (proj) {
          await tx.projectAssignment.upsert({
            where: { projectId_userId: { projectId: proj.id, userId: empUser.id } },
            update: {},
            create: {
              organizationId: org.id,
              projectId: proj.id,
              userId: empUser.id,
            },
          });
        }
      }
    }

    // 6. Business Parties (Customers & Suppliers)
    const custMetro = await tx.businessParty.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CUST-METRO" } },
      update: { partyCategory: "CONTRACTOR", paymentTermsDays: 30 },
      create: {
        organizationId: org.id,
        code: "CUST-METRO",
        name: "Metro Rail Infra Corp [DEMO]",
        businessName: "Metro Rail Infra Corp Ltd",
        partyCategory: "CONTRACTOR",
        isCustomer: true,
        isSupplier: false,
        phone: "+91-98450-11223",
        billingAddress: "MG Road Towers, Bengaluru",
        gstin: "29AABCM1122K1Z9",
        creditLimit: new Prisma.Decimal("2500000.00"),
        paymentTermsDays: 30,
      },
    });
    const custApex = await tx.businessParty.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CUST-APEX" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "CUST-APEX",
        name: "Apex Builders & ReadyMix [DEMO]",
        businessName: "Apex Builders LLP",
        partyCategory: "BUILDER",
        isCustomer: true,
        isSupplier: false,
        phone: "+91-99001-33445",
        billingAddress: "Electronic City Phase 1, Bengaluru",
        creditLimit: new Prisma.Decimal("1200000.00"),
        paymentTermsDays: 15,
      },
    });
    await tx.businessParty.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "SUP-ULTRA" } },
      update: { partyCategory: "PARTS_VENDOR", paymentTermsDays: 15 },
      create: {
        organizationId: org.id,
        code: "SUP-ULTRA",
        name: "Deccan Cement & Steel Traders [DEMO]",
        businessName: "Deccan Traders Pvt Ltd",
        partyCategory: "PARTS_VENDOR",
        isCustomer: false,
        isSupplier: true,
        phone: "+91-98800-44556",
        billingAddress: "Peenya 2nd Stage, Bengaluru",
        gstin: "29AABCD4455M1Z1",
        paymentTermsDays: 15,
      },
    });
    const supQuarry = await tx.businessParty.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "SUP-QUARRY" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "SUP-QUARRY",
        name: "Nandi Boulder & Gravel Suppliers [DEMO]",
        businessName: "Nandi Quarry Enterprises",
        partyCategory: "STONE_SUPPLIER",
        isCustomer: false,
        isSupplier: true,
        phone: "+91-97400-55667",
        billingAddress: "Chikkaballapur Quarry Hub",
        paymentTermsDays: 7,
      },
    });

    // 7. Vehicles, Machinery & Employees
    const tipperVeh = await tx.vehicle.upsert({
      where: {
        organizationId_registrationNo: { organizationId: org.id, registrationNo: "KA01AK1024" },
      },
      update: {},
      create: {
        organizationId: org.id,
        registrationNo: "KA01AK1024",
        model: "Tata Prima 2825.K Tipper [DEMO]",
        documentExpiryDate: new Date(Date.now() + 14 * 86_400_000),
      },
    });
    await tx.machinery.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "JAW-250" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "JAW-250",
        name: "250 TPH Primary Jaw Crusher [DEMO]",
        nextMaintenanceAt: new Date(Date.now() + 5 * 86_400_000),
      },
    });
    await tx.employee.upsert({
      where: { organizationId_employeeCode: { organizationId: org.id, employeeCode: "EMP-101" } },
      update: {},
      create: {
        organizationId: org.id,
        employeeCode: "EMP-101",
        fullName: "Rajesh Kulkarni [DEMO]",
        roleTitle: "Senior Site Engineer",
      },
    });
    await tx.employee.upsert({
      where: { organizationId_employeeCode: { organizationId: org.id, employeeCode: "EMP-102" } },
      update: {},
      create: {
        organizationId: org.id,
        employeeCode: "EMP-102",
        fullName: "Suresh Gowda [DEMO]",
        roleTitle: "Weighbridge Operator",
      },
    });

    // 8. Configurable Tax, Sequence, Invoices, Expenses & Approvals
    const taxGst18 = await tx.taxConfig.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "GST-18" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "GST-18",
        name: "Configurable 18% Tax [DEMO]",
        ratePercent: new Prisma.Decimal("18.0000"),
      },
    });
    await tx.invoiceSequenceConfig.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "DEFAULT" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "DEFAULT",
        prefix: "AKX-26-",
        padding: 5,
        nextNumber: 3,
      },
    });

    await tx.invoice.upsert({
      where: {
        organizationId_invoiceNumber: { organizationId: org.id, invoiceNumber: "AKX-26-00001" },
      },
      update: {},
      create: {
        organizationId: org.id,
        taxConfigId: taxGst18.id,
        invoiceNumber: "AKX-26-00001",
        customerName: "Metro Rail Infra Corp [DEMO]",
        subtotal: new Prisma.Decimal("420000.00"),
        taxAmount: new Prisma.Decimal("75600.00"),
        totalAmount: new Prisma.Decimal("495600.00"),
        paidAmount: new Prisma.Decimal("350000.00"),
        status: "PARTIAL",
        issuedById: ownerUser.id,
      },
    });
    await tx.invoice.upsert({
      where: {
        organizationId_invoiceNumber: { organizationId: org.id, invoiceNumber: "AKX-26-00002" },
      },
      update: {},
      create: {
        organizationId: org.id,
        taxConfigId: taxGst18.id,
        invoiceNumber: "AKX-26-00002",
        customerName: "Karnataka State Highways [DEMO]",
        subtotal: new Prisma.Decimal("250000.00"),
        taxAmount: new Prisma.Decimal("45000.00"),
        totalAmount: new Prisma.Decimal("295000.00"),
        paidAmount: new Prisma.Decimal("295000.00"),
        status: "PAID",
        issuedById: ownerUser.id,
      },
    });

    if ((await tx.expense.count({ where: { organizationId: org.id } })) === 0) {
      await tx.expense.createMany({
        data: [
          {
            organizationId: org.id,
            category: "Fuel",
            description: "Diesel for Crusher & Tippers [DEMO]",
            amount: new Prisma.Decimal("84500.00"),
            expenseDate: new Date(),
            departmentCode: "CRUSHER",
            recordedById: ownerUser.id,
          },
          {
            organizationId: org.id,
            category: "Labour",
            description: "Site Weekly Labour Muster [DEMO]",
            amount: new Prisma.Decimal("126000.00"),
            expenseDate: new Date(),
            departmentCode: "CIVIL",
            recordedById: ownerUser.id,
          },
        ],
      });
    }

    if ((await tx.crusherDispatch.count({ where: { organizationId: org.id } })) === 0) {
      const tk = await tx.weighbridgeTicket.create({
        data: {
          organizationId: org.id,
          warehouseId: whCrusher.id,
          materialId: matAgg20.id,
          ticketNumber: "WB-26-001",
          vehicleNumber: "KA01AK1024",
          tareWeight: new Prisma.Decimal("11.2000"),
          grossWeight: new Prisma.Decimal("31.8000"),
          netWeight: new Prisma.Decimal("20.6000"),
          status: "COMPLETED",
          operatorId: ownerUser.id,
          completedAt: new Date(),
        },
      });
      await tx.crusherDispatch.create({
        data: {
          organizationId: org.id,
          ticketId: tk.id,
          warehouseId: whCrusher.id,
          materialId: matAgg20.id,
          customerName: "Metro Rail Infra Corp [DEMO]",
          quantity: new Prisma.Decimal("20.6000"),
          unitRate: new Prisma.Decimal("780.00"),
          status: "POSTED",
          createdById: ownerUser.id,
        },
      });
    }

    if ((await tx.approvalRequest.count({ where: { organizationId: org.id } })) === 0) {
      await tx.approvalRequest.create({
        data: {
          organizationId: org.id,
          resource: "purchase_orders",
          resourceId: "PO-26-009",
          amount: new Prisma.Decimal("185000.00"),
          status: "PENDING",
          requestedById: ownerUser.id,
        },
      });
    }

    if ((await tx.notification.count({ where: { organizationId: org.id } })) === 0) {
      await tx.notification.createMany({
        data: [
          {
            organizationId: org.id,
            userId: ownerUser.id,
            severity: "warning",
            title: "Pending Approval: PO-26-009",
            detail: "Purchase order for ₹1,85,000 awaits Owner sign-off.",
            href: "approvals",
          },
          {
            organizationId: org.id,
            userId: ownerUser.id,
            severity: "info",
            title: "Weighbridge Dispatch WB-26-001",
            detail: "20.6 MT 20mm Aggregate dispatched to Metro Rail Infra.",
            href: "crusher",
          },
          {
            organizationId: org.id,
            userId: ownerUser.id,
            severity: "critical",
            title: "Machinery Service Due: JAW-250",
            detail: "250 TPH Primary Jaw Crusher maintenance due within 5 days.",
            href: "machinery",
          },
        ],
      });
    }

    // 9. Crusher Phase 2 Demo Sourcing, Trip, Purchase Invoice & Payment
    if ((await tx.sourcingRecord.count({ where: { organizationId: org.id } })) === 0) {
      const rawStoneId = seededMatByCode["RAW-STONE"];
      const sandGravelId = seededMatByCode["SAND-GRAVEL"];
      const todaySeed = new Date(new Date().toISOString().slice(0, 10));

      const s1 = await tx.sourcingRecord.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          referenceNo: "SRC-DEMO-001",
          sourcingMode: "SUPPLIER_DELIVERY",
          procurementType: "RAW_STONE",
          supplierId: supQuarry.id,
          warehouseId: whCrusherRaw.id,
          status: "RECEIVED",
          purchaseDate: todaySeed,
          deliveryDate: todaySeed,
          sourceLocation: "Chikkaballapur Quarry",
          vehicleNumber: "KA40B2211",
          driverName: "Manju [DEMO]",
          transportCharges: new Prisma.Decimal("4500.00"),
          loadingCharges: new Prisma.Decimal("1200.00"),
          royaltyCharges: new Prisma.Decimal("3250.00"),
          materialValue: new Prisma.Decimal("14500.00"),
          totalAcquisitionCost: new Prisma.Decimal("23450.00"),
          royaltyChallanNo: "ROY-CH-26-01",
          createdById: ownerUser.id,
          receivedById: ownerUser.id,
          receivedAt: new Date(),
          items: {
            create: rawStoneId
              ? [
                  {
                    organizationId: org.id,
                    materialId: rawStoneId,
                    unitCode: "MT",
                    orderedQty: new Prisma.Decimal("50.0000"),
                    receivedQty: new Prisma.Decimal("50.0000"),
                    unitRate: new Prisma.Decimal("290.00"),
                    lineTotal: new Prisma.Decimal("14500.00"),
                  },
                ]
              : [],
          },
        },
      });

      await tx.purchaseInvoice.create({
        data: {
          organizationId: org.id,
          supplierId: supQuarry.id,
          sourcingRecordId: s1.id,
          invoiceNumber: "NQ-26-104",
          invoiceDate: todaySeed,
          subtotal: new Prisma.Decimal("14500.00"),
          taxAmount: new Prisma.Decimal("0.00"),
          otherCharges: new Prisma.Decimal("8950.00"),
          totalAmount: new Prisma.Decimal("23450.00"),
          paidAmount: new Prisma.Decimal("10000.00"),
          status: "PARTIAL",
          createdById: ownerUser.id,
        },
      });

      const pickupTrip = await tx.vehicleTrip.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          tripNumber: "TRP-DEMO-001",
          vehicleId: tipperVeh.id,
          vehicleNumber: "KA01AK1024",
          vehicleOwnership: "COMPANY",
          driverName: "Raju [DEMO]",
          tripPurpose: "SELF_PICKUP",
          sourceLocation: "Kanakapura Pit",
          destinationLocation: "Primary Crusher Plant",
          materialId: sandGravelId,
          quantityCarried: new Prisma.Decimal("24.0000"),
          unitCode: "MT",
          startOdometer: new Prisma.Decimal("48210"),
          endOdometer: new Prisma.Decimal("48268"),
          distanceTravelled: new Prisma.Decimal("58"),
          fuelIssuedLitres: new Prisma.Decimal("25"),
          driverExpenses: new Prisma.Decimal("400.00"),
          tollCharges: new Prisma.Decimal("220.00"),
          status: "COMPLETED",
          createdById: ownerUser.id,
        },
      });

      await tx.sourcingRecord.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          referenceNo: "SRC-DEMO-002",
          sourcingMode: "SELF_PICKUP",
          procurementType: "SAND_GRAVEL",
          supplierId: supQuarry.id,
          warehouseId: whCrusherRaw.id,
          tripId: pickupTrip.id,
          status: "RECEIVED",
          purchaseDate: todaySeed,
          deliveryDate: todaySeed,
          sourceLocation: "Kanakapura Pit",
          vehicleNumber: "KA01AK1024",
          driverName: "Raju [DEMO]",
          loadingCharges: new Prisma.Decimal("600.00"),
          otherCharges: new Prisma.Decimal("620.00"),
          materialValue: new Prisma.Decimal("7680.00"),
          totalAcquisitionCost: new Prisma.Decimal("8900.00"),
          createdById: ownerUser.id,
          receivedById: ownerUser.id,
          receivedAt: new Date(),
          items: {
            create: sandGravelId
              ? [
                  {
                    organizationId: org.id,
                    materialId: sandGravelId,
                    unitCode: "MT",
                    orderedQty: new Prisma.Decimal("24.0000"),
                    receivedQty: new Prisma.Decimal("24.0000"),
                    unitRate: new Prisma.Decimal("320.00"),
                    lineTotal: new Prisma.Decimal("7680.00"),
                  },
                ]
              : [],
          },
        },
      });

      await tx.sourcingRecord.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          referenceNo: "SRC-DEMO-003",
          sourcingMode: "OWN_SOURCE",
          procurementType: "RAW_STONE",
          sourceId: srcOwn1.id,
          warehouseId: whCrusherRaw.id,
          status: "RECEIVED",
          purchaseDate: todaySeed,
          deliveryDate: todaySeed,
          sourceLocation: "Ramanagara Quarry Pit-1",
          vehicleNumber: "KA01AK1024",
          driverName: "Raju [DEMO]",
          royaltyCharges: new Prisma.Decimal("2600.00"),
          extractionExpenses: new Prisma.Decimal("3400.00"),
          labourExpenses: new Prisma.Decimal("1500.00"),
          transportCharges: new Prisma.Decimal("1800.00"),
          materialValue: new Prisma.Decimal("0.00"),
          totalAcquisitionCost: new Prisma.Decimal("9300.00"),
          excavatorHours: new Prisma.Decimal("4.50"),
          royaltyChallanNo: "OWN-ROY-019",
          createdById: ownerUser.id,
          receivedById: ownerUser.id,
          receivedAt: new Date(),
          items: {
            create: rawStoneId
              ? [
                  {
                    organizationId: org.id,
                    materialId: rawStoneId,
                    unitCode: "MT",
                    orderedQty: new Prisma.Decimal("40.0000"),
                    receivedQty: new Prisma.Decimal("40.0000"),
                    unitRate: new Prisma.Decimal("0.00"),
                    lineTotal: new Prisma.Decimal("0.00"),
                  },
                ]
              : [],
          },
        },
      });
    }

    // 10. Crusher Phase 3 Demo Drivers, Fleet Docs, Machinery Logs & Fuel Tank/Issues
    const drv1 = await tx.driver.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "DRV-01" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "DRV-01",
        fullName: "Raju Gowda [DEMO]",
        phone: "+91-98452-10001",
        licenseNumber: "KA01-20190012345",
        salaryType: "MONTHLY",
      },
    });
    await tx.driver.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "DRV-02" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "DRV-02",
        fullName: "Mohan Kumar [DEMO]",
        phone: "+91-98452-10002",
        licenseNumber: "KA05-20200054321",
        salaryType: "PER_TRIP",
      },
    });

    await tx.vehicle.update({
      where: { id: tipperVeh.id },
      data: {
        crusherPlantId: crusherPlant.id,
        vehicleCategory: "TIPPER",
        make: "Tata",
        ownershipType: "COMPANY",
        assignedDriverId: drv1.id,
        loadCapacity: new Prisma.Decimal("25.00"),
        capacityUnitCode: "MT",
        currentOdometer: new Prisma.Decimal("48268"),
      },
    });
    await tx.vehicle.upsert({
      where: {
        organizationId_registrationNo: { organizationId: org.id, registrationNo: "KA05TR8899" },
      },
      update: {},
      create: {
        organizationId: org.id,
        crusherPlantId: crusherPlant.id,
        registrationNo: "KA05TR8899",
        vehicleCategory: "DUMPER",
        make: "Ashok Leyland",
        model: "AVTR 2820 [DEMO]",
        ownershipType: "RENTED",
        ownerName: "Sri Balaji Transport [DEMO]",
        loadCapacity: new Prisma.Decimal("22.00"),
        capacityUnitCode: "MT",
        currentOdometer: new Prisma.Decimal("31200"),
      },
    });

    if ((await tx.vehicleDocument.count({ where: { organizationId: org.id } })) === 0) {
      await tx.vehicleDocument.createMany({
        data: [
          {
            organizationId: org.id,
            vehicleId: tipperVeh.id,
            docType: "INSURANCE",
            documentNumber: "INS-KA01-99881",
            issuingAuthority: "National Insurance",
            expiryDate: new Date(Date.now() + 10 * 86_400_000),
          },
          {
            organizationId: org.id,
            vehicleId: tipperVeh.id,
            docType: "PUC",
            documentNumber: "PUC-KA01-55210",
            issuingAuthority: "KA Transport Dept",
            expiryDate: new Date(Date.now() + 5 * 86_400_000),
          },
          {
            organizationId: org.id,
            vehicleId: tipperVeh.id,
            docType: "FITNESS",
            documentNumber: "FIT-KA01-77412",
            issuingAuthority: "RTO Bengaluru",
            expiryDate: new Date(Date.now() + 180 * 86_400_000),
          },
        ],
      });
    }

    const machExcavator = await tx.machinery.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "EXC-210" } },
      update: {},
      create: {
        organizationId: org.id,
        crusherPlantId: crusherPlant.id,
        code: "EXC-210",
        name: "Hitachi Zaxis 210 Excavator [DEMO]",
        category: "EXCAVATOR",
        manufacturer: "Tata Hitachi",
        model: "Zaxis 210LC",
        assignedLocation: "Ramanagara Quarry Pit-1",
        assignedOperator: "Nagesh [DEMO]",
        currentHourMeter: new Prisma.Decimal("1420.50"),
      },
    });
    const machDg = await tx.machinery.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "DG-250" } },
      update: {},
      create: {
        organizationId: org.id,
        crusherPlantId: crusherPlant.id,
        code: "DG-250",
        name: "Cummins 250 kVA DG Set [DEMO]",
        category: "DG_SET",
        manufacturer: "Cummins",
        model: "C250D5P",
        assignedLocation: "Primary Crusher Plant",
        assignedOperator: "Shankar [DEMO]",
        currentHourMeter: new Prisma.Decimal("980.00"),
      },
    });

    if ((await tx.machineryRunningLog.count({ where: { organizationId: org.id } })) === 0) {
      const todaySeed = new Date(new Date().toISOString().slice(0, 10));
      await tx.machineryRunningLog.createMany({
        data: [
          {
            organizationId: org.id,
            machineryId: machExcavator.id,
            logDate: todaySeed,
            shift: "DAY",
            operatorName: "Nagesh [DEMO]",
            startHourMeter: new Prisma.Decimal("1414.00"),
            endHourMeter: new Prisma.Decimal("1420.50"),
            totalRunningHours: new Prisma.Decimal("6.50"),
            dieselIssuedLitres: new Prisma.Decimal("110.00"),
            sourceLocation: "Ramanagara Quarry Pit-1",
            materialHandled: "Raw Stone Boulders",
            vehiclesLoadedCount: 12,
            createdById: ownerUser.id,
          },
          {
            organizationId: org.id,
            machineryId: machDg.id,
            logDate: todaySeed,
            shift: "DAY",
            operatorName: "Shankar [DEMO]",
            startHourMeter: new Prisma.Decimal("976.00"),
            endHourMeter: new Prisma.Decimal("980.00"),
            totalRunningHours: new Prisma.Decimal("4.00"),
            dieselIssuedLitres: new Prisma.Decimal("85.00"),
            electricityGeneratedKwh: new Prisma.Decimal("540.00"),
            reasonForOperation: "Grid power outage during peak crushing",
            createdById: ownerUser.id,
          },
        ],
      });
    }

    const mainTank = await tx.fuelTank.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "TANK-MAIN" } },
      update: {},
      create: {
        organizationId: org.id,
        crusherPlantId: crusherPlant.id,
        code: "TANK-MAIN",
        name: "Primary Yard 10KL Diesel Tank [DEMO]",
        location: "Primary Crusher Yard",
        fuelType: "HSD_DIESEL",
        capacityLitres: new Prisma.Decimal("10000.00"),
        openingBalance: new Prisma.Decimal("3400.00"),
        currentBalance: new Prisma.Decimal("3400.00"),
        minStockThreshold: new Prisma.Decimal("500.00"),
      },
    });

    if ((await tx.fuelPurchase.count({ where: { organizationId: org.id } })) === 0) {
      const todaySeed = new Date(new Date().toISOString().slice(0, 10));
      await tx.fuelPurchase.create({
        data: {
          organizationId: org.id,
          purchaseNumber: "FP-DEMO-001",
          purchaseMode: "BULK_TANK",
          tankId: mainTank.id,
          supplierName: "IndianOil Bulk Depot [DEMO]",
          fuelType: "HSD_DIESEL",
          purchaseDate: todaySeed,
          quantityLitres: new Prisma.Decimal("2000.00"),
          ratePerLitre: new Prisma.Decimal("91.50"),
          totalCost: new Prisma.Decimal("183000.00"),
          invoiceNumber: "IOC-26-881",
          createdById: ownerUser.id,
        },
      });
      await tx.fuelIssue.create({
        data: {
          organizationId: org.id,
          issueNumber: "FI-DEMO-001",
          tankId: mainTank.id,
          targetType: "VEHICLE",
          vehicleId: tipperVeh.id,
          operatorOrDriver: "Raju Gowda [DEMO]",
          quantityLitres: new Prisma.Decimal("25.00"),
          odometerReading: new Prisma.Decimal("48268"),
          estimatedCost: new Prisma.Decimal("2287.50"),
          issuedById: ownerUser.id,
        },
      });
    }

    // 8. Phase 4 Demo Finished Balances, Production Batch, Stock Reservation & Adjustment
    for (const fgSeed of [
      { code: "FG-SAND", qty: "640.0000" },
      { code: "AGG-6MM", qty: "320.0000" },
      { code: "AGG-10MM", qty: "880.0000" },
      { code: "FG-DUST", qty: "410.0000" },
    ]) {
      const matId = seededMatByCode[fgSeed.code];
      if (matId) {
        await tx.inventoryBalance.upsert({
          where: {
            organizationId_warehouseId_materialId: {
              organizationId: org.id,
              warehouseId: whCrusher.id,
              materialId: matId,
            },
          },
          update: {},
          create: {
            organizationId: org.id,
            warehouseId: whCrusher.id,
            materialId: matId,
            quantityOnHand: new Prisma.Decimal(fgSeed.qty),
          },
        });
      }
    }

    if (
      seededMatByCode["RAW-STONE"] &&
      seededMatByCode["AGG-10MM"] &&
      seededMatByCode["FG-DUST"] &&
      (await tx.crusherProductionBatch.count({ where: { organizationId: org.id } })) === 0
    ) {
      const todaySeed = new Date(new Date().toISOString().slice(0, 10));
      await tx.crusherProductionBatch.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          machineryId: machDg.id,
          batchNumber: "PROD-DEMO-001",
          cadence: "DAILY",
          productionDate: todaySeed,
          shift: "DAY",
          supervisorName: "Basavaraj [DEMO]",
          startTime: "08:00",
          endTime: "16:30",
          crusherRunningHours: new Prisma.Decimal("7.50"),
          electricityKwh: new Prisma.Decimal("620.00"),
          dgRunningHours: new Prisma.Decimal("2.00"),
          dieselConsumedLitres: new Prisma.Decimal("42.00"),
          labourCount: 10,
          labourCost: new Prisma.Decimal("6500.00"),
          utilityFuelCost: new Prisma.Decimal("8200.00"),
          machineryMaintCost: new Prisma.Decimal("1500.00"),
          rawMaterialCost: new Prisma.Decimal("64000.00"),
          totalBatchCost: new Prisma.Decimal("80200.00"),
          costAllocationMethod: "PROPORTIONAL_OUTPUT_QTY",
          downtimeMinutes: 20,
          qualityRemarks: "Clean 20mm & 10mm grading [DEMO]",
          hasMixedUnits: false,
          totalInputWeightMt: new Prisma.Decimal("200.0000"),
          totalOutputWeightMt: new Prisma.Decimal("192.0000"),
          lossWeightMt: new Prisma.Decimal("8.0000"),
          yieldPercent: new Prisma.Decimal("96.00"),
          status: "INVENTORY_POSTED",
          postedById: ownerUser.id,
          postedAt: new Date(),
          createdById: ownerUser.id,
          inputs: {
            create: [
              {
                organizationId: org.id,
                warehouseId: whCrusherRaw.id,
                materialId: seededMatByCode["RAW-STONE"],
                unitCode: "MT",
                quantityConsumed: new Prisma.Decimal("200.0000"),
                unitCost: new Prisma.Decimal("320.00"),
                totalCost: new Prisma.Decimal("64000.00"),
                weightMt: new Prisma.Decimal("200.0000"),
              },
            ],
          },
          outputs: {
            create: [
              {
                organizationId: org.id,
                warehouseId: whCrusher.id,
                materialId: matAgg20.id,
                unitCode: "MT",
                quantityProduced: new Prisma.Decimal("96.0000"),
                isByProduct: false,
                allocationSharePct: new Prisma.Decimal("60.00"),
                allocatedUnitCost: new Prisma.Decimal("501.25"),
                allocatedTotalCost: new Prisma.Decimal("48120.00"),
                weightMt: new Prisma.Decimal("96.0000"),
              },
              {
                organizationId: org.id,
                warehouseId: whCrusher.id,
                materialId: seededMatByCode["AGG-10MM"],
                unitCode: "MT",
                quantityProduced: new Prisma.Decimal("64.0000"),
                isByProduct: false,
                allocationSharePct: new Prisma.Decimal("40.00"),
                allocatedUnitCost: new Prisma.Decimal("501.25"),
                allocatedTotalCost: new Prisma.Decimal("32080.00"),
                weightMt: new Prisma.Decimal("64.0000"),
              },
              {
                organizationId: org.id,
                warehouseId: whCrusher.id,
                materialId: seededMatByCode["FG-DUST"],
                unitCode: "MT",
                quantityProduced: new Prisma.Decimal("32.0000"),
                isByProduct: true,
                allocationSharePct: new Prisma.Decimal("0.00"),
                allocatedUnitCost: new Prisma.Decimal("0.00"),
                allocatedTotalCost: new Prisma.Decimal("0.00"),
                weightMt: new Prisma.Decimal("32.0000"),
              },
            ],
          },
        },
      });

      await tx.stockReservation.create({
        data: {
          organizationId: org.id,
          warehouseId: whCrusher.id,
          materialId: matAgg20.id,
          referenceType: "CUSTOMER_ORDER",
          referenceId: "ORD-DEMO-101",
          reservedQty: new Prisma.Decimal("30.0000"),
          remarks: "Reserved for Metro Builders NH-27 dispatch [DEMO]",
          createdById: ownerUser.id,
        },
      });

      await tx.stockAdjustment.create({
        data: {
          organizationId: org.id,
          adjustmentNumber: "ADJ-DEMO-001",
          warehouseId: whCrusherRaw.id,
          materialId: seededMatByCode["RAW-STONE"],
          adjustmentType: "RECONCILIATION",
          systemQtySnapshot: new Prisma.Decimal("1800.0000"),
          physicalQty: new Prisma.Decimal("1785.0000"),
          deltaQty: new Prisma.Decimal("-15.0000"),
          reason: "Moisture & quarry hopper shrinkage reconciliation [DEMO]",
          status: "PENDING_APPROVAL",
          requestedById: ownerUser.id,
        },
      });
    }

    // 9. Phase 5 Demo Standard Price List, Rate Rule, Customer Orders, Rate Approval & Dispatch
    if ((await tx.priceList.count({ where: { organizationId: org.id } })) === 0) {
      const todaySeed = new Date(new Date().toISOString().slice(0, 10));
      await tx.rateApprovalRule.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          ruleName: "Discount Above 3% Requires Manager Approval [DEMO]",
          approvalMode: "ABOVE_DISCOUNT_PCT",
          maxAutoDiscountPct: new Prisma.Decimal("3.00"),
          approverRoleCode: "CRUSHER_MANAGER",
          isActive: true,
        },
      });

      const plItems: Array<{
        materialId: string;
        unitCode: string;
        standardRate: Prisma.Decimal;
        minimumRate: Prisma.Decimal;
        taxPercent: Prisma.Decimal;
      }> = [
        {
          materialId: matAgg20.id,
          unitCode: "MT",
          standardRate: new Prisma.Decimal("820.00"),
          minimumRate: new Prisma.Decimal("760.00"),
          taxPercent: new Prisma.Decimal("5.00"),
        },
      ];
      if (seededMatByCode["AGG-10MM"]) {
        plItems.push({
          materialId: seededMatByCode["AGG-10MM"],
          unitCode: "MT",
          standardRate: new Prisma.Decimal("800.00"),
          minimumRate: new Prisma.Decimal("740.00"),
          taxPercent: new Prisma.Decimal("5.00"),
        });
      }
      if (seededMatByCode["FG-SAND"]) {
        plItems.push({
          materialId: seededMatByCode["FG-SAND"],
          unitCode: "MT",
          standardRate: new Prisma.Decimal("920.00"),
          minimumRate: new Prisma.Decimal("850.00"),
          taxPercent: new Prisma.Decimal("5.00"),
        });
      }

      await tx.priceList.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          name: "Standard Plant Price List Q4 2026 [DEMO]",
          customerCategory: "ALL",
          effectiveDate: todaySeed,
          createdById: ownerUser.id,
          items: { create: plItems },
        },
      });

      const approvedOrd = await tx.customerOrder.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          orderNumber: "ORD-DEMO-101",
          customerId: custMetro.id,
          orderDate: todaySeed,
          deliveryLocation: "NH-27 Flyover Package-2",
          paymentTerms: "CREDIT",
          status: "PARTIAL_DISPATCH",
          salesOperatorName: "Ramesh [DEMO]",
          createdById: ownerUser.id,
          items: {
            create: [
              {
                materialId: matAgg20.id,
                unitCode: "MT",
                orderedQty: new Prisma.Decimal("250.0000"),
                fulfilledQty: new Prisma.Decimal("30.0000"),
                standardRate: new Prisma.Decimal("820.00"),
                requestedRate: new Prisma.Decimal("820.00"),
                approvedRate: new Prisma.Decimal("820.00"),
                rateLockedAt: new Date(),
                rateStatus: "AUTO_APPROVED",
                taxPercent: new Prisma.Decimal("5.00"),
              },
            ],
          },
        },
        include: { items: true },
      });

      await tx.salesDispatch.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          dispatchNumber: "DSP-DEMO-001",
          challanNumber: "DC-DEMO-001",
          orderId: approvedOrd.id,
          customerId: custMetro.id,
          dispatchDate: todaySeed,
          vehicleId: tipperVeh.id,
          vehicleNumber: tipperVeh.registrationNo,
          vehicleOwnership: "COMPANY",
          driverName: "Raju Gowda [DEMO]",
          measurementMethod: "DIGITAL_WEIGHBRIDGE",
          grossWeight: new Prisma.Decimal("42.5000"),
          tareWeight: new Prisma.Decimal("12.5000"),
          netWeight: new Prisma.Decimal("30.0000"),
          destination: "NH-27 Flyover Package-2",
          transportCharges: new Prisma.Decimal("2400.00"),
          status: "DISPATCHED",
          stockPosted: true,
          invoicedFlag: false,
          createdById: ownerUser.id,
          items: {
            create: [
              {
                orderItemId: approvedOrd.items[0].id,
                warehouseId: whCrusher.id,
                materialId: matAgg20.id,
                unitCode: "MT",
                orderedQty: new Prisma.Decimal("250.0000"),
                loadedQty: new Prisma.Decimal("30.0000"),
                dispatchedQty: new Prisma.Decimal("30.0000"),
                approvedRate: new Prisma.Decimal("820.00"),
                lineAmount: new Prisma.Decimal("24600.00"),
                taxPercent: new Prisma.Decimal("5.00"),
                taxAmount: new Prisma.Decimal("1230.00"),
                totalLineAmount: new Prisma.Decimal("25830.00"),
              },
            ],
          },
        },
      });

      // Pending special rate request order for owner approval demo
      const pendingOrd = await tx.customerOrder.create({
        data: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          orderNumber: "ORD-DEMO-102",
          customerId: custApex.id,
          orderDate: todaySeed,
          deliveryLocation: "Electronic City RMC Batching Plant",
          paymentTerms: "CREDIT",
          status: "PENDING_RATE_APPROVAL",
          salesOperatorName: "Ramesh [DEMO]",
          createdById: ownerUser.id,
          items: {
            create: [
              {
                materialId: matAgg20.id,
                unitCode: "MT",
                orderedQty: new Prisma.Decimal("500.0000"),
                standardRate: new Prisma.Decimal("820.00"),
                requestedRate: new Prisma.Decimal("770.00"),
                rateStatus: "PENDING_APPROVAL",
                taxPercent: new Prisma.Decimal("5.00"),
                remarks: "Bulk 500 MT monthly commitment discount request [DEMO]",
              },
            ],
          },
        },
        include: { items: true },
      });

      await tx.rateApprovalRequest.create({
        data: {
          organizationId: org.id,
          orderId: pendingOrd.id,
          orderItemId: pendingOrd.items[0].id,
          customerId: custApex.id,
          materialId: matAgg20.id,
          requestedQty: new Prisma.Decimal("500.0000"),
          standardRate: new Prisma.Decimal("820.00"),
          requestedRate: new Prisma.Decimal("770.00"),
          discountPercent: new Prisma.Decimal("6.10"),
          reason: "Bulk 500 MT monthly commitment discount request [DEMO]",
          status: "PENDING",
          requestedById: ownerUser.id,
          history: {
            create: {
              organizationId: org.id,
              action: "REQUESTED",
              previousRate: new Prisma.Decimal("820.00"),
              newRate: new Prisma.Decimal("770.00"),
              actorId: ownerUser.id,
              comment: "Initial sales quote submitted",
            },
          },
        },
      });
    }

    // 10. Phase 6 Demo Customer Payment & Categorized Crusher Overhead Expenses
    if ((await tx.customerPayment.count({ where: { organizationId: org.id } })) === 0) {
      const todaySeed = new Date(new Date().toISOString().slice(0, 10));
      await tx.customerPayment.create({
        data: {
          organizationId: org.id,
          paymentNumber: "RCP-DEMO-001",
          customerId: custMetro.id,
          paymentDate: todaySeed,
          amountReceived: new Prisma.Decimal("50000.00"),
          unallocatedAdvance: new Prisma.Decimal("50000.00"),
          paymentMethod: "BANK_TRANSFER",
          accountName: "HDFC Current A/c 4411",
          transactionRef: "UTR202612169981",
          receivingEmployee: "Suresh Accounts [DEMO]",
          status: "POSTED",
          remarks: "Advance against NH-27 aggregate supply [DEMO]",
          createdById: ownerUser.id,
        },
      });

      await tx.expense.createMany({
        data: [
          {
            organizationId: org.id,
            crusherPlantId: crusherPlant.id,
            expenseNumber: "EXP-DEMO-ELEC1",
            categoryCode: "ELECTRICITY_BILL",
            category: "Electricity Bills",
            description: "BESCOM HT Feeder Monthly Power Bill [DEMO]",
            amount: new Prisma.Decimal("68400.00"),
            paidAmount: new Prisma.Decimal("68400.00"),
            paymentMethod: "BANK_TRANSFER",
            expenseDate: todaySeed,
            departmentCode: "CRUSHER",
            costBucket: "DIRECT_PRODUCTION",
            metadata: {
              meterNumber: "HT-KA-99210",
              previousReading: 41200,
              currentReading: 48400,
              unitsConsumed: 7200,
            },
            recordedById: ownerUser.id,
          },
          {
            organizationId: org.id,
            crusherPlantId: crusherPlant.id,
            expenseNumber: "EXP-DEMO-FOOD1",
            categoryCode: "STAFF_FOOD",
            category: "Staff Food Expenses",
            description: "Plant crew & drivers daily mess meals [DEMO]",
            amount: new Prisma.Decimal("2400.00"),
            paidAmount: new Prisma.Decimal("2400.00"),
            paymentMethod: "CASH",
            expenseDate: todaySeed,
            departmentCode: "CRUSHER",
            costBucket: "OVERHEAD",
            metadata: { employeesFed: 16, mealType: "LUNCH_DINNER" },
            recordedById: ownerUser.id,
          },
          {
            organizationId: org.id,
            crusherPlantId: crusherPlant.id,
            expenseNumber: "EXP-DEMO-LEASE1",
            categoryCode: "LAND_LEASE",
            category: "Land Lease",
            description: "Quarry & crusher yard monthly lease instalment [DEMO]",
            amount: new Prisma.Decimal("45000.00"),
            paidAmount: new Prisma.Decimal("45000.00"),
            paymentMethod: "BANK_TRANSFER",
            expenseDate: todaySeed,
            departmentCode: "CRUSHER",
            costBucket: "OVERHEAD",
            isRecurring: true,
            recurrenceFreq: "MONTHLY",
            metadata: { landownerName: "Shivanna Gowda", leaseRef: "LEASE-KNK-2026-04" },
            recordedById: ownerUser.id,
          },
        ],
      });
    }

    // 11. Phase 7 Demo Firm Profile, Crusher Employees, Advances & Compliance Docs
    await tx.firmProfile.upsert({
      where: { organizationId: org.id },
      update: {},
      create: {
        organizationId: org.id,
        firmName: "JADUMONI STONE CRUSHER",
        legalEntityName: "Jadumoni Stone Crusher Enterprise",
        registrationNumber: "REG-AP-LS-2026-01",
        address: "DIPA, DIST.- LOWER SIANG (A.P.)",
        contactPhones: "Mob.- 7002435921, 8822885116",
        signatoryName: "Authorized Signatory",
      },
    });

    if ((await tx.complianceDocument.count({ where: { organizationId: org.id } })) === 0) {
      const empMgr = await tx.employee.upsert({
        where: { organizationId_employeeCode: { organizationId: org.id, employeeCode: "EMP-CR-01" } },
        update: {},
        create: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          employeeCode: "EMP-CR-01",
          fullName: "Basavaraj Patil [DEMO]",
          roleTitle: "Crusher Manager",
          departmentCode: "CRUSHER",
          phone: "+91-98455-11001",
          salaryType: "MONTHLY",
          salaryRate: new Prisma.Decimal("35000.00"),
          identityDocRef: "XXXX-XXXX-4412",
          bankAccountRef: "SBIN0001122-8891",
        },
      });
      const empOp = await tx.employee.upsert({
        where: { organizationId_employeeCode: { organizationId: org.id, employeeCode: "EMP-CR-02" } },
        update: {},
        create: {
          organizationId: org.id,
          crusherPlantId: crusherPlant.id,
          employeeCode: "EMP-CR-02",
          fullName: "Nagesh Kumar [DEMO]",
          roleTitle: "Excavator Operator",
          departmentCode: "CRUSHER",
          phone: "+91-98455-11002",
          salaryType: "MONTHLY",
          salaryRate: new Prisma.Decimal("24000.00"),
          assignedAssetRef: "EXC-210",
        },
      });

      const todaySeed = new Date(new Date().toISOString().slice(0, 10));
      await tx.attendanceRecord.upsert({
        where: { employeeId_workDate: { employeeId: empMgr.id, workDate: todaySeed } },
        update: {},
        create: {
          organizationId: org.id,
          employeeId: empMgr.id,
          workDate: todaySeed,
          status: "PRESENT",
          shift: "DAY",
          workingHours: new Prisma.Decimal("9.00"),
          overtimeHours: new Prisma.Decimal("1.00"),
          recordedById: ownerUser.id,
        },
      });
      await tx.employeeAdvance.create({
        data: {
          organizationId: org.id,
          employeeId: empOp.id,
          advanceDate: todaySeed,
          amount: new Prisma.Decimal("5000.00"),
          paymentMethod: "CASH",
          reason: "Festival family advance [DEMO]",
          status: "OPEN",
          createdById: ownerUser.id,
        },
      });

      await tx.complianceDocument.createMany({
        data: [
          {
            organizationId: org.id,
            crusherPlantId: crusherPlant.id,
            categoryCode: "PCB_NOC",
            title: "Pollution Control Board Consent to Operate [DEMO]",
            registrationNumber: "PCB-AP-2026-881",
            issuingAuthority: "APPCB",
            associatedAssetType: "PLANT",
            associatedAssetRef: "CRUSH-01",
            expiryDate: new Date(Date.now() + 20 * 86_400_000),
            renewalCost: new Prisma.Decimal("18500.00"),
            responsibleEmployee: "Basavaraj Patil",
          },
          {
            organizationId: org.id,
            crusherPlantId: crusherPlant.id,
            categoryCode: "MINING_PERMIT",
            title: "Quarry Mining Permit Pit-1 [DEMO]",
            registrationNumber: "MP-AP-2026-019",
            issuingAuthority: "Dept. of Mines & Geology",
            associatedAssetType: "SOURCE",
            associatedAssetRef: "SRC-OWN-01",
            expiryDate: new Date(Date.now() + 240 * 86_400_000),
            renewalCost: new Prisma.Decimal("45000.00"),
          },
          {
            organizationId: org.id,
            crusherPlantId: crusherPlant.id,
            categoryCode: "FIRM_REGISTRATION",
            title: "Permanent Firm Registration Certificate [DEMO]",
            registrationNumber: "REG-AP-LS-2026-01",
            issuingAuthority: "District Industries Centre",
            associatedAssetType: "FIRM",
            expiryDate: null,
          },
        ],
      });
    }

    // 12. Phase 8 Demo GPS Configuration (Explicitly Labelled Demo Environment)
    if ((await tx.gpsProvider.count({ where: { organizationId: org.id } })) === 0) {
      const gpsProv = await tx.gpsProvider.create({
        data: {
          organizationId: org.id,
          name: "Generic Hardware Webhook Adapter [DEMO]",
          protocolType: "WEBHOOK_JSON",
          isDemoMode: true,
        },
      });
      await tx.gpsDevice.create({
        data: {
          organizationId: org.id,
          providerId: gpsProv.id,
          vehicleId: tipperVeh.id,
          deviceImei: "IMEI-DEMO-8800112233",
          connectivityStatus: "OFFLINE",
          isDemoData: true,
        },
      });
      await tx.gpsGeofence.create({
        data: {
          organizationId: org.id,
          name: "Dipa Crusher Plant Gate [DEMO]",
          zoneType: "CRUSHER_PLANT",
          latitude: new Prisma.Decimal("27.882500"),
          longitude: new Prisma.Decimal("94.552100"),
          radiusMeters: 350,
        },
      });
    }

    // Keep unused variables referenced cleanly
    void crusherDept;
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
