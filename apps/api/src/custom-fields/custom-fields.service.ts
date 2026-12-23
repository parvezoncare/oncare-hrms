import { Inject, Injectable } from "@nestjs/common";
import { contains, type CustomFieldRow } from "@peopleos/database";
import { hasPermission } from "@peopleos/business-rules";
import type { CustomFieldInput, CustomFieldUpdate, CustomFieldValues } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { page } from "../org/list";

type Value = string | number | boolean | null;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Turns one submitted value into what is stored, or explains what is wrong with it. */
function coerce(def: CustomFieldRow, raw: unknown): Value {
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) return null;
  const bad = (msg: string) => new AppError("CUSTOM_FIELD_INVALID", `${def.label}: ${msg}`, 422, { key: def.key });
  switch (def.type) {
    case "TEXT": {
      const s = String(raw).trim();
      if (s.length > 500) throw bad("at most 500 characters");
      return s;
    }
    case "NUMBER": {
      const n = typeof raw === "number" ? raw : Number(String(raw).trim());
      if (!Number.isFinite(n)) throw bad("enter a number");
      return n;
    }
    case "DATE": {
      const s = String(raw).trim();
      if (!ISO_DATE.test(s) || new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) throw bad("enter a real date (YYYY-MM-DD)");
      return s;
    }
    case "SELECT": {
      const s = String(raw).trim();
      if (!def.options.includes(s)) throw bad(`choose one of: ${def.options.join(", ")}`);
      return s;
    }
    case "CHECKBOX": {
      if (raw === true || raw === "true") return true;
      if (raw === false || raw === "false") return false;
      throw bad("choose yes or no");
    }
  }
}

@Injectable()
export class CustomFieldsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Fields are read by anyone who can see employees, so the forms can show them. */
  async list(auth: AuthContext, q: { page: number; pageSize: number; search?: string; isActive?: boolean }) {
    if (!hasPermission(auth.grants, "employee:read") && !hasPermission(auth.grants, "custom_field:manage")) throw AppError.forbidden();
    const where = {
      organizationId: auth.organizationId,
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.search ? { $or: [{ label: contains(q.search) }, { key: contains(q.search) }] } : {}),
    };
    const [total, items] = await Promise.all([
      this.db.customField.count({ where }),
      this.db.customField.findMany({ where, orderBy: [{ isActive: "desc" }, { section: "asc" }, { sortOrder: "asc" }, { label: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(items, total, q);
  }

  async create(auth: AuthContext, input: CustomFieldInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "custom_field:manage");
    return this.db.transaction(async (tx) => {
      const row = await this.db.customField.create({ data: { ...input, options: input.type === "SELECT" ? input.options : [], organizationId: auth.organizationId }, tx });
      await this.audit.record({ action: "custom_field.create", entityType: "CustomField", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  async update(auth: AuthContext, id: string, input: CustomFieldUpdate, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "custom_field:manage");
    return this.db.transaction(async (tx) => {
      const before = await this.db.customField.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Custom field");
      if (before.type === "SELECT" && input.options.length < 2) throw AppError.badRequest("OPTIONS_REQUIRED", "A dropdown needs at least two choices.");
      const after = await this.db.customField.update({ where: { id }, data: { ...input, options: before.type === "SELECT" ? input.options : [] }, tx });
      await this.audit.record({ action: "custom_field.update", entityType: "CustomField", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "custom_field:manage");
    return this.db.transaction(async (tx) => {
      const before = await this.db.customField.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Custom field");
      const after = await this.db.customField.update({ where: { id }, data: { isActive }, tx });
      await this.audit.record({ action: isActive ? "custom_field.activate" : "custom_field.deactivate", entityType: "CustomField", entityId: id, actor: auth, changes: diff({ isActive: before.isActive }, { isActive }), meta }, tx);
      return after;
    });
  }

  // ------------------------------------------------------ used by the employee service

  /**
   * Checks submitted values against the field definitions and returns the values to store.
   * `existing` is what the employee has now: on update only the submitted keys change and `null`
   * clears one. A new employee must have every required field.
   */
  async prepare(organizationId: string, submitted: CustomFieldValues, opts: { existing?: Record<string, Value>; canSeeSensitive: boolean }): Promise<{ values: Record<string, Value>; changedKeys: string[] }> {
    const defs = await this.db.customField.findMany({ where: { organizationId, isActive: true } });
    const byKey = new Map(defs.map((d) => [d.key, d]));
    const values: Record<string, Value> = { ...(opts.existing ?? {}) };
    const changedKeys: string[] = [];
    for (const [key, raw] of Object.entries(submitted)) {
      const def = byKey.get(key);
      if (!def) throw new AppError("CUSTOM_FIELD_UNKNOWN", `"${key}" is not a field in use.`, 422, { key });
      if (def.sensitive && !opts.canSeeSensitive) throw AppError.forbidden("CUSTOM_FIELD_SENSITIVE", `You cannot change ${def.label}.`);
      const value = coerce(def, raw);
      if (value === null) delete values[key];
      else values[key] = value;
      if (values[key] !== opts.existing?.[key]) changedKeys.push(key);
    }
    const missing = defs.filter((d) => d.required && (opts.existing === undefined ? true : mentions(submitted, d.key)) && values[d.key] === undefined);
    if (missing.length) throw new AppError("CUSTOM_FIELD_REQUIRED", `Fill in: ${missing.map((d) => d.label).join(", ")}.`, 422, { keys: missing.map((d) => d.key) });
    return { values, changedKeys };
  }

  /** Stored values with sensitive ones left out for people who may not see them, and retired fields left out. */
  async visible(organizationId: string, stored: Record<string, Value> | undefined, canSeeSensitive: boolean): Promise<Record<string, Value>> {
    const defs = await this.db.customField.findMany({ where: { organizationId, isActive: true } });
    const out: Record<string, Value> = {};
    for (const d of defs) {
      if (stored && stored[d.key] !== undefined && (!d.sensitive || canSeeSensitive)) out[d.key] = stored[d.key]!;
    }
    return out;
  }
}

/** True when the submission mentions this key (so an update may not blank a required value it touches). */
const mentions = (submitted: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(submitted, k);
