import type { DocumentTypeRow } from "@peopleos/database";
import type { Db } from "../infra/infra.module";

/**
 * Starting document types for a hospital HR file. A baseline to edit under Document types, not a
 * statement of what the law requires: HR decides which ones are mandatory.
 */
export const DEFAULT_DOCUMENT_TYPES: Pick<DocumentTypeRow, "code" | "name" | "required" | "hasExpiry">[] = [
  { code: "PHOTO", name: "Passport-size photo", required: true, hasExpiry: false },
  { code: "AADHAAR_CARD", name: "Aadhaar card", required: true, hasExpiry: false },
  { code: "PAN_CARD", name: "PAN card", required: true, hasExpiry: false },
  { code: "BANK_PROOF", name: "Bank passbook or cancelled cheque", required: true, hasExpiry: false },
  { code: "RESUME", name: "Resume", required: false, hasExpiry: false },
  { code: "EDUCATION_CERTIFICATE", name: "Education certificate", required: false, hasExpiry: false },
  { code: "EXPERIENCE_LETTER", name: "Experience or relieving letter", required: false, hasExpiry: false },
  { code: "OFFER_LETTER", name: "Offer letter", required: false, hasExpiry: false },
  { code: "APPOINTMENT_LETTER", name: "Appointment letter", required: false, hasExpiry: false },
  { code: "COUNCIL_REGISTRATION", name: "Medical or nursing council registration", required: false, hasExpiry: true },
  { code: "MEDICAL_FITNESS", name: "Medical fitness certificate", required: false, hasExpiry: true },
  { code: "POLICE_VERIFICATION", name: "Police verification", required: false, hasExpiry: false },
  { code: "OTHER", name: "Other", required: false, hasExpiry: false },
];

/** Creates the starting document types that are missing (matched by code). Safe to run again. */
export async function ensureDefaultDocumentTypes(db: Db, organizationId: string): Promise<number> {
  let created = 0;
  for (const t of DEFAULT_DOCUMENT_TYPES) {
    if (await db.documentType.findFirst({ where: { organizationId, code: t.code } })) continue;
    await db.documentType.create({ data: { ...t, organizationId, isActive: true } });
    created++;
  }
  return created;
}
