import { createHmac } from "node:crypto";
import type { Page } from "@playwright/test";

export const E2E_ADMIN = {
  email: "admin@e2e.test",
  initialPassword: "E2e-Initial-Passw0rd!",
  password: "E2e-Chosen-Passw0rd!x",
};

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  // Wait for hydration so the submit handler is attached.
  await page.getByLabel("Work email").waitFor();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL((u) => u.pathname === "/login"); // a pending request may add ?next= before the redirect settles
}

/** RFC 6238 SHA-1 TOTP, so the test can act as the authenticator app. */
export function totp(base32: string, atMs = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of base32.replace(/=+$/, "").toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(atMs / 30_000)));
  const h = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  const bin = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(bin % 1_000_000).padStart(6, "0");
}

/** Inline form error. Scoped because Next's route announcer is also role="alert". */
export const formAlert = (page: Page) => page.locator('form p[role="alert"]');
