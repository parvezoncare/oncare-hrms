import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, StreamableFile } from "@nestjs/common";
import { idSchema, payrollRunInputSchema, payslipAdjustmentsSchema, salaryListQuerySchema, salaryStructureInputSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { PayrollService } from "./payroll.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "payroll", version: "1" })
export class PayrollController {
  constructor(private readonly svc: PayrollService) {}

  @Get("salaries")
  @RequirePermission("payroll:manage")
  salaries(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.salaryList(auth, parse(salaryListQuerySchema, q));
  }

  @Get("salaries/:employeeId")
  @RequirePermission("payroll:manage")
  salary(@CurrentAuth() auth: AuthContext, @Param("employeeId") p: string) {
    return this.svc.salaryOf(auth, id(p));
  }

  @Put("salaries/:employeeId")
  @RequirePermission("payroll:manage")
  setSalary(@CurrentAuth() auth: AuthContext, @Param("employeeId") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setSalary(auth, id(p), parse(salaryStructureInputSchema, body), meta);
  }

  @Get("runs")
  @RequirePermission("payroll:manage")
  runs(@CurrentAuth() auth: AuthContext) {
    return this.svc.listRuns(auth);
  }

  @Post("runs")
  @RequirePermission("payroll:manage")
  createRun(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.createRun(auth, parse(payrollRunInputSchema, body).month, meta);
  }

  @Get("runs/:id")
  @RequirePermission("payroll:manage")
  run(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.detail(auth, id(p));
  }

  @Delete("runs/:id")
  @HttpCode(204)
  @RequirePermission("payroll:manage")
  async deleteRun(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    await this.svc.deleteRun(auth, id(p), meta);
  }

  @Post("runs/:id/calculate")
  @HttpCode(200)
  @RequirePermission("payroll:manage")
  calculate(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.calculate(auth, id(p), meta);
  }

  @Post("runs/:id/finalize")
  @HttpCode(200)
  @RequirePermission("payroll:manage")
  finalize(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.finalize(auth, id(p), meta);
  }

  @Get("runs/:id/export")
  @RequirePermission("payroll:manage")
  @Header("Cache-Control", "private, no-store")
  async exportRun(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    const f = await this.svc.exportCsv(auth, id(p), meta);
    return new StreamableFile(Buffer.from(f.text, "utf8"), { type: "text/csv; charset=utf-8", disposition: `attachment; filename="${f.name}"` });
  }

  @Put("payslips/:id/adjustments")
  @RequirePermission("payroll:manage")
  adjust(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setAdjustments(auth, id(p), parse(payslipAdjustmentsSchema, body), meta);
  }

  @Post("payslips/:id/release")
  @HttpCode(200)
  @RequirePermission("payroll:manage")
  release(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.releasePayout(auth, id(p), meta);
  }

  @Get("me")
  @RequirePermission("payroll:view")
  mine(@CurrentAuth() auth: AuthContext) {
    return this.svc.mine(auth);
  }

  @Get("payslips/:id")
  @RequirePermission()
  @Header("Cache-Control", "private, no-store")
  payslip(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.payslip(auth, id(p));
  }
}