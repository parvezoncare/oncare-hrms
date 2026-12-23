import { Module } from "@nestjs/common";
import { EmployeesModule } from "../employees/employees.module";
import { ShiftsController } from "./shifts.controller";
import { ShiftsService } from "./shifts.service";

@Module({ imports: [EmployeesModule], controllers: [ShiftsController], providers: [ShiftsService], exports: [ShiftsService] })
export class ShiftsModule {}
