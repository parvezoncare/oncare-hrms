import { Body, Controller, Get, HttpCode, Post } from "@nestjs/common";
import { z } from "zod";
import { emailSchema } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { EmailService } from "../email/email.service";
import { testEmail } from "../email/templates";

@Controller({ path: "system", version: "1" })
export class SystemController {
  constructor(
    private readonly email: EmailService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Whether outgoing email is set up. Never returns credentials. */
  @Get("email")
  @RequirePermission("organization:manage")
  status(@CurrentAuth() auth: AuthContext) {
    this.access.assertOrganizationWide(auth, "organization:manage");
    return { configured: this.email.configured, from: this.email.from };
  }

  /** Sends a test message so an administrator can confirm the SMTP settings work. */
  @Post("email/test")
  @HttpCode(200)
  @RequirePermission("organization:manage")
  async sendTest(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "organization:manage");
    const { to } = parse(z.object({ to: emailSchema.optional() }), body ?? {});
    const recipient = to ?? auth.email;
    const result = await this.email.send(testEmail({ to: recipient, sentBy: auth.displayName }));
    await this.audit.record({ action: "system.email_test", entityType: "System", actor: auth, changes: { to: recipient, delivered: result.delivered, reason: result.reason ?? null }, meta });
    return { to: recipient, delivered: result.delivered, reason: result.reason ?? null };
  }
}
