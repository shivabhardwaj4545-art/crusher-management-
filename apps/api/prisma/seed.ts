import { Prisma, PrismaClient } from "@prisma/client";
import * as argon2 from "argon2";

const prisma = new PrismaClient();

async function main() {
  const org = await prisma.organization.upsert({
    where: { slug: "aikodx-demo" },
    update: {},
    create: {
      name: "aiKODX Demo Group",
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
        name: "aiKODX Infra & Electricals Pvt Ltd [DEMO]",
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
        name: "aiKODX Aggregates & Crushers LLP [DEMO]",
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

    const ownerPass = process.env.SEED_OWNER_PASSWORD ?? "Owner@aiKODX2026!";
    const viewerPass = process.env.SEED_VIEWER_PASSWORD ?? "Viewer@aiKODX2026!";

    const ownerUser = await tx.user.upsert({
      where: {
        organizationId_email: { organizationId: org.id, email: "owner@aikodx.local" },
      },
      update: {},
      create: {
        organizationId: org.id,
        email: "owner@aikodx.local",
        fullName: "aiKODX Owner",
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

    // 4. Units, Warehouses & Materials
    const mtUnit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "MT" } },
      update: {},
      create: { organizationId: org.id, code: "MT", name: "Metric Tonne" },
    });
    const bagUnit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "BAG" } },
      update: {},
      create: { organizationId: org.id, code: "BAG", name: "50kg Bag" },
    });
    const mtrUnit = await tx.unitOfMeasure.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "MTR" } },
      update: {},
      create: { organizationId: org.id, code: "MTR", name: "Metre" },
    });

    const whCivil = await tx.warehouse.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "WH-CIVIL" } },
      update: {},
      create: {
        organizationId: org.id,
        branchId: hqBranch.id,
        code: "WH-CIVIL",
        name: "Civil Central Yard [DEMO]",
      },
    });
    const whCrusher = await tx.warehouse.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "WH-CRUSH" } },
      update: {},
      create: {
        organizationId: org.id,
        branchId: hqBranch.id,
        code: "WH-CRUSH",
        name: "Crusher Finished Stockpile [DEMO]",
      },
    });

    const matCement = await tx.material.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CEM-OPC53" } },
      update: {},
      create: {
        organizationId: org.id,
        unitId: bagUnit.id,
        code: "CEM-OPC53",
        name: "OPC 53 Grade Cement [DEMO]",
        reorderLevel: new Prisma.Decimal("200"),
      },
    });
    const matAgg20 = await tx.material.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "AGG-20MM" } },
      update: {},
      create: {
        organizationId: org.id,
        unitId: mtUnit.id,
        code: "AGG-20MM",
        name: "20mm Crushed Aggregate [DEMO]",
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
        reorderLevel: new Prisma.Decimal("500"),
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

    // 5. Projects: 5 Civil + 3 Electrical (Section 31)
    const demoProjects = [
      { deptId: civilDept.id, code: "CIV-001", name: "NH-48 Four-Lane Widening [DEMO]", budget: "45000000.00", status: "ACTIVE" },
      { deptId: civilDept.id, code: "CIV-002", name: "Tech Park Commercial Tower [DEMO]", budget: "68000000.00", status: "ACTIVE" },
      { deptId: civilDept.id, code: "CIV-003", name: "Municipal Storm Drain Network [DEMO]", budget: "22000000.00", status: "ACTIVE" },
      { deptId: civilDept.id, code: "CIV-004", name: "Warehouse Concrete Apron [DEMO]", budget: "14500000.00", status: "COMPLETED" },
      { deptId: civilDept.id, code: "CIV-005", name: "Bridge Pier & Culvert Pkg-2 [DEMO]", budget: "31000000.00", status: "ACTIVE" },
      { deptId: elecDept.id, code: "ELE-001", name: "33/11kV Substation Commissioning [DEMO]", budget: "19500000.00", status: "ACTIVE" },
      { deptId: elecDept.id, code: "ELE-002", name: "Smart LED Streetlight Phase-1 [DEMO]", budget: "8400000.00", status: "COMPLETED" },
      { deptId: elecDept.id, code: "ELE-003", name: "Industrial HT Cable Laying [DEMO]", budget: "12600000.00", status: "ACTIVE" },
    ];

    for (const p of demoProjects) {
      await tx.project.upsert({
        where: { organizationId_code: { organizationId: org.id, code: p.code } },
        update: {},
        create: {
          organizationId: org.id,
          departmentId: p.deptId,
          branchId: hqBranch.id,
          code: p.code,
          name: p.name,
          budgetAmount: new Prisma.Decimal(p.budget),
          status: p.status,
        },
      });
    }

    // 6. Business Parties (Customers & Suppliers)
    await tx.businessParty.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "CUST-METRO" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "CUST-METRO",
        name: "Metro Rail Infra Corp [DEMO]",
        isCustomer: true,
        isSupplier: false,
        phone: "+91-98450-11223",
        gstin: "29AABCM1122K1Z9",
        creditLimit: new Prisma.Decimal("2500000.00"),
      },
    });
    await tx.businessParty.upsert({
      where: { organizationId_code: { organizationId: org.id, code: "SUP-ULTRA" } },
      update: {},
      create: {
        organizationId: org.id,
        code: "SUP-ULTRA",
        name: "Deccan Cement & Steel Traders [DEMO]",
        isCustomer: false,
        isSupplier: true,
        phone: "+91-98800-44556",
        gstin: "29AABCD4455M1Z1",
      },
    });

    // 7. Vehicles, Machinery & Employees
    await tx.vehicle.upsert({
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
