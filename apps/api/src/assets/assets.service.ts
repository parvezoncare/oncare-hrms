import { Inject, Injectable } from "@nestjs/common";
import type { AssetRow, EmployeeRow } from "@peopleos/database";
import { contains } from "@peopleos/database";
import type { AssetDto, AssetStatus, AssetSummaryDto } from "@peopleos/shared-types";
import type { AssetInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";

const ACTIVE = ["ACTIVE", "ON_NOTICE", "PRE_JOINING"];
const fullName = (e: Pick<EmployeeRow, "firstName" | "lastName">) => `${e.firstName} ${e.lastName}`;
const rupees = (p: number | null) => (p === null ? null : p / 100);
const toDate = (d: string) => d;

/**
 * The asset register: things the organisation owns and gives to people (laptops, phones, SIMs,
 * ID cards, uniforms). Each asset keeps its history of who held it, and the holder confirms they
 * received it.
 */
@Injectable()
export class AssetsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private assertManage(auth: AuthContext) {
    this.access.assertOrganizationWide(auth, "asset:manage");
  }

  private async dtos(rows: AssetRow[], withHistory = false): Promise<AssetDto[]> {
    if (!rows.length) return [];
    const ids = [...new Set(rows.flatMap((r) => [r.assignedToEmployeeId, ...(withHistory ? r.history.map((h) => h.employeeId) : [])]).filter((x): x is string => !!x))];
    const people = new Map((await this.db.employee.findMany({ where: { id: { $in: ids } } })).map((e) => [e.id, e]));
    const centres = new Map((await this.db.centre.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.centreId).filter((x): x is string => !!x))] } } })).map((c) => [c.id, c]));
    const who = (id: string) => {
      const e = people.get(id);
      return e ? { id: e.id, employeeCode: e.employeeCode, name: fullName(e) } : { id, employeeCode: "", name: "Former employee" };
    };
    return rows.map((r) => ({
      id: r.id,
      assetTag: r.assetTag,
      name: r.name,
      category: r.category,
      serialNumber: r.serialNumber,
      purchaseDate: r.purchaseDate,
      purchaseCost: rupees(r.purchaseCostPaise),
      condition: r.condition,
      status: r.status,
      centre: r.centreId && centres.get(r.centreId) ? { id: r.centreId, name: centres.get(r.centreId)!.name } : null,
      holder: r.assignedToEmployeeId ? who(r.assignedToEmployeeId) : null,
      assignedAt: r.assignedAt?.toISOString() ?? null,
      acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null,
      notes: r.notes,
      history: withHistory ? [...r.history].reverse().map((h) => ({ employee: who(h.employeeId), assignedAt: h.assignedAt.toISOString(), returnedAt: h.returnedAt?.toISOString() ?? null, returnCondition: h.returnCondition, note: h.note, by: h.byName })) : [],
    }));
  }

  private async nextTag(organizationId: string): Promise<string> {
    const count = await this.db.asset.count({ where: { organizationId } });
    for (let n = count + 1; ; n++) {
      const tag = `AST-${String(n).padStart(4, "0")}`;
      if (!(await this.db.asset.findFirst({ where: { organizationId, assetTag: tag } }))) return tag;
    }
  }

  private async checkCentre(auth: AuthContext, centreId: string | null) {
    if (centreId && !(await this.db.centre.findFirst({ where: { id: centreId, organizationId: auth.organizationId } }))) throw AppError.badRequest("CENTRE_NOT_FOUND", "That centre does not exist.");
  }

  async list(auth: AuthContext, q: { page: number; pageSize: number; status?: string; category?: string; search?: string; employeeId?: string }) {
    this.assertManage(auth);
    const where: Record<string, unknown> = { organizationId: auth.organizationId, ...(q.status ? { status: q.status } : {}), ...(q.category ? { category: q.category } : {}), ...(q.employeeId ? { assignedToEmployeeId: q.employeeId } : {}) };
    if (q.search) where.$or = [{ name: contains(q.search) }, { assetTag: contains(q.search) }, { serialNumber: contains(q.search) }];
    const [total, rows] = await Promise.all([this.db.asset.count({ where }), this.db.asset.findMany({ where, orderBy: [{ assetTag: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize })]);
    return page(await this.dtos(rows), total, q);
  }

  async summary(auth: AuthContext): Promise<AssetSummaryDto> {
    this.assertManage(auth);
    const rows = await this.db.asset.findMany({ where: { organizationId: auth.organizationId } });
    const byStatus: Record<AssetStatus, number> = { AVAILABLE: 0, ASSIGNED: 0, IN_REPAIR: 0, RETIRED: 0 };
    const cats = new Map<string, { total: number; assigned: number }>();
    for (const r of rows) {
      byStatus[r.status]++;
      const c = cats.get(r.category) ?? { total: 0, assigned: 0 };
      c.total++;
      if (r.status === "ASSIGNED") c.assigned++;
      cats.set(r.category, c);
    }
    return { total: rows.length, byStatus, byCategory: [...cats].map(([category, v]) => ({ category: category as AssetDto["category"], ...v })).sort((a, b) => b.total - a.total) };
  }

  async create(auth: AuthContext, input: AssetInput, meta: RequestMeta): Promise<AssetDto> {
    this.assertManage(auth);
    await this.checkCentre(auth, input.centreId);
    const tag = input.assetTag ?? (await this.nextTag(auth.organizationId));
    try {
      const row = await this.db.asset.create({
        data: { organizationId: auth.organizationId, assetTag: tag, name: input.name, category: input.category, serialNumber: input.serialNumber ?? null, purchaseDate: input.purchaseDate ? toDate(input.purchaseDate) : null, purchaseCostPaise: input.purchaseCost === null ? null : Math.round(input.purchaseCost * 100), condition: input.condition, centreId: input.centreId, notes: input.notes ?? null, status: "AVAILABLE" },
      });
      await this.audit.record({ action: "asset.create", entityType: "Asset", entityId: row.id, actor: auth, changes: { tag, name: input.name, category: input.category }, meta });
      return (await this.dtos([row], true))[0]!;
    } catch (e) {
      if ((e as { code?: number })?.code === 11000) throw AppError.conflict("TAG_EXISTS", `An asset with the tag ${tag} already exists.`);
      throw e;
    }
  }

  private async orThrow(auth: AuthContext, id: string): Promise<AssetRow> {
    const a = await this.db.asset.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!a) throw AppError.notFound("Asset");
    return a;
  }

  async update(auth: AuthContext, id: string, input: AssetInput, meta: RequestMeta): Promise<AssetDto> {
    this.assertManage(auth);
    const a = await this.orThrow(auth, id);
    await this.checkCentre(auth, input.centreId);
    try {
      const row = await this.db.asset.update({
        where: { id },
        data: { assetTag: input.assetTag ?? a.assetTag, name: input.name, category: input.category, serialNumber: input.serialNumber ?? null, purchaseDate: input.purchaseDate ? toDate(input.purchaseDate) : null, purchaseCostPaise: input.purchaseCost === null ? null : Math.round(input.purchaseCost * 100), condition: input.condition, centreId: input.centreId, notes: input.notes ?? null },
      });
      await this.audit.record({ action: "asset.update", entityType: "Asset", entityId: id, actor: auth, changes: { tag: row.assetTag }, meta });
      return (await this.dtos([row], true))[0]!;
    } catch (e) {
      if ((e as { code?: number })?.code === 11000) throw AppError.conflict("TAG_EXISTS", "An asset with this tag already exists.");
      throw e;
    }
  }

  async get(auth: AuthContext, id: string): Promise<AssetDto> {
    const a = await this.orThrow(auth, id);
    const mine = !!auth.employeeId && a.assignedToEmployeeId === auth.employeeId;
    if (!mine) this.assertManage(auth);
    return (await this.dtos([a], !mine))[0]!;
  }

  async mine(auth: AuthContext): Promise<{ items: AssetDto[] }> {
    if (!auth.employeeId) return { items: [] };
    const rows = await this.db.asset.findMany({ where: { organizationId: auth.organizationId, assignedToEmployeeId: auth.employeeId }, orderBy: [{ assignedAt: "desc" }] });
    return { items: await this.dtos(rows) };
  }

  async assign(auth: AuthContext, id: string, employeeId: string, note: string | null, meta: RequestMeta): Promise<AssetDto> {
    this.assertManage(auth);
    const a = await this.orThrow(auth, id);
    if (a.status !== "AVAILABLE") throw AppError.conflict("NOT_AVAILABLE", a.status === "ASSIGNED" ? "This asset is already with someone. Take it back first." : "This asset cannot be given out in its current state.");
    const e = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null, status: { $in: ACTIVE } } });
    if (!e) throw AppError.badRequest("EMPLOYEE_NOT_FOUND", "Choose a current employee.");
    const now = new Date();
    const row = await this.db.asset.update({ where: { id }, data: { status: "ASSIGNED", assignedToEmployeeId: employeeId, assignedAt: now, acknowledgedAt: null, history: [...a.history, { employeeId, assignedAt: now, returnedAt: null, returnCondition: null, note, byName: auth.displayName }] } });
    await this.audit.record({ action: "asset.assign", entityType: "Asset", entityId: id, actor: auth, changes: { tag: a.assetTag, employeeId }, meta });
    const user = await this.db.user.findFirst({ where: { employeeId } });
    if (user) await this.notifications.notify([user.id], { organizationId: auth.organizationId, kind: "asset.assigned", title: `${a.name} (${a.assetTag}) has been given to you`, body: "Please confirm that you have received it.", link: "/assets", email: { buttonLabel: "Open my assets" } });
    return (await this.dtos([row], true))[0]!;
  }

  async return(auth: AuthContext, id: string, input: { condition: AssetRow["condition"]; next: "AVAILABLE" | "IN_REPAIR" | "RETIRED"; note: string | null }, meta: RequestMeta): Promise<AssetDto> {
    this.assertManage(auth);
    const a = await this.orThrow(auth, id);
    if (a.status !== "ASSIGNED" || !a.assignedToEmployeeId) throw AppError.conflict("NOT_ASSIGNED", "This asset is not with anyone.");
    const history = [...a.history];
    const open = history.length - 1;
    if (open >= 0 && !history[open]!.returnedAt) history[open] = { ...history[open]!, returnedAt: new Date(), returnCondition: input.condition, note: input.note ?? history[open]!.note };
    const row = await this.db.asset.update({ where: { id }, data: { status: input.next, condition: input.condition, assignedToEmployeeId: null, assignedAt: null, acknowledgedAt: null, history } });
    await this.audit.record({ action: "asset.return", entityType: "Asset", entityId: id, actor: auth, changes: { tag: a.assetTag, condition: input.condition, next: input.next }, meta });
    return (await this.dtos([row], true))[0]!;
  }

  async setStatus(auth: AuthContext, id: string, status: "AVAILABLE" | "IN_REPAIR" | "RETIRED", meta: RequestMeta): Promise<AssetDto> {
    this.assertManage(auth);
    const a = await this.orThrow(auth, id);
    if (a.status === "ASSIGNED") throw AppError.conflict("ASSIGNED", "Take the asset back from its holder first.");
    const row = await this.db.asset.update({ where: { id }, data: { status } });
    await this.audit.record({ action: "asset.status", entityType: "Asset", entityId: id, actor: auth, changes: { from: a.status, to: status }, meta });
    return (await this.dtos([row], true))[0]!;
  }

  async acknowledge(auth: AuthContext, id: string, meta: RequestMeta): Promise<AssetDto> {
    const a = await this.orThrow(auth, id);
    if (!auth.employeeId || a.assignedToEmployeeId !== auth.employeeId) throw AppError.notFound("Asset");
    if (a.acknowledgedAt) return (await this.dtos([a]))[0]!;
    const row = await this.db.asset.update({ where: { id }, data: { acknowledgedAt: new Date() } });
    await this.audit.record({ action: "asset.acknowledge", entityType: "Asset", entityId: id, actor: auth, changes: { tag: a.assetTag }, meta });
    return (await this.dtos([row]))[0]!;
  }
}
