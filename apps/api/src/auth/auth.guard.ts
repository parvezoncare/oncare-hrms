import { CanActivate, ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { AppError } from "../common/app-error";
import type { AuthedRequest } from "../common/auth-context";
import { ALLOW_PASSWORD_CHANGE_PENDING, IS_PUBLIC, REQUIRED_PERMISSIONS } from "../common/decorators";
import { ENV, type Env } from "../config/env";
import { ACCESS_COOKIE, CLIENT_HEADER } from "./auth.constants";
import { SessionService } from "./session.service";
import { TokenService } from "./token.service";
import { hasPermission } from "@peopleos/business-rules";
import type { PermissionCode } from "@peopleos/shared-types";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function allowedOrigins(env: Env): Set<string> {
  return new Set([env.WEB_ORIGIN, ...env.EXTRA_ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)]);
}

/**
 * Global authentication + coarse authorization guard.
 *
 *  1. Finds the access token (Bearer header for mobile/API clients, httpOnly cookie for web).
 *  2. Verifies the signature, then re-loads the session, user and grants from the database, so
 *     revocation, disabling and role changes take effect on the very next request.
 *  3. For cookie-authenticated unsafe requests enforces CSRF defences (custom header + Origin).
 *  4. Enforces the `@RequirePermission` capability gate. Scope checks happen in services.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest & Request>();
    const bearer = /^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const cookie = (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
    const token = bearer ?? cookie;
    if (!token) throw AppError.unauthorized();
    const viaCookie = !bearer;

    if (viaCookie && !SAFE_METHODS.has(req.method)) this.assertCsrf(req);

    const claims = await this.tokens.verifyAccess(token);
    const base = await this.sessions.loadContext(claims.sub, claims.sid);
    if (!base) throw AppError.unauthorized("SESSION_REVOKED", "Session is no longer valid. Please sign in again.");
    req.auth = { ...base, viaCookie };

    if (base.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(ALLOW_PASSWORD_CHANGE_PENDING, targets)) {
      throw AppError.forbidden("PASSWORD_CHANGE_REQUIRED", "You must change your temporary password before continuing");
    }

    const required = this.reflector.getAllAndOverride<PermissionCode[] | undefined>(REQUIRED_PERMISSIONS, targets);
    if (required?.length && !required.every((p) => hasPermission(base.grants, p))) throw AppError.forbidden();
    return true;
  }

  /**
   * Browsers attach cookies to cross-site requests, so cookie sessions need an extra proof of
   * origin: a custom header (which cross-site forms cannot set and CORS blocks for other
   * origins) plus an Origin check when the browser sends one.
   */
  private assertCsrf(req: Request): void {
    if (req.headers[CLIENT_HEADER] !== "web") throw AppError.forbidden("CSRF_REJECTED", "Missing client header");
    const origin = req.headers.origin;
    if (origin && !allowedOrigins(this.env).has(origin)) throw AppError.forbidden("CSRF_REJECTED", "Origin not allowed");
  }
}
