import { Body, Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { idSchema, ticketAssignSchema, ticketCommentSchema, ticketInputSchema, ticketListQuerySchema, ticketStatusSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { HelpdeskService } from "./helpdesk.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "helpdesk", version: "1" })
export class HelpdeskController {
  constructor(private readonly svc: HelpdeskService) {}

  @Post("tickets")
  @RequirePermission("helpdesk:raise")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(ticketInputSchema, body), meta);
  }

  @Get("tickets/me")
  @RequirePermission("helpdesk:raise")
  mine(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.mine(auth, parse(ticketListQuerySchema, q));
  }

  @Get("tickets")
  @RequirePermission("helpdesk:manage")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(ticketListQuerySchema, q));
  }

  @Get("summary")
  @RequirePermission("helpdesk:manage")
  summary(@CurrentAuth() auth: AuthContext) {
    return this.svc.summary(auth);
  }

  @Get("agents")
  @RequirePermission("helpdesk:manage")
  agents(@CurrentAuth() auth: AuthContext) {
    return this.svc.agents(auth);
  }

  @Get("tickets/:id")
  @RequirePermission()
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Post("tickets/:id/comments")
  @RequirePermission()
  comment(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    const v = parse(ticketCommentSchema, body);
    return this.svc.comment(auth, id(p), v.body, v.internal, meta);
  }

  @Post("tickets/:id/assign")
  @HttpCode(200)
  @RequirePermission("helpdesk:manage")
  assign(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.assign(auth, id(p), parse(ticketAssignSchema, body).assigneeUserId, meta);
  }

  @Post("tickets/:id/status")
  @HttpCode(200)
  @RequirePermission()
  status(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setStatus(auth, id(p), parse(ticketStatusSchema, body).status, meta);
  }

  @Post("tickets/:id/reopen")
  @HttpCode(200)
  @RequirePermission()
  reopen(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.reopen(auth, id(p), meta);
  }
}