import type { ApiErrorBody } from "@peopleos/shared-types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Field-level messages for a 422, keyed by field path, for display next to form inputs. */
  get fieldErrors(): Record<string, string> {
    if (this.code !== "VALIDATION_FAILED" || !Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const d of this.details as { path?: string; message?: string }[]) {
      if (d.path && d.message && !(d.path in out)) out[d.path] = d.message;
    }
    return out;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  /**
   * "web": browser cookies + CSRF header, automatic refresh on 401.
   * "mobile": Bearer tokens supplied by `tokens`.
   */
  mode: "web" | "mobile";
  tokens?: {
    getAccessToken: () => string | null | Promise<string | null>;
    /** Called when a refresh is needed; must return a new access token or null to sign out. */
    refresh: () => Promise<string | null>;
  };
  fetchImpl?: typeof fetch;
  /** Fires when the session is definitively gone (refresh failed). */
  onSessionExpired?: () => void;
}

export type Query = Record<string, string | number | boolean | undefined | null>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  /** Skip the one-shot refresh-and-retry (used by auth endpoints themselves). */
  noRefresh?: boolean;
}

const REFRESH_TRIGGER_CODES = new Set(["INVALID_TOKEN", "UNAUTHENTICATED"]);

export class ApiClient {
  private refreshing: Promise<boolean> | null = null;

  constructor(private readonly opts: ApiClientOptions) {}

  private url(path: string, query?: Query): string {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    const s = qs.toString();
    return `${this.opts.baseUrl}${path}${s ? `?${s}` : ""}`;
  }

  private async send(method: string, path: string, o: RequestOptions): Promise<Response> {
    const headers: Record<string, string> = { Accept: "application/json" };
    // A file upload is sent as multipart; the browser sets the content type and boundary itself.
    const isForm = typeof FormData !== "undefined" && o.body instanceof FormData;
    if (o.body !== undefined && !isForm) headers["Content-Type"] = "application/json";
    const init: RequestInit = { method, headers, signal: o.signal };
    if (this.opts.mode === "web") {
      headers["x-peopleos-client"] = "web";
      init.credentials = "include";
    } else {
      const token = await this.opts.tokens?.getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    if (o.body !== undefined) init.body = isForm ? (o.body as FormData) : JSON.stringify(o.body);
    return (this.opts.fetchImpl ?? fetch)(this.url(path, o.query), init);
  }

  /** Single-flight refresh so parallel 401s trigger one refresh call, not many. */
  private refreshSession(): Promise<boolean> {
    this.refreshing ??= (async () => {
      try {
        if (this.opts.mode === "web") {
          const res = await (this.opts.fetchImpl ?? fetch)(this.url("/auth/refresh"), {
            method: "POST",
            credentials: "include",
            headers: { "x-peopleos-client": "web", "Content-Type": "application/json", Accept: "application/json" },
            body: "{}",
          });
          return res.ok;
        }
        return (await this.opts.tokens?.refresh()) != null;
      } catch {
        return false;
      } finally {
        setTimeout(() => (this.refreshing = null), 0);
      }
    })();
    return this.refreshing;
  }

  async request<T>(method: string, path: string, o: RequestOptions = {}): Promise<T> {
    let res = await this.send(method, path, o);
    if (res.status === 401 && !o.noRefresh) {
      const peek = (await res.clone().json().catch(() => null)) as ApiErrorBody | null;
      if (peek && REFRESH_TRIGGER_CODES.has(peek.error.code)) {
        if (await this.refreshSession()) res = await this.send(method, path, o);
        else this.opts.onSessionExpired?.();
      }
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : undefined;
    if (!res.ok) {
      const e = (json as ApiErrorBody | undefined)?.error;
      throw new ApiError(res.status, e?.code ?? "HTTP_ERROR", e?.message ?? `Request failed (${res.status})`, e?.details, e?.requestId);
    }
    return json as T;
  }

  get = <T>(path: string, query?: Query, signal?: AbortSignal) => this.request<T>("GET", path, { query, signal });
  post = <T>(path: string, body?: unknown, o: Omit<RequestOptions, "body"> = {}) => this.request<T>("POST", path, { ...o, body: body ?? {} });
  put = <T>(path: string, body?: unknown) => this.request<T>("PUT", path, { body });
  patch = <T>(path: string, body?: unknown) => this.request<T>("PATCH", path, { body });
  delete = <T>(path: string) => this.request<T>("DELETE", path);
}
