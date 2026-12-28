import type { AssetCategory, AssetCondition, AssetStatus } from "@peopleos/shared-types";

export const CATEGORY: Record<AssetCategory, string> = { LAPTOP: "Laptop", DESKTOP: "Desktop", PHONE: "Phone", SIM_CARD: "SIM card", ID_CARD: "ID card", ACCESS_CARD: "Access card", UNIFORM: "Uniform", EQUIPMENT: "Equipment", FURNITURE: "Furniture", OTHER: "Other" };
export const CONDITION: Record<AssetCondition, string> = { NEW: "New", GOOD: "Good", FAIR: "Fair", DAMAGED: "Damaged" };
export const STATUS: Record<AssetStatus, { label: string; tone: "success" | "info" | "warning" | "neutral" }> = {
  AVAILABLE: { label: "Available", tone: "success" },
  ASSIGNED: { label: "In use", tone: "info" },
  IN_REPAIR: { label: "In repair", tone: "warning" },
  RETIRED: { label: "Retired", tone: "neutral" },
};