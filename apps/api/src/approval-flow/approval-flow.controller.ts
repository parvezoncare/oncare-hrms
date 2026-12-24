import { Body, Controller, Get, Param, Put } from "@nestjs/common";
import { approvalKindParamSchema, approvalPolicyInputSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { ApprovalFlowService } from "./approval-flow.service";

@Controller({ path: "approval-flows", version: "1" })
export class ApprovalFlowController {
  constructor(private readonly svc: ApprovalFlowService) {}

  @Get()
  @RequirePermission("organization:read")
  list(@CurrentAuth() auth: AuthContext) {
    return this.svc.policies(auth);
  }

  @Put(":kind")
  @RequirePermission("organization:manage")
  set(@CurrentAuth() auth: AuthContext, @Param("kind") kind: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setPolicy(auth, parse(approvalKindParamSchema, kind), parse(approvalPolicyInputSchema, body), meta);
  }
}