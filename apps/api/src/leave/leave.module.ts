import { Module } from "@nestjs/common";
import { ApprovalFlowModule } from "../approval-flow/approval-flow.module";
import { EmployeesModule } from "../employees/employees.module";
import { HolidaysModule } from "../holidays/holidays.module";
import { ShiftsModule } from "../shifts/shifts.module";
import { LeaveController, LeaveTypesController } from "./leave.controller";
import { LeaveTypesService } from "./leave-types.service";
import { LeaveService } from "./leave.service";

@Module({
  imports: [ApprovalFlowModule, EmployeesModule, HolidaysModule, ShiftsModule],
  controllers: [LeaveTypesController, LeaveController],
  providers: [LeaveService, LeaveTypesService],
  exports: [LeaveService],
})
export class LeaveModule {}
