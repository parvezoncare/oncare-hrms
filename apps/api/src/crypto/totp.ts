import { createHmac, randomBytes } from "node:crypto";

/** RFC 6238 TOTP (HMAC-SHA1, 6 digits, 30 s step) with RFC 4648 base32 secrets. */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/, "").replace(/\s+/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error("Invalid base32 character");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateSecret(): string {
  return base32Encode(randomBytes(20)); // 160 bits, the RFC 4226 recommended length
}

export function timeStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / STEP_SECONDS);
}

export function hotp(secret: Buffer, counter: number, digits = DIGITS): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", secret).update(msg).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const bin =
    ((hmac[offset]! & 0x7f) << 24) |
    (hmac[offset + 1]! << 16) |
    (hmac[offset + 2]! << 8) |
    hmac[offset + 3]!;
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export function totp(base32Secret: string, nowMs: number, digits = DIGITS): string {
  return hotp(base32Decode(base32Secret), timeStep(nowMs), digits);
}

export interface TotpCheck {
  valid: boolean;
  /** Time step that matched; persist it and reject any step <= the stored one (replay defence). */
  step?: number;
}

/**
 * Accepts the current step and one step either side (clock drift). A code is rejected if its
 * step is not strictly greater than `lastUsedStep`, so a captured code cannot be replayed.
 */
export function verifyTotp(base32Secret: string, code: string, nowMs: number, lastUsedStep?: number | null): TotpCheck {
  if (!/^\d{6}$/.test(code)) return { valid: false };
  const secret = base32Decode(base32Secret);
  const current = timeStep(nowMs);
  for (const delta of [0, -1, 1]) {
    const step = current + delta;
    if (lastUsedStep != null && step <= lastUsedStep) continue;
    const expected = hotp(secret, step);
    // constant-time comparison of equal-length digit strings
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ code.charCodeAt(i);
    if (diff === 0) return { valid: true, step };
  }
  return { valid: false };
}

export function otpauthUrl(params: { secret: string; account: string; issuer: string }): string {
  const label = encodeURIComponent(`${params.issuer}:${params.account}`);
  const q = new URLSearchParams({ secret: params.secret, issuer: params.issuer, algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${label}?${q.toString()}`;
}
