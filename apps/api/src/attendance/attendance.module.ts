import { Module } from "@nestjs/common";
import { ApprovalFlowModule } from "../approval-flow/approval-flow.module";
import { EmployeesModule } from "../employees/employees.module";
import { HolidaysModule } from "../holidays/holidays.module";
import { ShiftsModule } from "../shifts/shifts.module";
import { AttendanceController } from "./attendance.controller";
import { AttendanceService } from "./attendance.service";
import { RegularizationService } from "./regularization.service";

@Module({
  imports: [ApprovalFlowModule, EmployeesModule, HolidaysModule, ShiftsModule],
  controllers: [AttendanceController],
  providers: [AttendanceService, RegularizationService],
  exports: [RegularizationService, AttendanceService],
})
export class AttendanceModule {}
