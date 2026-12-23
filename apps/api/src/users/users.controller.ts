import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import {
  createRoleSchema,
  createUserSchema,
  idSchema,
  replaceGrantsSchema,
  setRolePermissionsSchema,
  setUserStatusSchema,
  userListQuerySchema,
} from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { RolesService } from "./roles.service";
import { UsersService } from "./users.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "users", version: "1" })
export class UsersController {
  constructor(private readonly svc: UsersService) {}

  @Get()
  @RequirePermission("user:read")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(userListQuerySchema, q));
  }

  @Get(":id")
  @RequirePermission("user:read")
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Post()
  @RequirePermission("user:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(createUserSchema, body), meta);
  }

  @Patch(":id/status")
  @RequirePermission("user:manage")
  setStatus(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setStatus(auth, id(p), parse(setUserStatusSchema, body).status, meta);
  }

  @Put(":id/grants")
  @RequirePermission("role:manage")
  replaceGrants(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.replaceGrants(auth, id(p), parse(replaceGrantsSchema, body).grants, meta);
  }

  @Post(":id/reset-password")
  @HttpCode(200)
  @RequirePermission("user:manage")
  resetPassword(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.resetPassword(auth, id(p), meta);
  }

  @Post(":id/reset-mfa")
  @HttpCode(204)
  @RequirePermission("user:manage")
  async resetMfa(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    await this.svc.resetMfa(auth, id(p), meta);
  }

  @Post(":id/revoke-sessions")
  @HttpCode(200)
  @RequirePermission("session:revoke_any")
  revokeSessions(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.revokeSessions(auth, id(p), meta);
  }

  @Get(":id/login-history")
  @RequirePermission("user:read")
  loginHistory(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.loginHistory(auth, id(p));
  }
}

@Controller({ version: "1" })
export class RolesController {
  constructor(private readonly svc: RolesService) {}

  @Get("permissions")
  @RequirePermission("role:read")
  catalog(@CurrentAuth() auth: AuthContext) {
    return this.svc.permissionCatalog(auth);
  }

  @Get("roles")
  @RequirePermission("role:read")
  list(@CurrentAuth() auth: AuthContext) {
    return this.svc.list(auth);
  }

  @Post("roles")
  @RequirePermission("role:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(createRoleSchema, body), meta);
  }

  @Put("roles/:id/permissions")
  @RequirePermission("role:manage")
  setPermissions(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setPermissions(auth, id(p), parse(setRolePermissionsSchema, body).permissions, meta);
  }

  @Delete("roles/:id")
  @HttpCode(204)
  @RequirePermission("role:manage")
  async remove(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    await this.svc.remove(auth, id(p), meta);
  }
}
