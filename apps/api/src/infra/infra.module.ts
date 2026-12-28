import { Global, Inject, Injectable, Module, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import { Database, ensureCentreDefaults, ensureSystemRoles, type Tx } from "@peopleos/database";
import { ENV, loadEnv, type Env } from "../config/env";
import { FieldEncryption } from "../crypto/field-encryption";

export const DB = Symbol("DB");
export type Db = Database;
export type { Tx };

@Injectable()
class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Database) {}
  async onApplicationShutdown(): Promise<void> {
    await this.db.disconnect();
  }
}

/** Brings the built-in roles up to date with the permission catalog, and fills missing centre settings, whenever the API starts. */
@Injectable()
class SystemRoleSync implements OnApplicationBootstrap {
  constructor(@Inject(DB) private readonly db: Database) {}
  async onApplicationBootstrap(): Promise<void> {
    for (const org of await this.db.organization.findMany()) await ensureSystemRoles(this.db, org.id);
    await ensureCentreDefaults(this.db);
  }
}

/** Process-wide singletons: validated environment, database connection, field encryption. */
@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: (): Env => loadEnv() },
    {
      provide: DB,
      inject: [ENV],
      useFactory: (env: Env) => new Database({ uri: env.MONGODB_URI }).connect(),
    },
    { provide: FieldEncryption, inject: [ENV], useFactory: (env: Env) => new FieldEncryption(env.FIELD_ENCRYPTION_KEY) },
    DatabaseLifecycle,
    SystemRoleSync,
  ],
  exports: [ENV, DB, FieldEncryption],
})
export class InfraModule {}
