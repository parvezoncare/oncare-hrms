import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { dateParamSchema, idSchema, manualDaySchema, monthQuerySchema, punchSchema, teamQuerySchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { AttendanceService } from "./attendance.service";

const id = (raw: string) => parse(idSchema, raw);
const date = (raw: string) => parse(dateParamSchema, raw);

@Controller({ path: "attendance", version: "1" })
export class AttendanceController {
  constructor(private readonly svc: AttendanceService) {}

  /** Punch in or out for yourself. The server picks IN or OUT and uses its own clock. */
  @Post("punch")
  @HttpCode(200)
  @RequirePermission("attendance:punch")
  punch(@CurrentAuth() auth: AuthContext, @Body() body: unknown) {
    return this.svc.punch(auth, parse(punchSchema, body ?? {}));
  }

  @Get("me/today")
  @RequirePermission("attendance:punch")
  today(@CurrentAuth() auth: AuthContext) {
    return this.svc.today(auth);
  }

  @Get("me")
  @RequirePermission("attendance:punch")
  myMonth(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.myMonth(auth, parse(monthQuerySchema, q).month);
  }

  @Get("team")
  @RequirePermission("attendance:read")
  team(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.team(auth, parse(teamQuerySchema, q));
  }

  @Get("employees/:id")
  @RequirePermission("attendance:read")
  employeeMonth(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Query() q: unknown) {
    return this.svc.employeeMonth(auth, id(p), parse(monthQuerySchema, q).month);
  }

  @Put("employees/:id/days/:date")
  @RequirePermission("attendance:manage")
  setManual(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Param("date") d: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setManual(auth, id(p), date(d), parse(manualDaySchema, body), meta);
  }

  @Delete("employees/:id/days/:date/manual")
  @RequirePermission("attendance:manage")
  clearManual(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Param("date") d: string, @Meta() meta: RequestMeta) {
    return this.svc.clearManual(auth, id(p), date(d), meta);
  }
}
