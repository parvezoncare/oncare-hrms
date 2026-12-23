import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@peopleos/database";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { PRISMA, type Db, type Tx } from "../infra/infra.module";

/** Keys whose values must never reach the audit log, at any depth. */
const REDACT = /password|secret|token|hash|otp|pan$|aadhaar|account(number)?$|ifsc/i;

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, REDACT.test(k) ? "[REDACTED]" : redact(v)]),
    );
  }
  return value;
}

/** Shallow field-level diff of two plain objects. Only changed keys are returned. */
export function diff(before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  for (const k of keys) {
    const a = before?.[k];
    const b = after?.[k];
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = { from: a ?? null, to: b ?? null };
  }
  return redact(out) as Record<string, { from: unknown; to: unknown }>;
}

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  changes?: unknown;
  /** The acting user. Omit for unauthenticated events such as failed logins. */
  actor?: Pick<AuthContext, "userId" | "email" | "organizationId"> | null;
  organizationId?: string | null;
  actorEmail?: string | null;
  meta?: RequestMeta | null;
}

@Injectable()
export class AuditService {
  constructor(@Inject(PRISMA) private readonly prisma: Db) {}

  /**
   * Writes an audit row. Pass the transaction client when the audited change happens in a
   * transaction, so the audit entry commits or rolls back together with the change.
   */
  async record(entry: AuditEntry, tx?: Tx): Promise<void> {
    const client = tx ?? this.prisma;
    await client.auditLog.create({
      data: {
        organizationId: entry.actor?.organizationId ?? entry.organizationId ?? null,
        actorUserId: entry.actor?.userId ?? null,
        actorEmail: entry.actor?.email ?? entry.actorEmail ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        changes: entry.changes === undefined ? undefined : (redact(entry.changes) as Prisma.InputJsonValue),
        ipAddress: entry.meta?.ipAddress ?? null,
        userAgent: entry.meta?.userAgent ?? null,
        requestId: entry.meta?.requestId ?? null,
      },
    });
  }
}
