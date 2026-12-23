import { Inject, Injectable } from "@nestjs/common";
import { uuidv7 } from "@peopleos/database";
import { employeeImportRowSchema, type EmployeeImportRowInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { parseCsv, toCsv } from "./csv";
import { EmployeesService } from "./employees.service";
import {
  EMPLOYMENT_TYPE_ALIASES,
  FRAPPE_BRANCH_TO_CENTRE,
  FRAPPE_DESIGNATION_ALIASES,
  FRAPPE_HO_DEPARTMENTS,
  FRAPPE_SKIPPED_DEPARTMENTS,
  GENDER_ALIASES,
  centrePostFor,
  norm,
  stripCompanySuffix,
} from "./frappe-mapping";

export const MAX_IMPORT_ROWS = 2000;

/** Column order of the template. */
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
/** Columns that exist only to read the old system's export; they are not in the template. */
const EXTRA_COLUMNS = ["fullName", "middleName", "employeeStatus"] as const;
type Column = (typeof IMPORT_COLUMNS)[number] | (typeof EXTRA_COLUMNS)[number];

/** Which file column an input field's error belongs to. */
const FIELD_TO_COLUMN: Record<string, Column> = {
  centreId: "centreCode",
  departmentId: "departmentCode",
  designationId: "postCode",
  reportingManagerId: "reportingManagerCode",
};

/** Columns whose cell, when not blank, is written to an existing employee. */
const PROFILE_FIELDS = ["firstName", "lastName", "gender", "dateOfBirth", "mobile", "dateOfJoining", "workEmail", "personalEmail", "maritalStatus", "bloodGroup", "alternateMobile", "currentAddress", "permanentAddress", "emergencyContactName", "emergencyContactRelation", "emergencyContactPhone", "probationEndDate", "pan", "aadhaar", "uan", "esiNumber", "bankName", "bankAccountHolder", "bankAccountNumber", "bankIfsc"] as const;

export interface ImportRowResult {
  /** 1-based line number in the file, counting the header as line 1. */
  line: number;
  employeeCode: string | null;
  name: string;
  /** What the row does: add a new person, complete an existing one (same employee code), or nothing. */
  action: "CREATE" | "UPDATE" | "SKIP";
  status: "VALID" | "ERROR" | "IMPORTED" | "UPDATED" | "UNCHANGED" | "SKIPPED";
  errors: { column: string; message: string }[];
  /** Things ignored or changed on the way in (a skipped manager, for example). The row still saved. */
  warnings: string[];
  employeeId?: string;
}

export interface ImportResult {
  dryRun: boolean;
  total: number;
  valid: number;
  imported: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  unknownColumns: string[];
  rows: ImportRowResult[];
}

const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
const HEADER_LOOKUP = new Map<string, Column>([...IMPORT_COLUMNS, ...EXTRA_COLUMNS].map((c) => [normaliseHeader(c), c]));
// Names people type in spreadsheets, and the labels Frappe HR uses in its export.
for (const [alias, col] of [
  ["dob", "dateOfBirth"],
  ["birthdate", "dateOfBirth"],
  ["doj", "dateOfJoining"],
  ["joiningdate", "dateOfJoining"],
  ["mobilenumber", "mobile"],
  ["phone", "mobile"],
  ["cellnumber", "mobile"],
  ["email", "workEmail"],
  ["companyemail", "workEmail"],
  ["designation", "postCode"],
  ["post", "postCode"],
  ["centre", "centreCode"],
  ["branch", "centreCode"],
  ["department", "departmentCode"],
  ["manager", "reportingManagerCode"],
  ["reportsto", "reportingManagerCode"],
  ["empcode", "employeeCode"],
  ["employeeid", "employeeCode"],
  ["id", "employeeCode"],
  ["employeenumber", "employeeCode"],
  ["employeename", "fullName"],
  ["status", "employeeStatus"],
  ["emergencyphone", "emergencyContactPhone"],
  ["emergencyphonenumber", "emergencyContactPhone"],
  ["persontobecontacted", "emergencyContactName"],
  ["relation", "emergencyContactRelation"],
  ["bankacno", "bankAccountNumber"],
  ["bankaccountno", "bankAccountNumber"],
  ["ifsccode", "bankIfsc"],
  ["pannumber", "pan"],
  ["aadhaarnumber", "aadhaar"],
  ["aadharnumber", "aadhaar"],
  ["uannumber", "uan"],
  ["esiccardno", "esiNumber"],
  ["esicnumber", "esiNumber"],
  ["probationenddate", "probationEndDate"],
] as const) {
  HEADER_LOOKUP.set(alias, col);
}

/** Accepts YYYY-MM-DD (with or without a time), DD/MM/YYYY and DD-MM-YYYY (the Indian order); returns YYYY-MM-DD or the input unchanged. */
function normaliseDate(v: string): string {
  const s = v.trim();
  const iso = /^(\d{4}-\d{2}-\d{2})[ T]/.exec(s);
  if (iso) return iso[1]!;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : s;
}

const enumish = (v: string) => v.trim().toUpperCase().replace(/[\s-]+/g, "_");

/** Splits "Rohit Kumar Sharma" into first and last name; a single word becomes the first name. */
function splitName(full: string, middle: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0]!, last: "-" };
  const last = parts.pop()!;
  return { first: [...parts, middle].filter(Boolean).join(" ").trim(), last };
}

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
      "To add people you need: firstName and lastName (or a Full Name column), centreCode, departmentCode and postCode. Gender, dateOfBirth, mobile and dateOfJoining may be left blank for now; those people show as 'Profile incomplete' until you import them again.",
      "To complete or correct people already in the system, import a file with the same employeeCode. Only the cells that are filled in are changed; blank cells never erase anything.",
      "Dates: YYYY-MM-DD or DD/MM/YYYY. centreCode, departmentCode and postCode accept the code or the exact name shown in Organization.",
      "A file exported from Frappe HR (as CSV) can be imported as it is: ID, First Name, Last Name, Gender, Date of Birth, Date of Joining, Cell Number, Company Email, Branch, Department, Designation, Reports To and the rest are recognised. Branches and departments are mapped to Oncare's centres and departments; Insurance, Medical Directorate and employees with status Left are skipped.",
      "employeeCode is optional for new people: leave it blank to get the next number (ONC176, ONC177...), or fill it to keep an existing code from the old system.",
      "reportingManagerCode is the employeeCode of the manager. Managers may appear anywhere in the file.",
      "employmentType: FULL_TIME, PART_TIME, CONTRACT, INTERN or CONSULTANT (blank means FULL_TIME for new people and no change for existing ones).",
    ];
    return { filename: "oncare-employee-import-template.csv", csv, notes };
  }

  /**
   * Validates a CSV file and, unless `dryRun`, saves every valid row. A row whose employee code
   * already exists completes that employee (only filled-in cells are written); any other row adds
   * a new person. Rows are independent: a bad row is reported with the reason and does not stop
   * the rest. Every change goes through the same checks, scope rules and audit entry as the UI.
   */
  async run(auth: AuthContext, csv: string, dryRun: boolean, meta: RequestMeta): Promise<ImportResult> {
    const table = parseCsv(csv);
    if (table.length < 2) throw AppError.badRequest("EMPTY_FILE", "The file has no employee rows. Download the template and fill it in.");
    if (table.length - 1 > MAX_IMPORT_ROWS) throw AppError.badRequest("TOO_MANY_ROWS", `A file can hold at most ${MAX_IMPORT_ROWS} employees. Split it into smaller files.`);

    const header = table[0]!.map((h) => HEADER_LOOKUP.get(normaliseHeader(h)));
    const unknownColumns = table[0]!.filter((_, i) => !header[i] && table[0]![i]!.trim() !== "");
    const present = new Set(header.filter((h): h is Column => !!h));
    if (!present.has("employeeCode")) {
      const missing = [
        !(present.has("fullName") || (present.has("firstName") && present.has("lastName"))) && "firstName, lastName",
        !present.has("centreCode") && "centreCode",
        !present.has("departmentCode") && "departmentCode",
        !present.has("postCode") && "postCode",
      ].filter(Boolean) as string[];
      if (missing.length) throw AppError.badRequest("MISSING_COLUMNS", `The file is missing these columns: ${missing.join(", ")}`, { missing });
    }

    const orgId = auth.organizationId;
    const [centres, departments, posts, existing, currentTerms] = await Promise.all([
      this.db.centre.findMany({ where: { organizationId: orgId, deletedAt: null } }),
      this.db.department.findMany({ where: { organizationId: orgId, deletedAt: null } }),
      this.db.designation.findMany({ where: { organizationId: orgId, deletedAt: null } }),
      this.db.employee.findMany({ where: { organizationId: orgId, deletedAt: null } }),
      this.db.employment.findMany({ where: { effectiveTo: null } }),
    ]);
    const byKey = <T extends { code: string; name: string; id: string }>(rows: T[]) => {
      const m = new Map<string, T>();
      for (const r of rows) {
        m.set(`c:${r.code.toUpperCase()}`, r);
        if (!m.has(`n:${norm(r.name)}`)) m.set(`n:${norm(r.name)}`, r);
      }
      return (v: string) => m.get(`c:${v.trim().toUpperCase()}`) ?? m.get(`n:${norm(v)}`);
    };
    const findCentre = byKey(centres);
    const centreByCode = new Map(centres.map((c) => [c.code, c]));
    const deptsByCentre = new Map<string, ReturnType<typeof byKey<(typeof departments)[number]>>>();
    for (const c of centres) deptsByCentre.set(c.id, byKey(departments.filter((d) => d.centreId === c.id)));
    const postsByDept = new Map<string, ReturnType<typeof byKey<(typeof posts)[number]>>>();
    for (const d of departments) postsByDept.set(d.id, byKey(posts.filter((p) => p.departmentId === d.id)));
    const employeeById = new Map(existing.map((e) => [e.id, e]));
    const termsByEmployee = new Map(currentTerms.map((t) => [t.employeeId, t]));

    /** Existing employees by code; rows with one of these codes update that person. */
    const dbCodes = new Map(existing.map((e) => [e.employeeCode.toUpperCase(), e.id]));
    /** Every code a manager reference can resolve to: the database plus rows created earlier in this run. */
    const codeToId = new Map(dbCodes);
    const seen = { code: new Set<string>(), email: new Set<string>(), pan: new Set<string>(), aadhaar: new Set<string>() };
    const failedCodes = new Set<string>();
    const skippedCodes = new Set<string>();

    const cellOf = (cells: string[], c: Column): string => {
      const i = header.indexOf(c);
      return i < 0 ? "" : (cells[i] ?? "").trim();
    };

    // Managers are processed before the people who report to them, wherever they sit in the file.
    const dataRows = table.slice(1);
    const rowOfCode = new Map<string, number>();
    dataRows.forEach((cells, i) => {
      const code = cellOf(cells, "employeeCode").toUpperCase();
      if (code && !rowOfCode.has(code)) rowOfCode.set(code, i);
    });
    const order: number[] = [];
    const state = new Map<number, 1 | 2>();
    const visit = (i: number) => {
      if (state.has(i)) return;
      state.set(i, 1);
      const mgr = cellOf(dataRows[i]!, "reportingManagerCode").toUpperCase();
      const j = mgr ? rowOfCode.get(mgr) : undefined;
      if (j !== undefined && j !== i) visit(j);
      state.set(i, 2);
      order.push(i);
    };
    dataRows.forEach((_, i) => visit(i));

    const results: ImportRowResult[] = [];
    for (const idx of order) {
      const cells = dataRows[idx]!;
      const get = (c: Column) => cellOf(cells, c);
      const employeeCode = get("employeeCode").toUpperCase() || null;
      const existingId = employeeCode ? dbCodes.get(employeeCode) : undefined;
      const before = existingId ? employeeById.get(existingId)! : null;
      const named = get("firstName") || get("lastName") ? { first: [get("firstName"), get("middleName")].filter(Boolean).join(" "), last: get("lastName") } : splitName(get("fullName"), get("middleName"));
      const result: ImportRowResult = {
        line: idx + 2,
        employeeCode,
        name: `${named.first} ${named.last}`.trim() || (before ? `${before.firstName} ${before.lastName}` : ""),
        action: before ? "UPDATE" : "CREATE",
        status: "VALID",
        errors: [],
        warnings: [],
      };
      const fail = (column: string, message: string) => result.errors.push({ column, message });

      // ---- people and departments this organization chose not to bring over
      const frappeDept = norm(stripCompanySuffix(get("departmentCode")));
      const leftStatus = /^(left|inactive|suspended|exited|relieved)$/i.test(get("employeeStatus"));
      if (leftStatus || FRAPPE_SKIPPED_DEPARTMENTS.includes(frappeDept)) {
        result.action = "SKIP";
        result.status = "SKIPPED";
        result.warnings.push(leftStatus ? `Status is ${get("employeeStatus")}` : `${stripCompanySuffix(get("departmentCode"))} is not imported yet`);
        if (employeeCode) skippedCodes.add(employeeCode);
        results.push(result);
        continue;
      }

      // ---- resolve the organization structure (blank cells keep an existing employee's current terms)
      const current = existingId ? termsByEmployee.get(existingId) : undefined;
      const structureGiven = !!(get("centreCode") || get("departmentCode") || get("postCode"));
      let centre: (typeof centres)[number] | undefined;
      if (get("centreCode")) {
        const mappedCode = FRAPPE_BRANCH_TO_CENTRE[norm(get("centreCode"))];
        centre = findCentre(get("centreCode")) ?? (mappedCode ? centreByCode.get(mappedCode) : undefined);
        if (!centre) fail("centreCode", `No centre "${get("centreCode")}"`);
      } else if (current) centre = centres.find((c) => c.id === current.centreId);
      else fail("centreCode", "Required");

      const designationCell = FRAPPE_DESIGNATION_ALIASES[norm(get("postCode"))] ?? get("postCode");
      let dept: (typeof departments)[number] | undefined;
      if (centre) {
        if (get("departmentCode")) {
          const stripped = stripCompanySuffix(get("departmentCode"));
          dept = deptsByCentre.get(centre.id)?.(stripped);
          if (!dept && centre.type === "HEAD_OFFICE" && FRAPPE_HO_DEPARTMENTS[norm(stripped)]) dept = deptsByCentre.get(centre.id)?.(FRAPPE_HO_DEPARTMENTS[norm(stripped)]!);
          if (!dept && centre.type !== "HEAD_OFFICE") {
            const mapped = centrePostFor(designationCell);
            if (mapped) dept = deptsByCentre.get(centre.id)?.(mapped.department);
          }
          if (!dept) fail("departmentCode", `No department "${get("departmentCode")}" in ${centre.name}`);
        } else if (current && centre.id === current.centreId) dept = departments.find((d) => d.id === current.departmentId);
        else fail("departmentCode", "Required");
      }

      let post: (typeof posts)[number] | undefined;
      if (dept) {
        if (designationCell) {
          post = postsByDept.get(dept.id)?.(designationCell);
          if (!post && centre && centre.type !== "HEAD_OFFICE") {
            const mapped = centrePostFor(designationCell);
            if (mapped && mapped.department === dept.code) post = postsByDept.get(dept.id)?.(mapped.post);
          }
          if (!post) fail("postCode", `No post "${get("postCode")}" in ${dept.name}`);
        } else if (current && dept.id === current.departmentId) post = posts.find((p) => p.id === current.designationId);
        else fail("postCode", "Required");
      }
      // ---- manager
      let managerId: string | null = current?.reportingManagerId ?? null;
      let managerGiven = false;
      const managerCode = get("reportingManagerCode").toUpperCase();
      if (managerCode) {
        if (skippedCodes.has(managerCode)) result.warnings.push(`Manager ${managerCode} is not imported, so the reporting manager was left empty`);
        else {
          const found = codeToId.get(managerCode);
          if (!found) fail("reportingManagerCode", failedCodes.has(managerCode) ? `Manager ${managerCode} is on a row that failed` : `No employee with code ${managerCode}`);
          else {
            managerId = found;
            managerGiven = true;
          }
        }
      }

      // ---- field rules (the same checks the hiring form applies, minus the details HR completes later)
      const typeCell = get("employmentType") ? enumish(get("employmentType")) : "";
      const parsed = employeeImportRowSchema.safeParse({
        firstName: named.first || before?.firstName || "",
        lastName: named.last || before?.lastName || "",
        gender: GENDER_ALIASES[enumish(get("gender"))] ?? enumish(get("gender")),
        dateOfBirth: normaliseDate(get("dateOfBirth")),
        mobile: get("mobile"),
        dateOfJoining: normaliseDate(get("dateOfJoining")),
        probationEndDate: normaliseDate(get("probationEndDate")),
        centreId: centre?.id ?? uuidv7(),
        departmentId: dept?.id ?? uuidv7(),
        designationId: post?.id ?? uuidv7(),
        employmentType: EMPLOYMENT_TYPE_ALIASES[typeCell] ?? (typeCell || current?.employmentType || "FULL_TIME"),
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
      let input: EmployeeImportRowInput | null = null;
      if (parsed.success) input = parsed.data;
      else {
        for (const issue of parsed.error.issues) {
          const field = String(issue.path[0] ?? "");
          // Structure errors were already reported with a clearer message.
          if (["centreId", "departmentId", "designationId"].includes(field) && !result.errors.some((e) => e.column === FIELD_TO_COLUMN[field])) continue;
          if (field === "reportingManagerId") continue;
          if ((field === "firstName" || field === "lastName") && before) continue;
          fail(FIELD_TO_COLUMN[field] ?? field, issue.message);
        }
      }

      // ---- employee code and duplicates (inside the file and in the database)
      if (employeeCode) {
        if (!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(employeeCode)) fail("employeeCode", "Use 2-20 letters, numbers, hyphen or underscore");
        else if (seen.code.has(employeeCode)) fail("employeeCode", `Code ${employeeCode} appears twice in this file`);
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
        if (centre && !before) {
          if (!this.access.allowed(auth, "employee:create", { centreId: centre.id, legalEntityId: centre.legalEntityId })) fail("centreCode", `You cannot add employees to ${centre.name}`);
          else if ((input.pan || input.aadhaar || input.uan || input.esiNumber || input.bankAccountNumber) && !this.access.allowed(auth, "employee:read_sensitive", { centreId: centre.id, legalEntityId: centre.legalEntityId })) {
            fail("pan", "You cannot enter identity or bank details for this centre");
          }
        }
        if (!result.errors.length && !before) {
          try {
            await this.employees.assertUnique(undefined, orgId, null, input);
          } catch (e) {
            if (e instanceof AppError) fail(e.code === "PAN_IN_USE" ? "pan" : e.code === "AADHAAR_IN_USE" ? "aadhaar" : "workEmail", e.message);
            else throw e;
          }
        }
      }
      if (employeeCode) seen.code.add(employeeCode);

      // ---- commit
      if (result.errors.length || !input) {
        result.status = "ERROR";
        if (employeeCode) failedCodes.add(employeeCode);
      } else if (before) {
        // Complete or correct an existing person: only the filled-in cells are written.
        const fields = new Set<string>(PROFILE_FIELDS.filter((f) => (f === "firstName" || f === "lastName" ? !!named.first || !!named.last : !!get(f as Column))));
        const terms = structureGiven || managerGiven || typeCell ? { centreId: centre!.id, departmentId: dept!.id, designationId: post!.id, reportingManagerId: managerId, employmentType: typeCell ? input.employmentType : null } : null;
        result.employeeId = before.id;
        if (!dryRun) {
          try {
            const changed = await this.employees.importUpdate(auth, before.id, input, fields, terms, meta);
            result.status = changed.length ? "UPDATED" : "UNCHANGED";
          } catch (e) {
            result.status = "ERROR";
            fail("", e instanceof AppError ? e.message : "Could not be saved");
          }
        }
      } else if (!dryRun) {
        try {
          const created = await this.employees.create(auth, input, meta, { employeeCode });
          result.status = "IMPORTED";
          result.employeeId = created.id;
          result.employeeCode = created.employeeCode;
          codeToId.set(created.employeeCode.toUpperCase(), created.id);
        } catch (e) {
          result.status = "ERROR";
          fail("", e instanceof AppError ? e.message : "Could not be saved");
        }
      } else if (employeeCode) {
        // Preview only: later rows may refer to this row as their manager.
        codeToId.set(employeeCode, uuidv7());
      }
      if (result.status === "ERROR" && employeeCode) failedCodes.add(employeeCode);
      results.push(result);
    }
    results.sort((a, b) => a.line - b.line);

    const count = (s: ImportRowResult["status"]) => results.filter((x) => x.status === s).length;
    const summary: ImportResult = {
      dryRun,
      total: results.length,
      valid: results.filter((x) => x.status !== "ERROR" && x.status !== "SKIPPED").length,
      imported: count("IMPORTED"),
      updated: count("UPDATED"),
      unchanged: count("UNCHANGED"),
      skipped: count("SKIPPED"),
      failed: count("ERROR"),
      unknownColumns,
      rows: results,
    };
    if (!dryRun) {
      await this.audit.record({ action: "employee.bulk_import", entityType: "Employee", actor: auth, changes: { total: summary.total, imported: summary.imported, updated: summary.updated, skipped: summary.skipped, failed: summary.failed }, meta });
    }
    return summary;
  }
}
