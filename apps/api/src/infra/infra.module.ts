import { Global, Inject, Injectable, Module, OnApplicationShutdown } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@peopleos/database";
import { ENV, loadEnv, type Env } from "../config/env";
import { FieldEncryption } from "../crypto/field-encryption";

export const PRISMA = Symbol("PRISMA");
export type Db = PrismaClient;
/** Transaction client handed to callbacks of `prisma.$transaction`. */
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

@Injectable()
class PrismaLifecycle implements OnApplicationShutdown {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}
  async onApplicationShutdown(): Promise<void> {
    await this.prisma.$disconnect();
  }
}

/** Process-wide singletons: validated environment, database client, field encryption. */
@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: (): Env => loadEnv() },
    {
      provide: PRISMA,
      inject: [ENV],
      useFactory: (env: Env) => createPrismaClient({ connectionString: env.DATABASE_URL }),
    },
    { provide: FieldEncryption, inject: [ENV], useFactory: (env: Env) => new FieldEncryption(env.FIELD_ENCRYPTION_KEY) },
    PrismaLifecycle,
  ],
  exports: [ENV, PRISMA, FieldEncryption],
})
export class InfraModule {}
