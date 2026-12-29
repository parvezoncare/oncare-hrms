import { z } from "zod";
import { idSchema, optionalText, requiredText } from "./common";
import { isoDateSchema } from "./employee";

const flag = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);

export const policyInputSchema = z.object({
  title: requiredText(150),
  category: optionalText(60),
  version: optionalText(40),
  effectiveDate: z
    .union([isoDateSchema, z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  mandatory: flag.default(true),
  published: flag.default(false),
  summary: optionalText(300),
  content: requiredText(20_000),
});
export type PolicyInput = z.infer<typeof policyInputSchema>;

export const policyIdParam = idSchema;
