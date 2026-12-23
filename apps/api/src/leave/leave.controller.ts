import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { compOffClaimSchema, decisionSchema, encashmentSchema, idSchema, leaveAdjustmentSchema, leaveApplySchema, leaveListQuerySchema, leaveTypeInputSchema, listQuerySchema, setActiveSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { LeaveTypesService } from "./leave-types.service";
import { LeaveService } from "./leave.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "leave-types", version: "1" })
export class LeaveTypesController {
  constructor(private readonly svc: LeaveTypesService) {}

  @Get()
  @RequirePermission()
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(listQuerySchema, q));
  }

  @Post()
  @RequirePermission("leave:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(leaveTypeInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("leave:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(leaveTypeInputSchema.omit({ code: true }), body), meta);
  }

  @Patch(":id/active")
  @RequirePermission("leave:manage")
  setActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }
}

@Controller({ path: "leave", version: "1" })
export class LeaveController {
  constructor(private readonly svc: LeaveService) {}

  @Get("me/balances")
  @RequirePermission("leave:apply")
  myBalances(@CurrentAuth() auth: AuthContext) {
    return this.svc.myBalances(auth);
  }

  @Get("employees/:id/balances")
  @RequirePermission("leave:read")
  employeeBalances(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.employeeBalances(auth, id(p));
  }

  @Post("adjustments")
  @HttpCode(200)
  @RequirePermission("leave:manage")
  adjust(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.adjust(auth, parse(leaveAdjustmentSchema, body), meta);
  }

  @Get("me/requests")
  @RequirePermission("leave:apply")
  myRequests(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.myRequests(auth, parse(leaveListQuerySchema, q));
  }

  @Post("requests")
  @RequirePermission("leave:apply")
  apply(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.apply(auth, parse(leaveApplySchema, body), meta);
  }

  /** A claim for a day off in return for working on a weekly off or a holiday. */
  @Post("comp-off-claims")
  @RequirePermission("leave:apply")
  claimCompOff(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.claimCompOff(auth, parse(compOffClaimSchema, body), meta);
  }

  /** A request to turn leave days into pay. */
  @Post("encashments")
  @RequirePermission("leave:apply")
  requestEncashment(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.requestEncashment(auth, parse(encashmentSchema, body), meta);
  }

  @Post("requests/:id/decision")
  @HttpCode(200)
  @RequirePermission("leave:approve")
  decide(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.decide(auth, id(p), parse(decisionSchema, body), meta);
  }

  @Post("requests/:id/cancel")
  @HttpCode(200)
  @RequirePermission()
  cancel(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.cancel(auth, id(p), meta);
  }
}
