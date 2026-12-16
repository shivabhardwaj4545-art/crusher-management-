import { HEADERS_METADATA } from "@nestjs/common/constants";
import { describe, expect, it } from "vitest";
import { ApprovalsController } from "../approvals/approvals.controller";
import { AuthController } from "../auth/auth.controller";
import { CrusherController } from "../crusher/crusher.controller";
import { CrusherConfigController } from "../crusher-config/crusher-config.controller";
import { CrusherFinanceController } from "../crusher-finance/crusher-finance.controller";
import { CrusherFleetController } from "../crusher-fleet/crusher-fleet.controller";
import { CrusherHrComplianceController } from "../crusher-hr-compliance/crusher-hr-compliance.controller";
import { CrusherHubController } from "../crusher-hub/crusher-hub.controller";
import { DocumentsController } from "../documents/documents.controller";
import { FieldController } from "../field/field.controller";
import { FinanceController } from "../finance/finance.controller";
import { FleetController } from "../fleet/fleet.controller";
import { FuelController } from "../fuel/fuel.controller";
import { HealthController } from "../health/health.controller";
import { HrController } from "../hr/hr.controller";
import { InventoryController } from "../inventory/inventory.controller";
import { NotificationsController } from "../notifications/notifications.controller";
import { OperationsController } from "../operations/operations.controller";
import { DashboardController } from "../reports/dashboard.controller";
import { ProcurementController } from "../procurement/procurement.controller";
import { ProductionController } from "../production/production.controller";
import { SalesController } from "../sales/sales.controller";
import { ProjectsController } from "../projects/projects.controller";
import { SearchReportsController } from "../reports/search-reports.controller";
import { SourcingController } from "../sourcing/sourcing.controller";
import { TransfersController } from "../transfers/transfers.controller";
import { UsersController } from "../users/users.controller";

const ALL_API_CONTROLLERS = [
  HealthController,
  AuthController,
  DocumentsController,
  InventoryController,
  ProjectsController,
  TransfersController,
  CrusherController,
  CrusherConfigController,
  CrusherFinanceController,
  CrusherFleetController,
  CrusherHrComplianceController,
  CrusherHubController,
  FuelController,
  ProductionController,
  SalesController,
  SourcingController,
  ProcurementController,
  FinanceController,
  ApprovalsController,
  FleetController,
  HrController,
  SearchReportsController,
  OperationsController,
  DashboardController,
  NotificationsController,
  UsersController,
  FieldController,
];

describe("Edge Cache-Control Gate (Section 6)", () => {
  it("every API controller route explicitly sets Cache-Control: private, no-store", () => {
    for (const ControllerClass of ALL_API_CONTROLLERS) {
      const proto = ControllerClass.prototype as unknown as Record<
        string,
        unknown
      >;
      const methodNames = Object.getOwnPropertyNames(proto).filter(
        (name) =>
          name !== "constructor" &&
          typeof proto[name] === "function" &&
          !name.startsWith("set")
      );

      for (const methodName of methodNames) {
        const handler = proto[methodName] as object;
        const headers: Array<{ name: string; value: string }> =
          Reflect.getMetadata(HEADERS_METADATA, handler) ?? [];

        const cacheHeader = headers.find(
          (h) => h.name.toLowerCase() === "cache-control"
        );

        expect(
          cacheHeader?.value,
          `${ControllerClass.name}.${methodName} is missing Cache-Control: private, no-store`
        ).toBe("private, no-store");
      }
    }
  });
});
