import { z } from "zod";
import { SCOPE_TYPES, isPermissionCode } from "@peopleos/shared-types";
import { validateGrantShape } from "./grant";
import { emailSchema } from "./auth";
import { codeSchema, idSchema, paginationSchema, requiredText } from "./common";

export const grantInputSchema = z
  .object({
    roleId: idSchema,
    scopeType: z.enum(SCOPE_TYPES),
    legalEntityId: idSchema.nullish().transform((v) => v ?? null),
    centreId: idSchema.nullish().transform((v) => v ?? null),
  })
  .superRefine((v, ctx) => {
    const problem = validateGrantShape(v);
    if (problem) ctx.addIssue({ code: "custom", message: problem, path: ["scopeType"] });
  });
export type GrantInput = z.infer<typeof grantInputSchema>;

export const createUserSchema = z.object({
  email: emailSchema,
  displayName: requiredText(120),
  employeeId: idSchema.nullish().transform((v) => v ?? null),
  grants: z.array(grantInputSchema).max(20).default([]),
  /** Email a one-time "set your password" link (recommended). The temporary password is returned either way. */
  sendInvite: z.boolean().default(true),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const userListQuerySchema = paginationSchema.extend({
  status: z.enum(["ACTIVE", "DISABLED", "LOCKED"]).optional(),
});

export const setUserStatusSchema = z.object({ status: z.enum(["ACTIVE", "DISABLED"]) });

export const replaceGrantsSchema = z.object({ grants: z.array(grantInputSchema).max(20) });

const permissionCodeList = z
  .array(z.string().refine((c) => isPermissionCode(c), "Unknown permission code"))
  .max(200)
  .transform((codes) => [...new Set(codes)]);

export const createRoleSchema = z.object({
  key: codeSchema,
  name: requiredText(80),
  description: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => (v ? v : null)),
  permissions: permissionCodeList,
});
export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const setRolePermissionsSchema = z.object({ permissions: permissionCodeList });
