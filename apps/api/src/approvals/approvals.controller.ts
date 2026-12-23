import { Controller, Get, Query } from "@nestjs/common";
import { approvalsQuerySchema } from "@peopleos/validation";
import type { AuthContext } from "../common/auth-context";
import { CurrentAuth, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { ApprovalsService } from "./approvals.service";

@Controller({ path: "approvals", version: "1" })
export class ApprovalsController {
  constructor(private readonly svc: ApprovalsService) {}

  /** Leave requests and attendance corrections from the people the caller may decide for. */
  @Get()
  @RequirePermission()
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(approvalsQuerySchema, q));
  }

  @Get("summary")
  @RequirePermission()
  summary(@CurrentAuth() auth: AuthContext) {
    return this.svc.pendingCount(auth);
  }
}
