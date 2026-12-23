import { createHash, randomBytes } from "node:crypto";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** 256-bit random secret, URL-safe. */
export function randomSecret(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/**
 * Generates a one-time temporary password that always satisfies the password policy.
 * Shown once to the administrator who created the account; the user must change it at first login.
 */
export function generateTemporaryPassword(): string {
  const body = randomBytes(12).toString("base64url");
  return `${body}aZ9!`;
}
