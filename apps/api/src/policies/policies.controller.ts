import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from "@nestjs/common";
import { idSchema, policyInputSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { PoliciesService } from "./policies.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "policies", version: "1" })
export class PoliciesController {
  constructor(private readonly svc: PoliciesService) {}

  @Get()
  @RequirePermission("policy:read")
  list(@CurrentAuth() auth: AuthContext) {
    return this.svc.list(auth);
  }

  @Get(":id/status")
  @RequirePermission("policy:manage")
  status(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.status(auth, id(p));
  }

  @Get(":id")
  @RequirePermission("policy:read")
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Post(":id/accept")
  @HttpCode(200)
  @RequirePermission("policy:read")
  accept(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.accept(auth, id(p), meta);
  }

  @Post()
  @RequirePermission("policy:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(policyInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("policy:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(policyInputSchema, body), meta);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("policy:manage")
  async remove(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    await this.svc.remove(auth, id(p), meta);
  }
}
