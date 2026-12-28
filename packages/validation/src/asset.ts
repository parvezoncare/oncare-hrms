import { z } from "zod";
import { idSchema, optionalText, paginationSchema, requiredText } from "./common";
import { isoDateSchema } from "./employee";

export const ASSET_CATEGORIES = ["LAPTOP", "DESKTOP", "PHONE", "SIM_CARD", "ID_CARD", "ACCESS_CARD", "UNIFORM", "EQUIPMENT", "FURNITURE", "OTHER"] as const;
export const ASSET_CONDITIONS = ["NEW", "GOOD", "FAIR", "DAMAGED"] as const;

const blank = <T extends z.ZodType>(s: T) => z.union([z.literal(""), s]).nullish().transform((v) => (v === "" || v === undefined ? null : v)) as z.ZodType<z.output<T> | null>;

export const assetInputSchema = z.object({
  /** Leave blank to have one made (AST-0001, AST-0002, and so on). */
  assetTag: z.union([z.literal(""), z.string().trim().min(2, "At least 2 characters").max(30, "At most 30 characters").regex(/^[A-Za-z0-9][A-Za-z0-9\-_/]*$/, "Use letters, numbers and - _ /")]).nullish().transform((v) => (v ? v.toUpperCase() : null)),
  name: requiredText(100),
  category: z.enum(ASSET_CATEGORIES),
  serialNumber: optionalText(60),
  purchaseDate: blank(isoDateSchema),
  purchaseCost: z.union([z.literal(""), z.null(), z.coerce.number().min(0, "Cannot be negative").max(100_000_000, "That is too large")]).optional().transform((v) => (v === "" || v === null || v === undefined ? null : v)),
  condition: z.enum(ASSET_CONDITIONS).default("NEW"),
  centreId: blank(idSchema),
  notes: optionalText(500),
});
export type AssetInput = z.infer<typeof assetInputSchema>;

export const assetAssignSchema = z.object({ employeeId: idSchema, note: optionalText(300) });
export const assetReturnSchema = z.object({ condition: z.enum(ASSET_CONDITIONS), next: z.enum(["AVAILABLE", "IN_REPAIR", "RETIRED"]).default("AVAILABLE"), note: optionalText(300) });
export const assetStatusSchema = z.object({ status: z.enum(["AVAILABLE", "IN_REPAIR", "RETIRED"]) });
export const assetListQuerySchema = paginationSchema.extend({
  status: z.enum(["AVAILABLE", "ASSIGNED", "IN_REPAIR", "RETIRED"]).optional(),
  category: z.enum(ASSET_CATEGORIES).optional(),
  search: z.string().trim().max(60).optional(),
  employeeId: idSchema.optional(),
});