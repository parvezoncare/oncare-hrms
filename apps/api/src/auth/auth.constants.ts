export const ACCESS_COOKIE = "po_at";
export const REFRESH_COOKIE = "po_rt";
export const REFRESH_COOKIE_PATH = "/api/v1/auth";

export const JWT_ISSUER = "peopleos";
export const JWT_AUDIENCE_ACCESS = "peopleos-api";
export const JWT_AUDIENCE_MFA = "peopleos-mfa";

/** Header that browser clients must send on cookie-authenticated unsafe requests (CSRF defence). */
export const CLIENT_HEADER = "x-peopleos-client";
export const MFA_TOKEN_TTL_SECONDS = 300;
/** A just-rotated refresh token is rejected (not treated as theft) for this long. */
export const REFRESH_GRACE_MS = 30_000;
