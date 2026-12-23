import { randomBytes } from "node:crypto";
import { passwordSchema } from "@peopleos/validation";
import { FieldEncryption } from "./field-encryption";
import { burnPasswordCheck, hashPassword, verifyPassword } from "./password";
import { base32Decode, base32Encode, hotp, totp, verifyTotp } from "./totp";
import { generateTemporaryPassword } from "./tokens";

describe("password hashing", () => {
  it("round-trips and uses argon2id PHC format", async () => {
    const h = await hashPassword("Correct-Horse-9!");
    expect(h.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
    expect(await verifyPassword("Correct-Horse-9!", h)).toBe(true);
    expect(await verifyPassword("correct-horse-9!", h)).toBe(false);
  });
  it("salts every hash", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });
  it("rejects malformed hashes instead of throwing", async () => {
    expect(await verifyPassword("x", "not-a-hash")).toBe(false);
    expect(await verifyPassword("x", "")).toBe(false);
  });
  it("burnPasswordCheck completes", async () => {
    await expect(burnPasswordCheck("whatever")).resolves.toBeUndefined();
  });
});

describe("temporary passwords", () => {
  it("always satisfy the password policy", () => {
    for (let i = 0; i < 50; i++) {
      expect(passwordSchema.safeParse(generateTemporaryPassword()).success).toBe(true);
    }
  });
});

describe("field encryption", () => {
  const enc = new FieldEncryption(randomBytes(32).toString("base64"));
  it("round-trips unicode", () => {
    const c = enc.encrypt("ABCDE1234F — नमस्ते", "User.mfa:1");
    expect(c.startsWith("v1.")).toBe(true);
    expect(enc.decrypt(c, "User.mfa:1")).toBe("ABCDE1234F — नमस्ते");
  });
  it("produces different ciphertext each time", () => {
    expect(enc.encrypt("a", "ctx")).not.toBe(enc.encrypt("a", "ctx"));
  });
  it("fails when the context differs (ciphertext moved to another row)", () => {
    const c = enc.encrypt("secret", "User.mfa:1");
    expect(() => enc.decrypt(c, "User.mfa:2")).toThrow();
  });
  it("fails when tampered with", () => {
    const parts = enc.encrypt("secret", "ctx").split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => enc.decrypt(parts.join("."), "ctx")).toThrow();
  });
  it("fails under a different key", () => {
    const other = new FieldEncryption(randomBytes(32).toString("base64"));
    expect(() => other.decrypt(enc.encrypt("s", "ctx"), "ctx")).toThrow();
  });
  it("rejects a wrong key size", () => {
    expect(() => new FieldEncryption(randomBytes(16).toString("base64"))).toThrow();
  });
});

describe("TOTP (RFC 6238)", () => {
  // RFC 6238 Appendix B, SHA-1, secret "12345678901234567890", 8 digits.
  const rfcSecret = Buffer.from("12345678901234567890");
  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
  ])("matches the RFC vector at t=%i", (t, expected) => {
    expect(hotp(rfcSecret, Math.floor(t / 30), 8)).toBe(expected);
  });

  it("base32 round-trips", () => {
    const buf = randomBytes(20);
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
  });

  const secret = base32Encode(Buffer.from("12345678901234567890"));
  const now = 1_700_000_000_000;

  it("accepts the current code and neighbouring steps", () => {
    expect(verifyTotp(secret, totp(secret, now), now).valid).toBe(true);
    expect(verifyTotp(secret, totp(secret, now - 30_000), now).valid).toBe(true);
    expect(verifyTotp(secret, totp(secret, now + 30_000), now).valid).toBe(true);
  });
  it("rejects codes two steps away", () => {
    expect(verifyTotp(secret, totp(secret, now - 60_000), now).valid).toBe(false);
  });
  it("rejects malformed codes", () => {
    expect(verifyTotp(secret, "12345", now).valid).toBe(false);
    expect(verifyTotp(secret, "abcdef", now).valid).toBe(false);
  });
  it("blocks replay of an already used step", () => {
    const first = verifyTotp(secret, totp(secret, now), now);
    expect(first.valid).toBe(true);
    expect(verifyTotp(secret, totp(secret, now), now, first.step).valid).toBe(false);
  });
});
