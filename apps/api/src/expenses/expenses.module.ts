import { Module } from "@nestjs/common";
import { ApprovalFlowModule } from "../approval-flow/approval-flow.module";
import { EmployeesModule } from "../employees/employees.module";
import { ExpensesController } from "./expenses.controller";
import { ExpensesService } from "./expenses.service";

@Module({ imports: [ApprovalFlowModule, EmployeesModule], controllers: [ExpensesController], providers: [ExpensesService], exports: [ExpensesService] })
export class ExpensesModule {}