import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, StreamableFile } from "@nestjs/common";
import { dateParamSchema, decisionSchema, idSchema, leaveListQuerySchema, manualDaySchema, monthQuerySchema, punchSchema, regularizationInputSchema, teamQuerySchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { AttendanceService } from "./attendance.service";
import { RegularizationService } from "./regularization.service";

const id = (raw: string) => parse(idSchema, raw);
const date = (raw: string) => parse(dateParamSchema, raw);

@Controller({ path: "attendance", version: "1" })
export class AttendanceController {
  constructor(
    private readonly svc: AttendanceService,
    private readonly regularizations: RegularizationService,
  ) {}

  /** Ask for a day to be corrected (a forgotten punch, a site visit). A manager or HR decides. */
  @Post("regularizations")
  @RequirePermission("attendance:punch")
  requestCorrection(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.regularizations.request(auth, parse(regularizationInputSchema, body), meta);
  }

  @Get("regularizations/me")
  @RequirePermission("attendance:punch")
  myCorrections(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.regularizations.myRequests(auth, parse(leaveListQuerySchema, q));
  }

  @Post("regularizations/:id/decision")
  @HttpCode(200)
  @RequirePermission("attendance:approve")
  decideCorrection(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.regularizations.decide(auth, id(p), parse(decisionSchema, body), meta);
  }

  @Post("regularizations/:id/cancel")
  @HttpCode(200)
  @RequirePermission("attendance:punch")
  cancelCorrection(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.regularizations.cancel(auth, id(p), meta);
  }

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

  /** Punches of one person on one date. Your own, or anyone whose attendance you may read. */
  @Get("employees/:id/events")
  @RequirePermission()
  events(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Query("date") d: string) {
    return this.svc.eventsFor(auth, id(p), date(d));
  }

  @Get("events/:eventId/selfie")
  @RequirePermission()
  @Header("Cache-Control", "private, max-age=300")
  async selfie(@CurrentAuth() auth: AuthContext, @Param("eventId") p: string) {
    const bytes = await this.svc.selfie(auth, id(p));
    return new StreamableFile(bytes, { type: "image/jpeg", disposition: "inline" });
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
