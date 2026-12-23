import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client/client";

export * from "./generated/client/client";
export * from "./bootstrap";

export interface CreatePrismaClientOptions {
  connectionString: string;
  log?: ("query" | "info" | "warn" | "error")[];
}

/** Builds a Prisma client on the node-postgres driver adapter (Prisma 7 requires an adapter). */
export function createPrismaClient(options: CreatePrismaClientOptions): PrismaClient {
  const adapter = new PrismaPg({ connectionString: options.connectionString });
  return new PrismaClient({ adapter, log: options.log });
}
