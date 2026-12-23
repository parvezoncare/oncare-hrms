import { Inject, Injectable } from "@nestjs/common";
import { uuidv7 } from "@peopleos/database";
import { employeeCreateSchema, type EmployeeCreateInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { parseCsv, toCsv } from "./csv";
import { EmployeesService } from "./employees.service";

export const MAX_IMPORT_ROWS = 2000;

/** Column order of the template. The first group is required. */
export const IMPORT_COLUMNS = [
  "employeeCode",
  "firstName",
  "lastName",
  "gender",
  "dateOfBirth",
  "mobile",
  "dateOfJoining",
  "centreCode",
  "departmentCode",
  "postCode",
  "employmentType",
  "reportingManagerCode",
  "workEmail",
  "personalEmail",
  "maritalStatus",
  "bloodGroup",
  "alternateMobile",
  "currentAddress",
  "permanentAddress",
  "emergencyContactName",
  "emergencyContactRelation",
  "emergencyContactPhone",
  "probationEndDate",
  "pan",
  "aadhaar",
  "uan",
  "esiNumber",
  "bankName",
  "bankAccountHolder",
  "bankAccountNumber",
  "bankIfsc",
] as const;
type Column = (typeof IMPORT_COLUMNS)[number];

/** Columns the file must contain. Cells may still be blank where the field is optional (see the notes in the template). */
const REQUIRED_COLUMNS: Column[] = ["firstName", "lastName", "gender", "dateOfBirth", "mobile", "dateOfJoining", "centreCode", "departmentCode", "postCode"];

/** Which file column an input field's error belongs to. */
const FIELD_TO_COLUMN: Record<string, Column> = {
  centreId: "centreCode",
  departmentId: "departmentCode",
  designationId: "postCode",
  reportingManagerId: "reportingManagerCode",
};

export interface ImportRowResult {
  /** 1-based line number in the file, counting the header as line 1. */
  line: number;
  employeeCode: string | null;
  name: string;
  status: "VALID" | "ERROR" | "IMPORTED";
  errors: { column: string; message: string }[];
  employeeId?: string;
}

export interface ImportResult {
  dryRun: boolean;
  total: number;
  valid: number;
  imported: number;
  failed: number;
  unknownColumns: string[];
  rows: ImportRowResult[];
}

const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
const HEADER_LOOKUP = new Map<string, Column>(IMPORT_COLUMNS.map((c) => [normaliseHeader(c), c]));
// Friendly aliases people actually type in spreadsheets.
for (const [alias, col] of [["dob", "dateOfBirth"], ["doj", "dateOfJoining"], ["mobilenumber", "mobile"], ["phone", "mobile"], ["email", "workEmail"], ["designation", "postCode"], ["post", "postCode"], ["centre", "centreCode"], ["department", "departmentCode"], ["manager", "reportingManagerCode"], ["empcode", "employeeCode"], ["employeeid", "employeeCode"]] as const) {
  HEADER_LOOKUP.set(alias, col);
}

/** Accepts YYYY-MM-DD, DD/MM/YYYY and DD-MM-YYYY (the Indian order), returns YYYY-MM-DD or the input unchanged. */
function normaliseDate(v: string): string {
  const s = v.trim();
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : s;
}

const enumish = (v: string) => v.trim().toUpperCase().replace(/[\s-]+/g, "_");

@Injectable()
export class EmployeeImportService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
  ) {}

  /** A header row plus two example rows built from the organization's real centres, departments and posts. */
  async template(auth: AuthContext) {
    const centre = await this.db.centre.findFirst({ where: { organizationId: auth.organizationId, deletedAt: null, type: "HOSPITAL" }, orderBy: { name: "asc" } });
    const dept = centre ? await this.db.department.findFirst({ where: { centreId: centre.id, deletedAt: null }, orderBy: { name: "asc" } }) : null;
    const post = dept ? await this.db.designation.findFirst({ where: { departmentId: dept.id, deletedAt: null }, orderBy: { name: "asc" } }) : null;
    const example = (over: Partial<Record<Column, string>>): string[] => {
      const base: Partial<Record<Column, string>> = {
        firstName: "Asha",
        lastName: "Verma",
        gender: "FEMALE",
        dateOfBirth: "1994-03-15",
        mobile: "9876543210",
        dateOfJoining: "2024-04-01",
        centreCode: centre?.code ?? "BLR-VTH",
        departmentCode: dept?.code ?? "NURS",
        postCode: post?.code ?? "nurse",
        employmentType: "FULL_TIME",
        ...over,
      };
      return IMPORT_COLUMNS.map((c) => base[c] ?? "");
    };
    const csv = toCsv([
      [...IMPORT_COLUMNS],
      example({ employeeCode: "", workEmail: "asha.verma@example.com" }),
      example({ employeeCode: "", firstName: "Rohit", lastName: "Sharma", gender: "MALE", dateOfBirth: "1990-11-02", mobile: "9812345678", reportingManagerCode: "" }),
    ]);
    const notes = [
      "Required columns: firstName, lastName, gender (MALE/FEMALE/OTHER), dateOfBirth, mobile, dateOfJoining, centreCode, departmentCode, postCode.",
      "Dates: YYYY-MM-DD or DD/MM/YYYY. centreCode, departmentCode and postCode accept the code or the exact name shown in Organization.",
      "employeeCode is optional: leave it blank to get the next number (ONC-001, ONC-002...), or fill it to keep an existing code from the old system.",
      "reportingManagerCode is the employeeCode of the manager. The manager must already exist or appear earlier in the file.",
      "employmentType: FULL_TIME, PART_TIME, CONTRACT, INTERN or CONSULTANT (blank means FULL_TIME).",
    ];
    return { filename: "oncare-employee-import-template.csv", csv, notes };
  }

  /**
   * Validates a CSV file and, unless `dryRun`, creates every valid row. Rows are independent: a bad
   * row is reported with the reason and does not stop the rest. Each created employee goes through
   * exactly the same checks, scope rules and audit entry as one added in the UI.
   */
  async run(auth: AuthContext, csv: string, dryRun: boolean, meta: RequestMeta): Promise<ImportResult> {
    const table = parseCsv(csv);
    if (table.length < 2) throw AppError.badRequest("EMPTY_FILE", "The file has no employee rows. Download the template and fill it in.");
    if (table.length - 1 > MAX_IMPORT_ROWS) throw AppError.badRequest("TOO_MANY_ROWS", `A file can hold at most ${MAX_IMPORT_ROWS} employees. Split it into smaller files.`);

    const header = table[0]!.map((h) => HEADER_LOOKUP.get(normaliseHeader(h)));
    const unknownColumns = table[0]!.filter((_, i) => !header[i] && table[0]![i]!.trim() !== "");
    const present = new Set(header.filter((h): h is Column => !!h));
    const missing = REQUIRED_COLUMNS.filter((c) => !present.has(c));
    if (missing.length) throw AppError.badRequest("MISSING_COLUMNS", `The file is missing these columns: ${missing.join(", ")}`, { missing });

    const orgId = auth.organizationId;
    const [centres, departments, posts, existing] = await Promise.all([
      this.db.centre.findMany({ where: { organizationId: orgId, deletedAt: null } }),
      this.db.department.findMany({ where: { organizationId: orgId, deletedAt: null } }),
      this.db.designation.findMany({ where: { organizationId: orgId, deletedAt: null } }),
      this.db.employee.findMany({ where: { organizationId: orgId, deletedAt: null } }),
    ]);
    const byKey = <T extends { code: string; name: string; id: string }>(rows: T[]) => {
      const m = new Map<string, T>();
      for (const r of rows) {
        m.set(`c:${r.code.toUpperCase()}`, r);
        if (!m.has(`n:${r.name.toLowerCase()}`)) m.set(`n:${r.name.toLowerCase()}`, r);
      }
      return (v: string) => m.get(`c:${v.trim().toUpperCase()}`) ?? m.get(`n:${v.trim().toLowerCase()}`);
    };
    const findCentre = byKey(centres);
    const deptsByCentre = new Map<string, ReturnType<typeof byKey<(typeof departments)[number]>>>();
    for (const c of centres) deptsByCentre.set(c.id, byKey(departments.filter((d) => d.centreId === c.id)));
    const postsByDept = new Map<string, ReturnType<typeof byKey<(typeof posts)[number]>>>();
    for (const d of departments) postsByDept.set(d.id, byKey(posts.filter((p) => p.departmentId === d.id)));

    const codeToId = new Map(existing.map((e) => [e.employeeCode.toUpperCase(), e.id]));
    const seen = { code: new Set<string>(), email: new Set<string>(), pan: new Set<string>(), aadhaar: new Set<string>() };
    // Codes of earlier rows in this file that failed, so a manager reference to one is explained.
    const failedCodes = new Set<string>();

    const results: ImportRowResult[] = [];
    for (let r = 1; r < table.length; r++) {
      const cells = table[r]!;
      const get = (c: Column): string => {
        const i = header.indexOf(c);
        return i < 0 ? "" : (cells[i] ?? "").trim();
      };
      const result: ImportRowResult = { line: r + 1, employeeCode: get("employeeCode").toUpperCase() || null, name: `${get("firstName")} ${get("lastName")}`.trim(), status: "VALID", errors: [] };
      const fail = (column: string, message: string) => result.errors.push({ column, message });

      // ---- resolve the organization structure
      const centre = get("centreCode") ? findCentre(get("centreCode")) : undefined;
      if (!centre) fail("centreCode", get("centreCode") ? `No centre "${get("centreCode")}"` : "Required");
      const dept = centre && get("departmentCode") ? deptsByCentre.get(centre.id)?.(get("departmentCode")) : undefined;
      if (centre && !dept) fail("departmentCode", get("departmentCode") ? `No department "${get("departmentCode")}" in ${centre.name}` : "Required");
      const post = dept && get("postCode") ? postsByDept.get(dept.id)?.(get("postCode")) : undefined;
      if (dept && !post) fail("postCode", get("postCode") ? `No post "${get("postCode")}" in ${dept.name}` : "Required");

      // ---- manager
      let managerId: string | null = null;
      const managerCode = get("reportingManagerCode").toUpperCase();
      if (managerCode) {
        managerId = codeToId.get(managerCode) ?? null;
        if (!managerId) fail("reportingManagerCode", failedCodes.has(managerCode) ? `Manager ${managerCode} is on a row that failed` : `No employee with code ${managerCode} (it must exist already or appear earlier in the file)`);
      }

      // ---- field rules (the same schema the hiring form uses)
      const parsed = employeeCreateSchema.safeParse({
        firstName: get("firstName"),
        lastName: get("lastName"),
        gender: enumish(get("gender")).replace(/^M$/, "MALE").replace(/^F$/, "FEMALE"),
        dateOfBirth: normaliseDate(get("dateOfBirth")),
        mobile: get("mobile"),
        dateOfJoining: normaliseDate(get("dateOfJoining")),
        probationEndDate: normaliseDate(get("probationEndDate")),
        centreId: centre?.id ?? uuidv7(),
        departmentId: dept?.id ?? uuidv7(),
        designationId: post?.id ?? uuidv7(),
        employmentType: get("employmentType") ? enumish(get("employmentType")) : "FULL_TIME",
        reportingManagerId: managerId,
        workEmail: get("workEmail").toLowerCase(),
        personalEmail: get("personalEmail").toLowerCase(),
        maritalStatus: enumish(get("maritalStatus")),
        bloodGroup: get("bloodGroup").toUpperCase(),
        alternateMobile: get("alternateMobile"),
        currentAddress: get("currentAddress"),
        permanentAddress: get("permanentAddress"),
        emergencyContactName: get("emergencyContactName"),
        emergencyContactRelation: get("emergencyContactRelation"),
        emergencyContactPhone: get("emergencyContactPhone"),
        pan: get("pan"),
        aadhaar: get("aadhaar"),
        uan: get("uan"),
        esiNumber: get("esiNumber"),
        bankName: get("bankName"),
        bankAccountHolder: get("bankAccountHolder"),
        bankAccountNumber: get("bankAccountNumber"),
        bankIfsc: get("bankIfsc"),
      });
      let input: EmployeeCreateInput | null = null;
      if (parsed.success) input = parsed.data;
      else {
        for (const issue of parsed.error.issues) {
          const field = String(issue.path[0] ?? "");
          // Structure errors were already reported with a clearer message.
          if (["centreId", "departmentId", "designationId"].includes(field) && !result.errors.some((e) => e.column === FIELD_TO_COLUMN[field])) continue;
          if (field === "reportingManagerId") continue;
          fail(FIELD_TO_COLUMN[field] ?? field, issue.message);
        }
      }

      // ---- employee code and duplicates (inside the file and in the database)
      if (result.employeeCode) {
        if (!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(result.employeeCode)) fail("employeeCode", "Use 2-20 letters, numbers, hyphen or underscore");
        else if (codeToId.has(result.employeeCode) || seen.code.has(result.employeeCode)) fail("employeeCode", `Code ${result.employeeCode} is already used`);
      }
      if (input) {
        const dup = (set: Set<string>, value: string | null | undefined, column: string, label: string) => {
          if (!value) return;
          if (set.has(value)) fail(column, `${label} appears twice in this file`);
          set.add(value);
        };
        dup(seen.email, input.workEmail?.toLowerCase(), "workEmail", "Work email");
        dup(seen.pan, input.pan, "pan", "PAN");
        dup(seen.aadhaar, input.aadhaar, "aadhaar", "Aadhaar");
        if (centre) {
          if (!this.access.allowed(auth, "employee:create", { centreId: centre.id, legalEntityId: centre.legalEntityId })) fail("centreCode", `You cannot add employees to ${centre.name}`);
          else if ((input.pan || input.aadhaar || input.uan || input.esiNumber || input.bankAccountNumber) && !this.access.allowed(auth, "employee:read_sensitive", { centreId: centre.id, legalEntityId: centre.legalEntityId })) {
            fail("pan", "You cannot enter identity or bank details for this centre");
          }
        }
        if (!result.errors.length) {
          try {
            await this.employees.assertUnique(undefined, orgId, null, input);
          } catch (e) {
            if (e instanceof AppError) fail(e.code === "PAN_IN_USE" ? "pan" : e.code === "AADHAAR_IN_USE" ? "aadhaar" : "workEmail", e.message);
            else throw e;
          }
        }
      }
      if (result.employeeCode) seen.code.add(result.employeeCode);

      // ---- commit
      if (result.errors.length || !input) {
        result.status = "ERROR";
        if (result.employeeCode) failedCodes.add(result.employeeCode);
      } else if (!dryRun) {
        try {
          const created = await this.employees.create(auth, input, meta, { employeeCode: result.employeeCode });
          result.status = "IMPORTED";
          result.employeeId = created.id;
          result.employeeCode = created.employeeCode;
          codeToId.set(created.employeeCode.toUpperCase(), created.id);
        } catch (e) {
          result.status = "ERROR";
          fail("", e instanceof AppError ? e.message : "Could not be saved");
          if (result.employeeCode) failedCodes.add(result.employeeCode);
        }
      } else if (result.employeeCode) {
        // Preview only: later rows may refer to this row as their manager.
        codeToId.set(result.employeeCode, uuidv7());
      }
      results.push(result);
    }

    const summary: ImportResult = {
      dryRun,
      total: results.length,
      valid: results.filter((x) => x.status !== "ERROR").length,
      imported: results.filter((x) => x.status === "IMPORTED").length,
      failed: results.filter((x) => x.status === "ERROR").length,
      unknownColumns,
      rows: results,
    };
    if (!dryRun) {
      await this.audit.record({ action: "employee.bulk_import", entityType: "Employee", actor: auth, changes: { total: summary.total, imported: summary.imported, failed: summary.failed }, meta });
    }
    return summary;
  }
}
