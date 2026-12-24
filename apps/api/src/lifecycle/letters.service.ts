import { Inject, Injectable } from "@nestjs/common";
import type { LetterDto, LetterTemplateDto } from "@peopleos/shared-types";
import { letterKeySchema, type LetterKey } from "@peopleos/validation";
import { AuditService } from "../audit/audit.service";
import { AccessService } from "../access/access.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";
import { DEFAULT_LETTERS, LETTER_NAMES, LETTER_PLACEHOLDERS } from "./default-letters";

const KEYS = letterKeySchema.options;
const longDate = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "[not set]");

/**
 * Letters HR hands to employees (offer, appointment, confirmation, experience, relieving). The
 * wording is a template with {{placeholders}}; HR can change it, and anything not changed uses the
 * built-in wording. A letter is built fresh from the employee's record each time it is opened.
 */
@Injectable()
export class LettersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
  ) {}

  async templates(auth: AuthContext): Promise<{ items: LetterTemplateDto[] }> {
    const custom = new Map((await this.db.letterTemplate.findMany({ where: { organizationId: auth.organizationId } })).map((t) => [t.key, t.body]));
    return { items: KEYS.map((key) => ({ key, name: LETTER_NAMES[key], body: custom.get(key) ?? DEFAULT_LETTERS[key], isCustom: custom.has(key), placeholders: [...LETTER_PLACEHOLDERS] })) };
  }

  async saveTemplate(auth: AuthContext, key: LetterKey, body: string, meta: RequestMeta): Promise<LetterTemplateDto> {
    this.access.assertOrganizationWide(auth, "organization:manage");
    const unknown = [...body.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]!).filter((n) => !(LETTER_PLACEHOLDERS as readonly string[]).includes(n));
    if (unknown.length) throw AppError.badRequest("UNKNOWN_PLACEHOLDER", `These names are not known: ${[...new Set(unknown)].join(", ")}. Use ${LETTER_PLACEHOLDERS.join(", ")}.`);
    const existing = await this.db.letterTemplate.findFirst({ where: { organizationId: auth.organizationId, key } });
    await this.db.transaction(async (tx) => {
      if (existing) await this.db.letterTemplate.update({ where: { id: existing.id }, data: { body }, tx });
      else await this.db.letterTemplate.create({ data: { organizationId: auth.organizationId, key, body }, tx });
      await this.audit.record({ action: "letter_template.update", entityType: "LetterTemplate", entityId: existing?.id ?? null, actor: auth, changes: { key }, meta }, tx);
    });
    return (await this.templates(auth)).items.find((t) => t.key === key)!;
  }

  /** Goes back to the built-in wording. */
  async resetTemplate(auth: AuthContext, key: LetterKey, meta: RequestMeta): Promise<LetterTemplateDto> {
    this.access.assertOrganizationWide(auth, "organization:manage");
    const existing = await this.db.letterTemplate.findFirst({ where: { organizationId: auth.organizationId, key } });
    if (existing) {
      await this.db.letterTemplate.delete({ where: { id: existing.id } });
      await this.audit.record({ action: "letter_template.reset", entityType: "LetterTemplate", entityId: existing.id, actor: auth, changes: { key }, meta });
    }
    return (await this.templates(auth)).items.find((t) => t.key === key)!;
  }

  /** The letter for one employee, with their details filled in. */
  async letterFor(auth: AuthContext, employeeId: string, key: LetterKey): Promise<LetterDto> {
    const e = await this.employees.get(auth, employeeId);
    if (!e.permissions.update) throw AppError.forbidden();
    const org = await this.db.organization.findByIdOrThrow(auth.organizationId);
    const exit = await this.db.separation.findFirst({ where: { employeeId, status: { $in: ["APPROVED", "COMPLETED"] } }, orderBy: { createdAt: "desc" } });
    const body = (await this.templates(auth)).items.find((t) => t.key === key)!.body;
    const name = `${e.firstName} ${e.lastName}`;
    const values: Record<(typeof LETTER_PLACEHOLDERS)[number], string> = {
      employee_name: name,
      employee_code: e.employeeCode,
      designation: e.employment?.designation.name ?? "[not set]",
      department: e.employment?.department.name ?? "[not set]",
      centre: e.employment?.centre.name ?? "[not set]",
      manager_name: e.employment?.reportingManager?.name ?? "your reporting manager",
      date_of_joining: longDate(e.dateOfJoining),
      probation_end_date: longDate(e.probationEndDate),
      confirmation_date: longDate(e.confirmationDate),
      last_working_date: longDate(exit?.lastWorkingDate),
      company_name: org.legalName ?? org.name,
      today: longDate(new Date().toISOString().slice(0, 10)),
    };
    const filled = body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, n: string) => values[n as keyof typeof values] ?? `{{${n}}}`);
    return { key, title: LETTER_NAMES[key], paragraphs: filled.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), issuedOn: values.today, employee: { id: e.id, name, employeeCode: e.employeeCode } };
  }
}