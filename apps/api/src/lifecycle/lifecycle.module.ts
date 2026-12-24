import { Module } from "@nestjs/common";
import { ApprovalFlowModule } from "../approval-flow/approval-flow.module";
import { EmployeesModule } from "../employees/employees.module";
import { LeaveModule } from "../leave/leave.module";
import { LettersController, ProbationController, SeparationsController } from "./lifecycle.controller";
import { LettersService } from "./letters.service";
import { ProbationService } from "./probation.service";
import { SeparationsService } from "./separations.service";

@Module({
  imports: [ApprovalFlowModule, EmployeesModule, LeaveModule],
  controllers: [ProbationController, SeparationsController, LettersController],
  providers: [ProbationService, SeparationsService, LettersService],
  exports: [SeparationsService],
})
export class LifecycleModule {}