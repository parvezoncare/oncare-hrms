import { Controller, Get, Header, Param, Query, StreamableFile } from "@nestjs/common";
import { reportQuerySchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { ReportsService } from "./reports.service";

@Controller({ path: "reports", version: "1" })
export class ReportsController {
  constructor(private readonly svc: ReportsService) {}

  /** The reports the caller may open. */
  @Get()
  @RequirePermission("report:read")
  list(@CurrentAuth() auth: AuthContext) {
    return this.svc.list(auth);
  }

  /** One report as JSON, or as a spreadsheet with `?format=csv`. */
  @Get(":key")
  @RequirePermission("report:read")
  @Header("Cache-Control", "private, no-store")
  async run(@CurrentAuth() auth: AuthContext, @Param("key") key: string, @Query() q: unknown, @Meta() meta: RequestMeta) {
    const query = parse(reportQuerySchema, q);
    const report = await this.svc.run(auth, key, query, meta);
    if (query.format !== "csv") return report;
    const file = this.svc.csv(report);
    return new StreamableFile(Buffer.from(file.text, "utf8"), { type: "text/csv; charset=utf-8", disposition: `attachment; filename="${file.name}"` });
  }
}