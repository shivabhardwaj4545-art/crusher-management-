import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { ApprovalsController } from "./approvals/approvals.controller";
import { ApprovalsService } from "./approvals/approvals.service";
import { AuthController } from "./auth/auth.controller";
import { AuthGuard } from "./auth/auth.guard";
import { AuthService } from "./auth/auth.service";
import { CsrfGuard } from "./auth/csrf.guard";
import { RequestIdMiddleware } from "./common/middleware/request-id.middleware";
import { CrusherController } from "./crusher/crusher.controller";
import { CrusherService } from "./crusher/crusher.service";
import { CrusherConfigController } from "./crusher-config/crusher-config.controller";
import { CrusherConfigService } from "./crusher-config/crusher-config.service";
import { CrusherFinanceController } from "./crusher-finance/crusher-finance.controller";
import { CrusherFinanceService } from "./crusher-finance/crusher-finance.service";
import { CrusherFleetController } from "./crusher-fleet/crusher-fleet.controller";
import { CrusherFleetService } from "./crusher-fleet/crusher-fleet.service";
import { CrusherHrComplianceController } from "./crusher-hr-compliance/crusher-hr-compliance.controller";
import { CrusherHrComplianceService } from "./crusher-hr-compliance/crusher-hr-compliance.service";
import { CrusherHubController } from "./crusher-hub/crusher-hub.controller";
import { CrusherHubService } from "./crusher-hub/crusher-hub.service";
import { DocumentsController } from "./documents/documents.controller";
import { DocumentsService } from "./documents/documents.service";
import { FieldController } from "./field/field.controller";
import { FieldService } from "./field/field.service";
import { FinanceController } from "./finance/finance.controller";
import { FinanceService } from "./finance/finance.service";
import { FleetController } from "./fleet/fleet.controller";
import { FleetService } from "./fleet/fleet.service";
import { FuelController } from "./fuel/fuel.controller";
import { FuelService } from "./fuel/fuel.service";
import { HealthController } from "./health/health.controller";
import { HrController } from "./hr/hr.controller";
import { HrService } from "./hr/hr.service";
import { OperationsController } from "./operations/operations.controller";
import { NotificationsController } from "./notifications/notifications.controller";
import { InventoryController } from "./inventory/inventory.controller";
import { InventoryService } from "./inventory/inventory.service";
import { OutboxService } from "./outbox/outbox.service";
import { PrismaService } from "./prisma/prisma.service";
import { ProcurementController } from "./procurement/procurement.controller";
import { ProcurementService } from "./procurement/procurement.service";
import { ProductionController } from "./production/production.controller";
import { ProductionService } from "./production/production.service";
import { SalesController } from "./sales/sales.controller";
import { SalesService } from "./sales/sales.service";
import { ProjectsController } from "./projects/projects.controller";
import { ProjectsService } from "./projects/projects.service";
import { PermissionsGuard } from "./rbac/permissions.guard";
import { RealtimeGateway } from "./realtime/realtime.gateway";
import { RedisService } from "./redis/redis.service";
import { SearchReportsController } from "./reports/search-reports.controller";
import { DashboardController } from "./reports/dashboard.controller";
import { SourcingController } from "./sourcing/sourcing.controller";
import { SourcingService } from "./sourcing/sourcing.service";
import { TransfersController } from "./transfers/transfers.controller";
import { TransfersService } from "./transfers/transfers.service";
import { UsersController } from "./users/users.controller";
import { UsersService } from "./users/users.service";

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: Number(process.env.THROTTLE_API_TTL_MS ?? 60_000),
        limit: Number(process.env.THROTTLE_API_LIMIT ?? 120),
      },
    ]),
  ],
  controllers: [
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
  ],
  providers: [
    PrismaService,
    RedisService,
    AuthService,
    AuthGuard,
    CsrfGuard,
    PermissionsGuard,
    RealtimeGateway,
    OutboxService,
    DocumentsService,
    InventoryService,
    ProjectsService,
    TransfersService,
    CrusherService,
    CrusherConfigService,
    CrusherFinanceService,
    CrusherFleetService,
    CrusherHrComplianceService,
    CrusherHubService,
    FuelService,
    ProductionService,
    SalesService,
    SourcingService,
    ProcurementService,
    FinanceService,
    ApprovalsService,
    FleetService,
    HrService,
    UsersService,
    FieldService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes("*");
  }
}
