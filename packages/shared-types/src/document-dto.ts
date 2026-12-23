export interface DocumentTypeDto {
  id: string;
  code: string;
  name: string;
  required: boolean;
  hasExpiry: boolean;
  isActive: boolean;
}

export type DocumentStatusDto = "PENDING" | "VERIFIED" | "REJECTED";

export interface EmployeeDocumentDto {
  id: string;
  type: { id: string; code: string; name: string };
  title: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  expiryDate: string | null;
  expired: boolean;
  /** Expires within the next 30 days. */
  expiringSoon: boolean;
  status: DocumentStatusDto;
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  uploadedBy: string | null;
  createdAt: string;
  can: { verify: boolean; remove: boolean };
}

export interface EmployeeDocumentsDto {
  items: EmployeeDocumentDto[];
  /** Required document types with no usable document yet. */
  missingRequired: { id: string; name: string }[];
  can: { upload: boolean };
}

export type CustomFieldTypeDto = "TEXT" | "NUMBER" | "DATE" | "SELECT" | "CHECKBOX";

export interface CustomFieldDto {
  id: string;
  key: string;
  label: string;
  type: CustomFieldTypeDto;
  options: string[];
  required: boolean;
  sensitive: boolean;
  section: string;
  helpText: string | null;
  sortOrder: number;
  isActive: boolean;
}
