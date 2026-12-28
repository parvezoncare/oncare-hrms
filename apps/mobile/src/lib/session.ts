import { ApiClient, ApiError, createEndpoints } from "@peopleos/api-client";
import { API_URL } from "./config";
import { storage } from "./storage";

const ACCESS = "peopleos.access";
const REFRESH = "peopleos.refresh";

/** The signed-in tokens live in the phone's secure storage; the access token is also kept in memory. */
let access: string | null = null;
let loaded: Promise<void> | null = null;
const expiredListeners = new Set<() => void>();

function load(): Promise<void> {
  loaded ??= (async () => {
    access = await storage.get(ACCESS);
  })();
  return loaded;
}

export async function saveTokens(accessToken: string, refreshToken: string): Promise<void> {
  access = accessToken;
  loaded = Promise.resolve();
  await Promise.all([storage.set(ACCESS, accessToken), storage.set(REFRESH, refreshToken)]);
}

export async function clearTokens(): Promise<void> {
  access = null;
  loaded = Promise.resolve();
  await Promise.all([storage.remove(ACCESS), storage.remove(REFRESH)]);
}

export async function hasStoredSession(): Promise<boolean> {
  await load();
  return !!access || !!(await storage.get(REFRESH));
}

/** Trades the stored refresh token for new tokens. Returns the new access token, or null when the session is over. */
async function refresh(): Promise<string | null> {
  const token = await storage.get(REFRESH);
  if (!token) return null;
  try {
    const res = await fetch(`${API_URL}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ refreshToken: token }) });
    if (!res.ok) {
      // A rejected refresh token means the session is over; a server error is not a reason to sign out.
      if (res.status === 401 || res.status === 403) await clearTokens();
      return null;
    }
    const body = (await res.json()) as { accessToken?: string; refreshToken?: string };
    if (!body.accessToken || !body.refreshToken) return null;
    await saveTokens(body.accessToken, body.refreshToken);
    return body.accessToken;
  } catch {
    return null;
  }
}

export function onSessionExpired(fn: () => void): () => void {
  expiredListeners.add(fn);
  return () => expiredListeners.delete(fn);
}

const client = new ApiClient({
  baseUrl: API_URL,
  mode: "mobile",
  tokens: {
    getAccessToken: async () => {
      await load();
      return access;
    },
    refresh,
  },
  onSessionExpired: () => {
    void clearTokens().then(() => expiredListeners.forEach((f) => f()));
  },
});

export const api = createEndpoints(client);

/** A message fit to show a person, for any thrown value. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof TypeError) return "Cannot reach the server. Check your internet connection.";
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}

export { ApiError };