import { Body, Controller, Get, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { defaultShiftSchema, idSchema, rosterQuerySchema, rosterUpdateSchema, setActiveSchema, shiftInputSchema, shiftListQuerySchema, shiftUpdateSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { ShiftsService } from "./shifts.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "shifts", version: "1" })
export class ShiftsController {
  constructor(private readonly svc: ShiftsService) {}

  @Get()
  @RequirePermission()
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(shiftListQuerySchema, q));
  }

  // Fixed paths come before ":id" so they are never read as an id.
  @Get("roster")
  @RequirePermission("shift:manage")
  roster(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.roster(auth, parse(rosterQuerySchema, q));
  }

  @Put("roster")
  @RequirePermission("shift:manage")
  updateRoster(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.updateRoster(auth, parse(rosterUpdateSchema, body), meta);
  }

  @Put("default/:employeeId")
  @RequirePermission("shift:manage")
  setDefault(@CurrentAuth() auth: AuthContext, @Param("employeeId") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setDefault(auth, id(p), parse(defaultShiftSchema, body).shiftId, meta);
  }

  @Post()
  @RequirePermission("shift:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(shiftInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("shift:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(shiftUpdateSchema, body), meta);
  }

  @Patch(":id/active")
  @RequirePermission("shift:manage")
  setActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }
}
