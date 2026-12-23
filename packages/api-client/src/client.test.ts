import { describe, expect, it, vi } from "vitest";
import { ApiClient, ApiError } from "./client";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const unauth = () => json(401, { error: { code: "INVALID_TOKEN", message: "expired" } });

describe("ApiClient (web)", () => {
  it("sends cookies and the CSRF client header", async () => {
    const f = vi.fn(async () => json(200, { ok: true }));
    const c = new ApiClient({ baseUrl: "/api/v1", mode: "web", fetchImpl: f as unknown as typeof fetch });
    await c.get("/centres", { page: 2, search: "", x: undefined });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/v1/centres?page=2");
    expect(init.credentials).toBe("include");
    expect((init.headers as Record<string, string>)["x-peopleos-client"]).toBe("web");
  });

  it("refreshes once on an expired token and retries the request", async () => {
    const calls: string[] = [];
    const f = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith("/auth/refresh")) return json(200, { status: "REFRESHED" });
      return calls.filter((u) => u.endsWith("/auth/me")).length === 1 ? unauth() : json(200, { id: "u1" });
    });
    const c = new ApiClient({ baseUrl: "/api/v1", mode: "web", fetchImpl: f as unknown as typeof fetch });
    expect(await c.get("/auth/me")).toEqual({ id: "u1" });
    expect(calls).toEqual(["/api/v1/auth/me", "/api/v1/auth/refresh", "/api/v1/auth/me"]);
  });

  it("shares a single refresh between parallel requests", async () => {
    let refreshes = 0;
    let first = 0;
    const f = vi.fn(async (url: string) => {
      if (url.endsWith("/auth/refresh")) {
        refreshes++;
        return json(200, {});
      }
      return first++ < 3 ? unauth() : json(200, { ok: 1 });
    });
    const c = new ApiClient({ baseUrl: "/api/v1", mode: "web", fetchImpl: f as unknown as typeof fetch });
    await Promise.all([c.get("/a"), c.get("/b"), c.get("/c")]);
    expect(refreshes).toBe(1);
  });

  it("signals session expiry when refresh fails", async () => {
    const onSessionExpired = vi.fn();
    const f = vi.fn(async (url: string) => (url.endsWith("/auth/refresh") ? json(401, { error: { code: "INVALID_REFRESH_TOKEN", message: "x" } }) : unauth()));
    const c = new ApiClient({ baseUrl: "/api/v1", mode: "web", fetchImpl: f as unknown as typeof fetch, onSessionExpired });
    await expect(c.get("/auth/me")).rejects.toBeInstanceOf(ApiError);
    expect(onSessionExpired).toHaveBeenCalledOnce();
  });

  it("does not try to refresh for non-auth errors", async () => {
    const f = vi.fn(async () => json(403, { error: { code: "FORBIDDEN", message: "no" } }));
    const c = new ApiClient({ baseUrl: "/api/v1", mode: "web", fetchImpl: f as unknown as typeof fetch });
    await expect(c.get("/users")).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("maps validation details to field errors", async () => {
    const f = vi.fn(async () =>
      json(422, { error: { code: "VALIDATION_FAILED", message: "bad", details: [{ path: "pan", message: "Invalid PAN" }, { path: "pan", message: "dup" }] } }),
    );
    const c = new ApiClient({ baseUrl: "/api/v1", mode: "web", fetchImpl: f as unknown as typeof fetch });
    const err = (await c.post("/x", {}).catch((e) => e)) as ApiError;
    expect(err.fieldErrors).toEqual({ pan: "Invalid PAN" });
  });

  it("returns undefined for 204", async () => {
    const c = new ApiClient({ baseUrl: "/api/v1", mode: "web", fetchImpl: (async () => new Response(null, { status: 204 })) as unknown as typeof fetch });
    expect(await c.post("/auth/logout")).toBeUndefined();
  });
});

describe("ApiClient (mobile)", () => {
  it("uses the bearer token and no cookies", async () => {
    const f = vi.fn(async () => json(200, {}));
    const c = new ApiClient({ baseUrl: "https://api.example/api/v1", mode: "mobile", tokens: { getAccessToken: () => "tok", refresh: async () => null }, fetchImpl: f as unknown as typeof fetch });
    await c.get("/auth/me");
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(init.credentials).toBeUndefined();
  });

  it("refreshes through the token store and retries with the new token", async () => {
    let token = "old";
    const f = vi.fn(async (_u: string, init: RequestInit) =>
      (init.headers as Record<string, string>).Authorization === "Bearer new" ? json(200, { ok: 1 }) : unauth(),
    );
    const c = new ApiClient({
      baseUrl: "/api/v1",
      mode: "mobile",
      tokens: { getAccessToken: () => token, refresh: async () => ((token = "new"), token) },
      fetchImpl: f as unknown as typeof fetch,
    });
    expect(await c.get("/auth/me")).toEqual({ ok: 1 });
  });
});
