import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { assetAssignSchema, assetInputSchema, assetListQuerySchema, assetReturnSchema, assetStatusSchema, idSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { AssetsService } from "./assets.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "assets", version: "1" })
export class AssetsController {
  constructor(private readonly svc: AssetsService) {}

  @Get()
  @RequirePermission("asset:manage")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(assetListQuerySchema, q));
  }

  @Get("summary")
  @RequirePermission("asset:manage")
  summary(@CurrentAuth() auth: AuthContext) {
    return this.svc.summary(auth);
  }

  @Get("me")
  @RequirePermission()
  mine(@CurrentAuth() auth: AuthContext) {
    return this.svc.mine(auth);
  }

  @Post()
  @RequirePermission("asset:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(assetInputSchema, body), meta);
  }

  @Get(":id")
  @RequirePermission()
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Put(":id")
  @RequirePermission("asset:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(assetInputSchema, body), meta);
  }

  @Post(":id/assign")
  @HttpCode(200)
  @RequirePermission("asset:manage")
  assign(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    const v = parse(assetAssignSchema, body);
    return this.svc.assign(auth, id(p), v.employeeId, v.note ?? null, meta);
  }

  @Post(":id/return")
  @HttpCode(200)
  @RequirePermission("asset:manage")
  giveBack(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    const v = parse(assetReturnSchema, body);
    return this.svc.return(auth, id(p), { condition: v.condition, next: v.next, note: v.note ?? null }, meta);
  }

  @Post(":id/status")
  @HttpCode(200)
  @RequirePermission("asset:manage")
  setStatus(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setStatus(auth, id(p), parse(assetStatusSchema, body).status, meta);
  }

  @Post(":id/acknowledge")
  @HttpCode(200)
  @RequirePermission()
  acknowledge(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.acknowledge(auth, id(p), meta);
  }
}