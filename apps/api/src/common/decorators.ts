import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { PermissionCode } from "@peopleos/shared-types";
import type { AuthContext, AuthedRequest, RequestMeta } from "./auth-context";
import { requestMeta } from "./auth-context";

export const IS_PUBLIC = "isPublic";
/** Endpoint needs no authentication (login, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const REQUIRED_PERMISSIONS = "requiredPermissions";
/**
 * Caller must hold ALL listed permissions in at least one scope. This is the coarse gate;
 * services then check the scope against the concrete resource through AccessService.
 */
export const RequirePermission = (...permissions: PermissionCode[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);

export const ALLOW_PASSWORD_CHANGE_PENDING = "allowPasswordChangePending";
/** Usable while the account still has a temporary password (change-password, logout, me). */
export const AllowPasswordChangePending = () => SetMetadata(ALLOW_PASSWORD_CHANGE_PENDING, true);

export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.auth) throw new Error("CurrentAuth used on a public route");
  return req.auth;
});

export const Meta = createParamDecorator((_: unknown, ctx: ExecutionContext): RequestMeta => {
  return requestMeta(ctx.switchToHttp().getRequest());
});
