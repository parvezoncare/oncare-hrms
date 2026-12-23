import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/**
 * AES-256-GCM envelope encryption for sensitive columns (MFA secrets, PAN, Aadhaar, bank
 * account numbers). Format: `v1.<iv>.<tag>.<ciphertext>` (base64url). The version prefix lets
 * us rotate keys or algorithms later without a flag day.
 *
 * `context` is bound as additional authenticated data, so a ciphertext copied from one
 * column/row into another fails to decrypt.
 */
export class FieldEncryption {
  private readonly key: Buffer;
  private readonly indexKey: Buffer;

  constructor(base64Key: string) {
    this.key = Buffer.from(base64Key, "base64");
    if (this.key.length !== 32) throw new Error("FIELD_ENCRYPTION_KEY must decode to 32 bytes");
    // Separate key for blind indexes so encryption and hashing never share key material.
    this.indexKey = createHmac("sha256", this.key).update("peopleos:blind-index:v1").digest();
  }

  encrypt(plaintext: string, context: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(context, "utf8"));
    const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return ["v1", iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
  }

  decrypt(envelope: string, context: string): string {
    const [version, iv, tag, ct] = envelope.split(".");
    if (version !== "v1" || !iv || !tag || !ct) throw new Error("Unsupported ciphertext format");
    const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
  }

  /**
   * Keyed, deterministic hash of a value, for finding duplicates (same PAN entered twice) without
   * decrypting anything. `label` separates fields so a PAN can never collide with an Aadhaar.
   */
  blindIndex(value: string, label: string): string {
    return createHmac("sha256", this.indexKey).update(`${label}:${value}`).digest("hex");
  }
}
