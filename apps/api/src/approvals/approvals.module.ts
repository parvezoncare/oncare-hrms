import { Module } from "@nestjs/common";
import { AttendanceModule } from "../attendance/attendance.module";
import { ExpensesModule } from "../expenses/expenses.module";
import { LeaveModule } from "../leave/leave.module";
import { LifecycleModule } from "../lifecycle/lifecycle.module";
import { ApprovalsController } from "./approvals.controller";
import { ApprovalsService } from "./approvals.service";

@Module({ imports: [AttendanceModule, LeaveModule, LifecycleModule, ExpensesModule], controllers: [ApprovalsController], providers: [ApprovalsService] })
export class ApprovalsModule {}
