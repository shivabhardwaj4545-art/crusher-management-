import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  async onModuleInit() {
    if (process.env.DATABASE_URL) {
      await this.$connect().catch(() => {
        // Allows boot in unit-test or unconfigured-DB inspection contexts
      });
    }
  }

  async onModuleDestroy() {
    await this.$disconnect().catch(() => {});
  }

  /**
   * Executes a callback inside a PostgreSQL transaction with
   * `app.current_org_id` scoped for Row-Level Security (RLS).
   */
  async runInTenantTransaction<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>
  ): Promise<T> {
    return this.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_org_id', ${organizationId}, true)`;
      return fn(tx);
    });
  }
}
