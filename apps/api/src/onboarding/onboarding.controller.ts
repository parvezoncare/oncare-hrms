import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { idSchema, onboardingListQuerySchema, onboardingStartSchema, onboardingTaskSchema, onboardingTemplateInputSchema, setActiveSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { OnboardingService } from "./onboarding.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "onboarding", version: "1" })
export class OnboardingController {
  constructor(private readonly svc: OnboardingService) {}

  @Get("templates")
  @RequirePermission("onboarding:manage")
  templates(@CurrentAuth() auth: AuthContext) {
    return this.svc.templates(auth);
  }

  @Post("templates")
  @RequirePermission("onboarding:manage")
  createTemplate(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.createTemplate(auth, parse(onboardingTemplateInputSchema, body), meta);
  }

  @Put("templates/:id")
  @RequirePermission("onboarding:manage")
  updateTemplate(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.updateTemplate(auth, id(p), parse(onboardingTemplateInputSchema, body), meta);
  }

  @Patch("templates/:id/active")
  @RequirePermission("onboarding:manage")
  setActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setTemplateActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }

  @Get("candidates")
  @RequirePermission("onboarding:manage")
  candidates(@CurrentAuth() auth: AuthContext) {
    return this.svc.candidates(auth);
  }

  @Get()
  @RequirePermission("onboarding:manage")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(onboardingListQuerySchema, q));
  }

  @Post()
  @RequirePermission("onboarding:manage")
  start(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    const v = parse(onboardingStartSchema, body);
    return this.svc.start(auth, v.employeeId, v.templateId, meta);
  }

  @Get("me")
  @RequirePermission("onboarding:participate")
  mine(@CurrentAuth() auth: AuthContext) {
    return this.svc.mine(auth);
  }

  @Get("team")
  @RequirePermission("onboarding:participate")
  team(@CurrentAuth() auth: AuthContext) {
    return this.svc.team(auth);
  }

  @Get(":id")
  @RequirePermission()
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Put(":id/tasks/:key")
  @RequirePermission()
  setTask(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Param("key") key: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    const v = parse(onboardingTaskSchema, body);
    return this.svc.setTask(auth, id(p), parse(idSchema, key), v.done, v.note ?? null, meta);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("onboarding:manage")
  async remove(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    await this.svc.remove(auth, id(p), meta);
  }
}