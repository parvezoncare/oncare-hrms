import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { repoRoot } from "./repo-root";
import { z } from "zod";

const boolish = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required (mongodb://...)"),
  REDIS_URL: z.string().optional(),
  /** Where uploaded files (selfies, documents) are kept. Defaults to <repo>/storage. Use a persistent, private volume in production. */
  STORAGE_DIR: z.string().optional(),
  /** After a punch, the next one is refused for this long (2 hours). Tests set it low. */
  PUNCH_LOCK_SECONDS: z.coerce.number().int().min(0).default(7200),
  API_PORT: z.coerce.number().int().default(4000),
  WEB_ORIGIN: z.string().url().default("http://localhost:3000"),
  /** Extra allowed browser origins (comma-separated), e.g. a staging web host. */
  EXTRA_ALLOWED_ORIGINS: z.string().default(""),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  FIELD_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "FIELD_ENCRYPTION_KEY must be 32 bytes, base64 encoded"),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  /** Absolute session lifetimes. Assumption (documented): web 12 hours, mobile 30 days. */
  WEB_SESSION_HOURS: z.coerce.number().int().min(1).default(12),
  MOBILE_SESSION_DAYS: z.coerce.number().int().min(1).default(30),
  MAX_FAILED_LOGINS: z.coerce.number().int().min(1).default(5),
  LOCKOUT_MINUTES: z.coerce.number().int().min(1).default(15),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(120),
  LOGIN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(10),
  TRUST_PROXY: boolish.default(false),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  SENTRY_DSN: z.string().optional(),
  /** Outgoing mail (Nodemailer). Without SMTP_HOST nothing is sent: dev logs the message, tests capture it. */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: boolish.default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default("Oncare HRMS <no-reply@oncarecancer.com>"),
  /** Same as MAIL_FROM; wins when both are set. */
  EMAIL_FROM: z.string().optional(),
  /** "gmail" sends through Gmail / Google Workspace with OAuth2 (no password): needs SMTP_USER and the three GMAIL_ values. */
  EMAIL_PROVIDER: z.enum(["gmail", "smtp"]).optional(),
  GMAIL_CLIENT_ID: z.string().optional(),
  GMAIL_CLIENT_SECRET: z.string().optional(),
  GMAIL_REFRESH_TOKEN: z.string().optional(),
  /** The Gmail account that sends (and the address in "From"), and the name shown next to it. Used when SMTP_USER / EMAIL_FROM are not set. */
  GMAIL_FROM: z.string().optional(),
  GMAIL_FROM_NAME: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/**
 * Parses and validates the environment once. The API refuses to start on a bad configuration,
 * so a missing secret is a deploy-time failure instead of a runtime surprise.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (source === process.env) {
    if (cached) return cached;
    if (source.NODE_ENV !== "production") {
      // Same depth from src/config (ts) and dist/config (compiled): <repo>/.env
      loadDotenv({ path: path.join(repoRoot(__dirname), ".env"), quiet: true });
    }
  }
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  if (source === process.env) cached = parsed.data;
  return parsed.data;
}

export const ENV = Symbol("ENV");
