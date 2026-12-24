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
        name: "Jadumoni Stone Crusher",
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
    await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CM" } },
      update: { name: "Cubic Meter (m³)" },
      create: { organizationId: org.id, code: "CM", name: "Cubic Meter (m³)" },
    });
    await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "MT" } },
      update: {},
      create: { organizationId: org.id, code: "MT", name: "Metric Tonne" },
    });
    await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "KG" } },
      update: {},
      create: { organizationId: org.id, code: "KG", name: "Kilogram" },
    });
    await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "LTR" } },
      update: {},
      create: { organizationId: org.id, code: "LTR", name: "Litre" },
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

    await tx.materialCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "RAW_STONE" } },
      update: {},
      create: { organizationId: org.id, code: "RAW_STONE", name: "Raw Stone & Gravel" },
    });
    await tx.materialCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "AGGREGATES" } },
      update: {},
      create: { organizationId: org.id, code: "AGGREGATES", name: "Crushed Aggregates & Gitty" },
    });
    await tx.materialCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "SAND_DUST" } },
      update: {},
      create: { organizationId: org.id, code: "SAND_DUST", name: "Sand & Crusher Dust" },
    });
    await tx.materialCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "FUEL" } },
      update: {},
      create: { organizationId: org.id, code: "FUEL", name: "Fuel & Lubricants" },
    });

    // Materials are NOT predefined: operators add all crusher materials manually.

    // 4b. Own Material Sources (Section 6.4)
    await tx.materialSource.upsert({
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
    await tx.materialSource.upsert({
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

    // Weighbridge & sourcing/production/order demo entries are omitted when no materials are pre-seeded.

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

    // Material-dependent demo sourcing records are skipped because materials are added manually.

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

    // 8-9. Production, stock & order demos are omitted so materials stay empty until added manually.
    if ((await tx.rateApprovalRule.count({ where: { organizationId: org.id } })) === 0) {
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
