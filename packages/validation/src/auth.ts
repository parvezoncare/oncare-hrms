import { z } from "zod";
import { CLIENT_TYPES } from "@peopleos/shared-types";

/**
 * Password policy (documented in docs/SECURITY.md). Length is the primary control, in line
 * with NIST SP 800-63B; we additionally require mixed character classes because HR staff
 * tend to reuse simple phrases. Breached-password screening is a planned addition.
 */
export const passwordSchema = z
  .string()
  .min(8, "At least 8 characters")
  .max(128, "At most 128 characters")
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/[0-9]/, "Include a number")
  .regex(/[^A-Za-z0-9]/, "Include a symbol");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email("Enter a valid email address"));

export const loginSchema = z.object({
  email: emailSchema,
  // Do not apply the password policy here: legacy or reset passwords must still be accepted.
  password: z.string().min(1, "Required").max(128),
  clientType: z.enum(CLIENT_TYPES).default("WEB"),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const totpCodeSchema = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code");

export const mfaLoginSchema = z.object({
  mfaToken: z.string().min(10),
  code: totpCodeSchema,
});
export type MfaLoginInput = z.infer<typeof mfaLoginSchema>;

export const mfaConfirmSchema = z.object({ code: totpCodeSchema });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Required").max(128),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ["newPassword"],
    message: "New password must differ from the current password",
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  newPassword: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(10).optional() });
