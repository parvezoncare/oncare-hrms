export type AssetCategory = "LAPTOP" | "DESKTOP" | "PHONE" | "SIM_CARD" | "ID_CARD" | "ACCESS_CARD" | "UNIFORM" | "EQUIPMENT" | "FURNITURE" | "OTHER";
export type AssetCondition = "NEW" | "GOOD" | "FAIR" | "DAMAGED";
export type AssetStatus = "AVAILABLE" | "ASSIGNED" | "IN_REPAIR" | "RETIRED";

export interface AssetHistoryDto {
  employee: { id: string; employeeCode: string; name: string };
  assignedAt: string;
  returnedAt: string | null;
  returnCondition: AssetCondition | null;
  note: string | null;
  by: string;
}

export interface AssetDto {
  id: string;
  assetTag: string;
  name: string;
  category: AssetCategory;
  serialNumber: string | null;
  purchaseDate: string | null;
  /** Rupees. */
  purchaseCost: number | null;
  condition: AssetCondition;
  status: AssetStatus;
  centre: { id: string; name: string } | null;
  holder: { id: string; employeeCode: string; name: string } | null;
  assignedAt: string | null;
  acknowledgedAt: string | null;
  notes: string | null;
  history: AssetHistoryDto[];
}

export interface AssetSummaryDto {
  total: number;
  byStatus: Record<AssetStatus, number>;
  byCategory: { category: AssetCategory; total: number; assigned: number }[];
}