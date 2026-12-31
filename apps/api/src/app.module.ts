import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { AccessModule } from "./access/access.module";
import { AttendanceModule } from "./attendance/attendance.module";
import { ApprovalFlowModule } from "./approval-flow/approval-flow.module";
import { ApprovalsModule } from "./approvals/approvals.module";
import { AuditModule } from "./audit/audit.module";
import { AuthGuard } from "./auth/auth.guard";
import { AuthModule } from "./auth/auth.module";
import { DocumentsModule } from "./documents/documents.module";
import { EmailModule } from "./email/email.module";
import { ExpensesModule } from "./expenses/expenses.module";
import { PayrollModule } from "./payroll/payroll.module";
import { PerformanceModule } from "./performance/performance.module";
import { RecruitmentModule } from "./recruitment/recruitment.module";
import { OnboardingModule } from "./onboarding/onboarding.module";
import { AssetsModule } from "./assets/assets.module";
import { HelpdeskModule } from "./helpdesk/helpdesk.module";
import { ReportsModule } from "./reports/reports.module";
import { EmployeesModule } from "./employees/employees.module";
import { ENV, loadEnv } from "./config/env";
import { HealthController } from "./health/health.controller";
import { HolidaysModule } from "./holidays/holidays.module";
import { InfraModule } from "./infra/infra.module";
import { PoliciesModule } from "./policies/policies.module";
import { BgvModule } from "./bgv/bgv.module";
import { JoiningModule } from "./joining/joining.module";
import { LeaveModule } from "./leave/leave.module";
import { LifecycleModule } from "./lifecycle/lifecycle.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { OrgModule } from "./org/org.module";
import { ShiftsModule } from "./shifts/shifts.module";
import { StorageModule } from "./storage/storage.module";
import { SystemModule } from "./system/system.module";
import { UsersModule } from "./users/users.module";

const env = loadEnv();

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: env.LOG_LEVEL,
        genReqId: (req, res) => {
          const incoming = req.headers["x-request-id"];
          const id = typeof incoming === "string" && /^[\w.-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
          res.setHeader("x-request-id", id);
          return id;
        },
        // Never log credentials or session material.
        redact: { paths: ["req.headers.authorization", "req.headers.cookie", "res.headers['set-cookie']"], censor: "[REDACTED]" },
        transport: env.NODE_ENV === "development" ? { target: "pino-pretty", options: { singleLine: true } } : undefined,
        autoLogging: { ignore: (req) => req.url?.startsWith("/api/health") ?? false },
      },
    }),
    ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: env.RATE_LIMIT_PER_MINUTE }]),
    InfraModule,
    EmailModule,
    StorageModule,
    AccessModule,
    AuditModule,
    AuthModule,
    OrgModule,
    UsersModule,
    EmployeesModule,
    HolidaysModule,
    PoliciesModule,
    BgvModule,
    JoiningModule,
    ShiftsModule,
    DocumentsModule,
    AttendanceModule,
    LeaveModule,
  LifecycleModule,
  ExpensesModule,
  PayrollModule,
  PerformanceModule,
  RecruitmentModule,
  OnboardingModule,
  AssetsModule,
  HelpdeskModule,
  ReportsModule,
    ApprovalFlowModule,
  NotificationsModule,
  ApprovalsModule,
    SystemModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}

export { ENV };
