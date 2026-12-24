import { Module } from "@nestjs/common";
import { EmployeesModule } from "../employees/employees.module";
import { ApprovalFlowController } from "./approval-flow.controller";
import { ApprovalFlowService } from "./approval-flow.service";

@Module({ imports: [EmployeesModule], controllers: [ApprovalFlowController], providers: [ApprovalFlowService], exports: [ApprovalFlowService] })
export class ApprovalFlowModule {}