/**
 * How Oncare's old HR system (Frappe HR) names things, mapped onto this system's structure.
 * The employee import uses it, so an export from Frappe can be imported as it is, and the
 * structure script uses it to create the departments and posts the export refers to.
 * Keys are lower case.
 */

/** Frappe branch to centre code. */
export const FRAPPE_BRANCH_TO_CENTRE: Record<string, string> = {
  "registered office": "HO",
  "corporate office": "HO",
  "ho-blr": "HO",
  "varthur, blr": "BLR-VTH",
  "kalyan nagar, blr": "BLR-KLN",
  "kamala nagar, blr": "BLR-RJN",
  "jp nagar, blr": "BLR-JPN",
  noida: "NOI",
  ggn: "GGN",
  gzb: "GZB",
  wdel: "DEL-W",
  sdel: "DEL-S",
};

/** Frappe departments Oncare chose not to bring over yet. Rows in them are skipped, not failed. */
export const FRAPPE_SKIPPED_DEPARTMENTS: string[] = [];

/** Frappe department to Head Office department code. */
export const FRAPPE_HO_DEPARTMENTS: Record<string, string> = {
  sales: "SALES",
  "offline sales": "OFFSALES",
  insurance: "INS",
  "medical directorate": "MEDDIR",
  "clinical affairs": "CLINAFF",
  data: "DATA",
  branding: "BRAND",
  marketing: "MKT",
  finance: "FIN",
  "human resources": "HR",
  "licensing and compliances": "LICOMP",
  "licensing & compliances": "LICOMP",
  tech: "TECH",
  operations: "OPS",
  "city ops": "OPS",
  "procurement & compliances": "PROC",
  pharma: "PHARMA",
  management: "MGMT",
};

/** Head Office departments the Frappe data needs that the HIMS-based structure does not have. */
export const EXTRA_HO_DEPARTMENTS = [
  { code: "PROC", name: "Procurement & Compliances" },
  { code: "PHARMA", name: "Pharmacy" },
  { code: "MGMT", name: "Management" },
  { code: "OFFSALES", name: "Offline Sales" },
  { code: "INS", name: "Insurance" },
  { code: "BRAND", name: "Branding" },
  { code: "MEDDIR", name: "Medical Directorate" },
  { code: "CLINAFF", name: "Clinical Affairs" },
  { code: "LICOMP", name: "Licensing and Compliances" },
  { code: "DATA", name: "Data" },
];

/** Spellings that mean the same post. */
export const FRAPPE_DESIGNATION_ALIASES: Record<string, string> = { bdm: "Business Development Manager" };

/** Posts Frappe has at Head Office, by Head Office department code. Created by the structure script. */
export const HO_POSTS: Record<string, string[]> = {
  SALES: ["General Manager", "Senior Manager", "Team Lead", "Business Development Manager", "Business Development Associate", "Business Development Executive", "Head - Business Development & Partnership"],
  MKT: ["Manager - Brand & Growth", "Manager", "Seo Specialist", "Graphics Designer", "Video Producer", "Business Development Executive", "Intern"],
  FIN: ["Senior Manager", "Manager", "Data Analytics"],
  HR: ["Executive", "Licensing Specialist"],
  TECH: ["Full Stack Developer", "Intern"],
  OPS: ["AGM - Operations", "Senior Manager", "Deputy-City Head", "Executive", "Operations Executive", "Customer Support Executive"],
  PROC: ["Senior Manager", "Executive"],
  PHARMA: ["Sr. Pharmacy Executive"],
  MGMT: ["Director"],
};

/**
 * Clinical and centre staff are all "Clinic Affairs" in Frappe. Here the post decides the
 * department they belong to at a hospital centre.
 */
export const CENTRE_POSTS: { designation: string; department: string; post: string }[] = [
  { designation: "Centre Manager", department: "ADMIN", post: "Center Manager" },
  { designation: "Center Manager", department: "ADMIN", post: "Center Manager" },
  { designation: "Assistant Centre Manager", department: "ADMIN", post: "Assistant Centre Manager" },
  { designation: "Deputy-City Head", department: "ADMIN", post: "Deputy-City Head" },
  { designation: "Supervisor Clinic Affairs", department: "ADMIN", post: "Supervisor Clinic Affairs" },
  { designation: "Center Receptionist", department: "FRONT", post: "Receptionist" },
  { designation: "Front Office Executive", department: "FRONT", post: "Front Office Executive" },
  { designation: "Nursing Executive", department: "NURS", post: "Nursing Executive" },
  { designation: "Nursing Incharge", department: "NURS", post: "Nursing Incharge" },
  { designation: "Resident Consultant Doctor", department: "CLIN", post: "Resident Consultant Doctor" },
  { designation: "Clinical Coordinator", department: "CLIN", post: "Clinical Coordinator" },
  { designation: "Patient Care Executive", department: "SUPP", post: "Patient Care Executive" },
  { designation: "Sr. TPA Executive", department: "BILL", post: "Sr. TPA Executive" },
];

export const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");

/** "Tech - AHSPL" becomes "Tech": Frappe appends the company abbreviation to department names. */
export const stripCompanySuffix = (v: string) => v.replace(/\s+-\s+[A-Za-z]{2,8}$/, "").trim();

export const centrePostFor = (designation: string) => CENTRE_POSTS.find((p) => norm(p.designation) === norm(designation)) ?? null;

/** Code for a post created from a designation name, e.g. "Head - Business Development" becomes head_business_development. */
export const postCodeFor = (name: string) =>
  name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

export const EMPLOYMENT_TYPE_ALIASES: Record<string, string> = {
  PROBATION: "FULL_TIME",
  PERMANENT: "FULL_TIME",
  APPRENTICE: "INTERN",
  TRAINEE: "INTERN",
  PIECEWORK: "CONTRACT",
  COMMISSION: "CONTRACT",
};

export const GENDER_ALIASES: Record<string, string> = { M: "MALE", F: "FEMALE", TRANSGENDER: "OTHER", PREFER_NOT_TO_SAY: "OTHER" };
