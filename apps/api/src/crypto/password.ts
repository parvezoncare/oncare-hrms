import { argon2, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Password hashing with Argon2id from Node's built-in crypto (Node >= 24.7), so there is no
 * native add-on to build or ship. Parameters follow the OWASP Password Storage Cheat Sheet
 * minimum for Argon2id (19 MiB memory, 2 passes, 1 lane). Hashes are stored as PHC strings
 * so parameters can be raised later and old hashes still verify.
 */
const PARAMS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 } as const;

function derive(password: string, salt: Buffer, p: { memory: number; passes: number; parallelism: number; tagLength: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      "argon2id",
      {
        message: Buffer.from(password, "utf8"),
        nonce: salt,
        memory: p.memory,
        passes: p.passes,
        parallelism: p.parallelism,
        tagLength: p.tagLength,
      },
      (err, key) => (err ? reject(err) : resolve(Buffer.from(key))),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, PARAMS);
  return `$argon2id$v=19$m=${PARAMS.memory},t=${PARAMS.passes},p=${PARAMS.parallelism}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, phc: string): Promise<boolean> {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(phc);
  if (!m) return false;
  const [, mem, t, p, saltB64, keyB64] = m;
  const expected = Buffer.from(keyB64!, "base64");
  const actual = await derive(password, Buffer.from(saltB64!, "base64"), {
    memory: Number(mem),
    passes: Number(t),
    parallelism: Number(p),
    tagLength: expected.length,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

let dummyHash: Promise<string> | undefined;

/**
 * Verifies against a throw-away hash so a login for an unknown email costs the same time as one
 * for a known email, which stops response timing from revealing which emails exist.
 */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword("peopleos-timing-equaliser");
  await verifyPassword(password, await dummyHash);
}
