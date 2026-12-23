import { z } from "zod";

export const idSchema = z.uuid({ error: "Choose an option" });

/** Trims, collapses nothing else, and rejects empty strings. */
export const requiredText = (max = 200) => z.string().trim().min(1, "Required").max(max);

export const optionalText = (max = 200) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish()
    .transform((v) => v ?? null);

/** Short unique code such as `BLR-01` or `ENG`. Upper-cased so uniqueness is case-insensitive in practice. */
export const codeSchema = z
  .string()
  .trim()
  .min(2, "At least 2 characters")
  .max(20)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "Use letters, numbers, hyphen or underscore")
  .transform((v) => v.toUpperCase());

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(100).optional(),
});
export type PaginationQuery = z.infer<typeof paginationSchema>;

export const booleanQuery = z
  .enum(["true", "false"])
  .transform((v) => v === "true")
  .optional();

/** Values of custom fields on an employee, by key. `null` clears a value. */
export const customFieldValuesSchema = z.record(z.string().max(40), z.union([z.string().max(1000), z.number(), z.boolean(), z.null()])).default({});
export type CustomFieldValues = z.infer<typeof customFieldValuesSchema>;
