/**
 * Idempotent import of Oncare's structure: the Head Office and the nine hospitals from HIMS
 * (Operations > Centre), the Head Office departments and posts, the hospital departments and
 * posts that mirror the HIMS roles, and one login role per HIMS role.
 *
 * Safe to re-run: anything that already exists (matched by code) is left as it is.
 * Usage: pnpm --filter @peopleos/api import:structure   (run `pnpm db:seed` first)
 */
import { Database } from "@peopleos/database";
import { loadEnv } from "../src/config/env";
import { ensureDefaultDocumentTypes } from "../src/documents/default-document-types";
import { ensureDefaultLeaveTypes } from "../src/leave/default-leave-types";
import { ensureCompanyEntity } from "../src/org/company";
import { CENTRE_POSTS, EXTRA_HO_DEPARTMENTS, HO_POSTS, postCodeFor } from "../src/employees/frappe-mapping";

interface CentreSeed {
  code: string;
  name: string;
  type: "HEAD_OFFICE" | "HOSPITAL";
  city: string;
  state: string;
  postalCode?: string;
  addressLine1?: string;
}

const CENTRES: CentreSeed[] = [
  { code: "HO", name: "Head Office", type: "HEAD_OFFICE", city: "New Delhi", state: "Delhi" },
  { code: "BLR-VTH", name: "Varthur", type: "HOSPITAL", city: "Bengaluru", state: "Karnataka", addressLine1: "3rd Floor, Abhayahasta Multispeciality Hospital, Balagere Main Road, Varthur" },
  { code: "BLR-KLN", name: "Kalyan Nagar", type: "HOSPITAL", city: "Bengaluru", state: "Karnataka", addressLine1: "3rd Floor, Akshaya Neuro & Multi specialty hospital, 09, Kammanahalli Main Rd, opposite St Pius church, Ramaiah Layout, Kammanahalli" },
  { code: "BLR-RJN", name: "Rajajinagar", type: "HOSPITAL", city: "Bengaluru", state: "Karnataka", postalCode: "560079", addressLine1: "425, 6th Main Rd, 3rd Block, 3rd Stage 4th Block, 3rd Stage, Kamala Nagar" },
  { code: "BLR-JPN", name: "JP Nagar", type: "HOSPITAL", city: "Bengaluru", state: "Karnataka", postalCode: "560004", addressLine1: "3rd Floor, Teachers College Circle, Trinity Hospital & Heart Foundation, near Rashtriya Vidyalaya Road, Basavanagudi" },
  { code: "NOI", name: "Noida", type: "HOSPITAL", city: "Noida", state: "Uttar Pradesh", postalCode: "201316", addressLine1: "Opp OIDB Building, SRS Multispeciality Hospital, 3rd floor, Desai Village, Sector 70" },
  { code: "GGN", name: "Gurgaon", type: "HOSPITAL", city: "Gurugram", state: "Haryana", postalCode: "122003", addressLine1: "D-Block, 19, Mayom Hospital, 2nd Floor, 1, S City Rd, Block G, South City I, Sector 41" },
  { code: "GZB", name: "Ghaziabad", type: "HOSPITAL", city: "Ghaziabad", state: "Uttar Pradesh", postalCode: "201020", addressLine1: "Oncare Cancer Center, NH 4, Street Number 4, opp. St Thomas School Gate, Gyan Khand 1, Indirapuram" },
  { code: "DEL-W", name: "West Delhi", type: "HOSPITAL", city: "New Delhi", state: "Delhi", postalCode: "110015", addressLine1: "2nd Floor, Metro Station Ramesh Nagar, F-95, Najafgarh Rd, near Ramesh Nagar, Block F, Bali Nagar" },
  { code: "DEL-S", name: "South Delhi", type: "HOSPITAL", city: "New Delhi", state: "Delhi", postalCode: "110019", addressLine1: "CC - 30 & 31, Nehru Enclave, Triton Hospital, 2nd floor, Outer Ring Rd, Block C, Kalkaji" },
];

interface DepartmentSeed {
  code: string;
  name: string;
  posts: { code: string; name: string }[];
}

const HEAD_OFFICE: DepartmentSeed[] = [
  { code: "MKT", name: "Marketing", posts: [{ code: "marketing", name: "Marketing" }] },
  { code: "HR", name: "HR", posts: [] },
  { code: "FIN", name: "Finance", posts: [{ code: "finance", name: "Finance" }] },
  { code: "TECH", name: "Tech", posts: [{ code: "tech", name: "Tech" }] },
  { code: "OPS", name: "Operations", posts: [{ code: "operations", name: "Operations" }] },
  { code: "SALES", name: "Sales", posts: [{ code: "bd_executive", name: "BD Executive" }] },
];

const HOSPITAL: DepartmentSeed[] = [
  { code: "CLIN", name: "Clinical", posts: [{ code: "doctor", name: "Doctor" }] },
  { code: "NURS", name: "Nursing", posts: [{ code: "nurse", name: "Nurse" }] },
  { code: "PHAR", name: "Pharmacy", posts: [{ code: "pharmacist", name: "Pharmacist" }] },
  { code: "FRONT", name: "Front Office", posts: [{ code: "receptionist", name: "Receptionist" }] },
  { code: "BILL", name: "Billing & Insurance", posts: [{ code: "billing_clerk", name: "Billing Clerk" }, { code: "insurance", name: "Insurance" }] },
  { code: "LAB", name: "Laboratory", posts: [{ code: "lab_technician", name: "Lab Technician" }] },
  { code: "ADMIN", name: "Administration", posts: [{ code: "center_manager", name: "Center Manager" }] },
  { code: "SUPP", name: "Support", posts: [{ code: "other_staff", name: "Other Staff" }] },
];

/** The departments and posts the old HR system (Frappe) uses, added to the HIMS-based ones so an export can be imported as it is. */
const postsOf = (names: string[]) => names.map((name) => ({ code: postCodeFor(name), name }));
const HO_DEPARTMENTS: DepartmentSeed[] = [...HEAD_OFFICE, ...EXTRA_HO_DEPARTMENTS.map((d) => ({ ...d, posts: [] }))].map((d) => ({ ...d, posts: [...d.posts, ...postsOf(HO_POSTS[d.code] ?? [])] }));
const HOSPITAL_DEPARTMENTS: DepartmentSeed[] = HOSPITAL.map((d) => ({ ...d, posts: [...d.posts, ...postsOf(CENTRE_POSTS.filter((p) => p.department === d.code).map((p) => p.post))] }));
/** Login roles that mirror the HIMS roles. Center Manager and Super Administrator already exist as built-in roles. */
const LOGIN_ROLES: [string, string][] = [
  ["DOCTOR", "Doctor"],
  ["NURSE", "Nurse"],
  ["PHARMACIST", "Pharmacist"],
  ["RECEPTIONIST", "Receptionist"],
  ["BILLING_CLERK", "Billing Clerk"],
  ["LAB_TECHNICIAN", "Lab Technician"],
  ["INSURANCE", "Insurance"],
  ["OTHER_STAFF", "Other Staff"],
];

async function main() {
  const db = await new Database({ uri: loadEnv().MONGODB_URI }).connect();
  try {
    const org = await db.organization.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
    const entity = await ensureCompanyEntity(db, org.id);
    const leaveTypes = await ensureDefaultLeaveTypes(db, org.id);
    const documentTypes = await ensureDefaultDocumentTypes(db, org.id);
    // Employee codes look like ONC001. Only changed while no employee has a code yet.
    if (org.employeeCodePrefix !== "ONC" && (await db.employee.count({ where: { organizationId: org.id } })) === 0) await db.organization.update({ where: { id: org.id }, data: { employeeCodePrefix: "ONC" } });
    const created = { centres: 0, departments: 0, posts: 0, roles: 0 };

    for (const c of CENTRES) {
      let centre = await db.centre.findFirst({ where: { organizationId: org.id, code: c.code } });
      if (!centre) {
        centre = await db.centre.create({ data: { organizationId: org.id, legalEntityId: entity.id, ...c } });
        created.centres++;
      }
      for (const d of c.type === "HEAD_OFFICE" ? HO_DEPARTMENTS : HOSPITAL_DEPARTMENTS) {
        let dept = await db.department.findFirst({ where: { centreId: centre.id, code: d.code } });
        if (!dept) {
          dept = await db.department.create({ data: { organizationId: org.id, centreId: centre.id, code: d.code, name: d.name } });
          created.departments++;
        }
        for (const p of d.posts) {
          if (await db.designation.findFirst({ where: { departmentId: dept.id, code: p.code } })) continue;
          await db.designation.create({ data: { organizationId: org.id, departmentId: dept.id, centreId: centre.id, ...p } });
          created.posts++;
        }
      }
    }

    for (const [key, name] of LOGIN_ROLES) {
      if (await db.role.findFirst({ where: { organizationId: org.id, key } })) continue;
      await db.role.create({
        data: {
          organizationId: org.id,
          key,
          name,
          description: `Login access for ${name} (same as the HIMS role). Own profile and attendance punching; the Super Admin sets anything more.`,
          isSystem: false,
          permissions: ["employee:read", "attendance:punch", "document:read", "document:upload", "leave:apply", "holiday:read"],
        },
      });
      created.roles++;
    }
    // eslint-disable-next-line no-console
    console.log(`Organization "${org.name}": created ${created.centres} centres, ${created.departments} departments, ${created.posts} posts, ${created.roles} login roles, ${leaveTypes} leave types, ${documentTypes} document types.`);
  } finally {
    await db.disconnect();
  }
}
main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
