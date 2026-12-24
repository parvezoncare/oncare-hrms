import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import {
  checklistToggleSchema,
  decisionSchema,
  idSchema,
  letterKeySchema,
  letterTemplateInputSchema,
  probationActionSchema,
  probationQuerySchema,
  resignationSchema,
  separationCompleteSchema,
  separationInitiateSchema,
  separationListQuerySchema,
} from "@peopleos/validation";
import { z } from "zod";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { LettersService } from "./letters.service";
import { ProbationService } from "./probation.service";
import { SeparationsService } from "./separations.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "probation", version: "1" })
export class ProbationController {
  constructor(private readonly svc: ProbationService) {}

  @Get()
  @RequirePermission("employee:read")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(probationQuerySchema, q).withinDays);
  }

  @Post(":employeeId")
  @HttpCode(200)
  @RequirePermission("employee:update")
  act(@CurrentAuth() auth: AuthContext, @Param("employeeId") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.act(auth, id(p), parse(probationActionSchema, body), meta);
  }
}

@Controller({ path: "separations", version: "1" })
export class SeparationsController {
  constructor(private readonly svc: SeparationsService) {}

  /** The signed-in employee's own exits. */
  @Get("me")
  @RequirePermission("leave:apply")
  mine(@CurrentAuth() auth: AuthContext) {
    return this.svc.mine(auth);
  }

  @Post("resign")
  @RequirePermission("leave:apply")
  resign(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.resign(auth, parse(resignationSchema, body), meta);
  }

  @Get()
  @RequirePermission("employee:archive")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(separationListQuerySchema, q));
  }

  @Post()
  @RequirePermission("employee:archive")
  initiate(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.initiate(auth, parse(separationInitiateSchema, body), meta);
  }

  @Get(":id/summary")
  @RequirePermission("employee:archive")
  summary(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.summary(auth, id(p));
  }

  @Post(":id/decision")
  @HttpCode(200)
  @RequirePermission("leave:approve")
  decide(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.decide(auth, id(p), parse(decisionSchema, body), meta);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  @RequirePermission()
  cancel(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.cancel(auth, id(p), meta);
  }

  @Put(":id/checklist/:key")
  @RequirePermission("employee:archive")
  toggle(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Param("key") key: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.toggle(auth, id(p), parse(z.string().regex(/^[a-z_]{1,30}$/), key), parse(checklistToggleSchema, body), meta);
  }

  @Post(":id/complete")
  @HttpCode(200)
  @RequirePermission("employee:archive")
  complete(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.complete(auth, id(p), parse(separationCompleteSchema, body ?? {}), meta);
  }
}

@Controller({ path: "letters", version: "1" })
export class LettersController {
  constructor(private readonly svc: LettersService) {}

  @Get("templates")
  @RequirePermission("organization:read")
  templates(@CurrentAuth() auth: AuthContext) {
    return this.svc.templates(auth);
  }

  @Put("templates/:key")
  @RequirePermission("organization:manage")
  save(@CurrentAuth() auth: AuthContext, @Param("key") key: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.saveTemplate(auth, parse(letterKeySchema, key), parse(letterTemplateInputSchema, body).body, meta);
  }

  @Delete("templates/:key")
  @RequirePermission("organization:manage")
  reset(@CurrentAuth() auth: AuthContext, @Param("key") key: string, @Meta() meta: RequestMeta) {
    return this.svc.resetTemplate(auth, parse(letterKeySchema, key), meta);
  }

  /** A letter for one employee, filled in from their record. */
  @Get("employees/:id/:key")
  @RequirePermission("employee:update")
  letter(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Param("key") key: string) {
    return this.svc.letterFor(auth, id(p), parse(letterKeySchema, key));
  }
}