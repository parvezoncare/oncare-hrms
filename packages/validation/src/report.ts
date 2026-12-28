import { z } from "zod";
import { idSchema } from "./common";
import { isoDateSchema } from "./employee";

export const reportQuerySchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    centreId: idSchema.optional(),
    format: z.enum(["json", "csv"]).default("json"),
  })
  .refine((v) => !v.from || !v.to || v.to >= v.from, { message: "The end date cannot be before the start date", path: ["to"] });
export type ReportQuery = z.infer<typeof reportQuerySchema>;