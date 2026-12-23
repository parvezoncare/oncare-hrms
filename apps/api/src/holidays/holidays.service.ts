import { Inject, Injectable } from "@nestjs/common";
import type { HolidayRow } from "@peopleos/database";
import type { HolidayInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";

/** Answers "is this date a holiday for this centre?" for a range of dates, from one query. */
export class HolidayCalendar {
  constructor(private readonly rows: HolidayRow[]) {}
  /** Name of the public holiday on `date` that applies to `centreId`, or null. Optional holidays are not days off by themselves. */
  nameOn(date: string, centreId: string | null | undefined): string | null {
    for (const h of this.rows) {
      if (h.date !== date || h.type !== "PUBLIC") continue;
      if (h.centreIds.length === 0 || (centreId && h.centreIds.includes(centreId))) return h.name;
    }
    return null;
  }
  isHoliday(date: string, centreId: string | null | undefined): boolean {
    return this.nameOn(date, centreId) !== null;
  }
}

const toDto = (h: HolidayRow) => ({ id: h.id, date: h.date, name: h.name, type: h.type, centreIds: h.centreIds });

@Injectable()
export class HolidaysService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Holiday lookups for the attendance and leave modules. */
  async calendar(organizationId: string, from: string, to: string): Promise<HolidayCalendar> {
    return new HolidayCalendar(await this.db.holiday.findMany({ where: { organizationId, date: { $gte: from, $lte: to } } }));
  }

  async list(auth: AuthContext, q: { year?: number; centreId?: string }) {
    const year = q.year ?? new Date().getUTCFullYear();
    const rows = await this.db.holiday.findMany({ where: { organizationId: auth.organizationId, date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }, orderBy: [{ date: "asc" }, { name: "asc" }] });
    const items = q.centreId ? rows.filter((h) => h.centreIds.length === 0 || h.centreIds.includes(q.centreId!)) : rows;
    return { year, items: items.map(toDto) };
  }

  private async assertCentres(auth: AuthContext, ids: string[]) {
    if (!ids.length) return;
    const found = await this.db.centre.count({ where: { id: { $in: ids }, organizationId: auth.organizationId, deletedAt: null } });
    if (found !== new Set(ids).size) throw AppError.badRequest("CENTRE_NOT_FOUND", "One of the chosen centres does not exist");
  }

  async create(auth: AuthContext, input: HolidayInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "holiday:manage");
    await this.assertCentres(auth, input.centreIds);
    return this.db.transaction(async (tx) => {
      const row = await this.db.holiday.create({ data: { ...input, centreIds: [...new Set(input.centreIds)], organizationId: auth.organizationId }, tx });
      await this.audit.record({ action: "holiday.create", entityType: "Holiday", entityId: row.id, actor: auth, changes: diff(null, toDto(row)), meta }, tx);
      return toDto(row);
    });
  }

  async update(auth: AuthContext, id: string, input: HolidayInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "holiday:manage");
    await this.assertCentres(auth, input.centreIds);
    return this.db.transaction(async (tx) => {
      const before = await this.db.holiday.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Holiday");
      const after = await this.db.holiday.update({ where: { id }, data: { ...input, centreIds: [...new Set(input.centreIds)] }, tx });
      await this.audit.record({ action: "holiday.update", entityType: "Holiday", entityId: id, actor: auth, changes: diff(toDto(before), toDto(after)), meta }, tx);
      return toDto(after);
    });
  }

  async remove(auth: AuthContext, id: string, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "holiday:manage");
    await this.db.transaction(async (tx) => {
      const before = await this.db.holiday.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Holiday");
      await this.db.holiday.delete({ where: { id }, tx });
      await this.audit.record({ action: "holiday.delete", entityType: "Holiday", entityId: id, actor: auth, changes: toDto(before), meta }, tx);
    });
  }
}
