export interface CompanyPolicyDto {
  id: string;
  title: string;
  category: string | null;
  version: string | null;
  effectiveDate: string | null;
  mandatory: boolean;
  published: boolean;
  summary: string | null;
  content: string;
  createdAt: string;
  updatedAt: string;
}

/** A policy as the caller sees it, with their own acceptance for it. */
export interface MyPolicyDto extends CompanyPolicyDto {
  accepted: boolean;
  acceptedOn: string | null;
}

export interface PolicyAcceptanceStatusDto {
  policy: { id: string; title: string; version: string | null };
  accepted: number;
  total: number;
  /** Active people who have not accepted this version yet. */
  pending: { id: string; employeeCode: string; name: string }[];
}
