import { Module } from "@nestjs/common";
import { AttendanceModule } from "../attendance/attendance.module";
import { LeaveModule } from "../leave/leave.module";
import { ApprovalsController } from "./approvals.controller";
import { ApprovalsService } from "./approvals.service";

@Module({ imports: [AttendanceModule, LeaveModule], controllers: [ApprovalsController], providers: [ApprovalsService] })
export class ApprovalsModule {}
