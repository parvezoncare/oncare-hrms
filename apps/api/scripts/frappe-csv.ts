/**
 * Turns the org-chart extract read from Frappe HR (data/frappe/org-nodes.psv, git-ignored because
 * it holds personal data) into a CSV laid out like a Frappe HR employee export, ready for
 * `pnpm import:employees data/frappe/employees-frappe.csv --apply`.
 *
 *   pnpm --filter @peopleos/api frappe:csv
 *
 * Gender, date of birth, mobile and joining date are not in the extract. The people are added
 * without them (shown as "Profile incomplete"); importing the full Frappe export later, with the
 * same employee codes, fills them in.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { toCsv } from "../src/employees/csv";

const dir = path.resolve(__dirname, "../data/frappe");
const lines = readFileSync(path.join(dir, "org-nodes.psv"), "utf8").split(/\r?\n/).filter(Boolean);

const rows: string[][] = [["ID", "First Name", "Last Name", "Company Email", "Branch", "Department", "Designation", "Reports To", "Status", "Employment Type"]];
for (const line of lines) {
  const [id, name, designation, department, branch, email, manager] = line.split("|") as [string, string, string, string, string, string, string];
  const parts = name.trim().split(/\s+/);
  const last = parts.length > 1 ? parts.pop()! : "-";
  const intern = !designation;
  rows.push([id, parts.join(" "), last, email, branch, `${department.replace(/ - AHSPL$/, "")} - AHSPL`, designation || "Intern", manager, "Active", intern ? "Intern" : "Full-time"]);
}
const out = path.join(dir, "employees-frappe.csv");
writeFileSync(out, toCsv(rows), "utf8");
// eslint-disable-next-line no-console
console.log(`Wrote ${rows.length - 1} people to ${out}`);