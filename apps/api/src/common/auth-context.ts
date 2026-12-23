import type { Request } from "express";
import type { Actor, Grant } from "@peopleos/business-rules";

/** Everything the API knows about the caller, rebuilt from the database on every request. */
export interface AuthContext {
  userId: string;
  organizationId: string;
  email: string;
  displayName: string;
  employeeId: string | null;
  sessionId: string;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  grants: Grant[];
  /** Authentication came from a cookie (browser), which requires CSRF protections. */
  viaCookie: boolean;
}

export function toActor(ctx: AuthContext): Actor {
  return { userId: ctx.userId, employeeId: ctx.employeeId };
}

export type AuthedRequest = Request & { auth?: AuthContext; id?: string };

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export function requestMeta(req: Request): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: (req.headers["user-agent"] as string | undefined)?.slice(0, 300) ?? null,
    requestId: (req as AuthedRequest).id ?? (req.headers["x-request-id"] as string | undefined) ?? null,
  };
}
