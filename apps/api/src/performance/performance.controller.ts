import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { idSchema, performanceCycleInputSchema, performanceGoalInputSchema, performanceManagerSubmitSchema, performanceReviewListQuerySchema, performanceSelfSubmitSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { PerformanceService } from "./performance.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "performance", version: "1" })
export class PerformanceController {
  constructor(private readonly svc: PerformanceService) {}

  // ---- HR: cycles
  @Get("cycles")
  @RequirePermission("performance:manage")
  cycles(@CurrentAuth() auth: AuthContext) {
    return this.svc.listCycles(auth);
  }

  @Post("cycles")
  @RequirePermission("performance:manage")
  createCycle(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.createCycle(auth, parse(performanceCycleInputSchema, body), meta);
  }

  @Put("cycles/:id")
  @RequirePermission("performance:manage")
  updateCycle(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.updateCycle(auth, id(p), parse(performanceCycleInputSchema, body), meta);
  }

  @Delete("cycles/:id")
  @HttpCode(204)
  @RequirePermission("performance:manage")
  async deleteCycle(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    await this.svc.deleteCycle(auth, id(p), meta);
  }

  @Post("cycles/:id/launch")
  @HttpCode(200)
  @RequirePermission("performance:manage")
  launch(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.launch(auth, id(p), meta);
  }

  @Post("cycles/:id/release")
  @HttpCode(200)
  @RequirePermission("performance:manage")
  release(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.release(auth, id(p), meta);
  }

  @Post("cycles/:id/close")
  @HttpCode(200)
  @RequirePermission("performance:manage")
  close(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.close(auth, id(p), meta);
  }

  @Get("cycles/:id/reviews")
  @RequirePermission("performance:manage")
  cycleReviews(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Query() q: unknown) {
    return this.svc.cycleReviews(auth, id(p), parse(performanceReviewListQuerySchema, q));
  }

  // ---- everyone: my reviews
  @Get("me")
  @RequirePermission("performance:participate")
  mine(@CurrentAuth() auth: AuthContext) {
    return this.svc.myReviews(auth);
  }

  // ---- managers: my team
  @Get("team")
  @RequirePermission("performance:review")
  team(@CurrentAuth() auth: AuthContext) {
    return this.svc.teamReviews(auth);
  }

  // ---- one review, goals and submissions
  @Get("reviews/:id")
  @RequirePermission()
  review(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.review(auth, id(p));
  }

  @Post("reviews/:id/goals")
  @RequirePermission()
  addGoal(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.addGoal(auth, id(p), parse(performanceGoalInputSchema, body), meta);
  }

  @Put("goals/:id")
  @RequirePermission()
  updateGoal(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.updateGoal(auth, id(p), parse(performanceGoalInputSchema, body), meta);
  }

  @Delete("goals/:id")
  @RequirePermission()
  deleteGoal(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.deleteGoal(auth, id(p), meta);
  }

  @Post("reviews/:id/self")
  @HttpCode(200)
  @RequirePermission("performance:participate")
  submitSelf(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.submitSelf(auth, id(p), parse(performanceSelfSubmitSchema, body), meta);
  }

  @Post("reviews/:id/manager")
  @HttpCode(200)
  @RequirePermission()
  submitManager(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.submitManager(auth, id(p), parse(performanceManagerSubmitSchema, body), meta);
  }

  @Post("reviews/:id/reopen")
  @HttpCode(200)
  @RequirePermission("performance:manage")
  reopen(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.reopen(auth, id(p), meta);
  }
}