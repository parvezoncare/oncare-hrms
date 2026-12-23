import { Module } from "@nestjs/common";
import { UsersModule } from "../users/users.module";
import { EmployeesController } from "./employees.controller";
import { EmployeeImportService } from "./employee-import.service";
import { EmployeesService } from "./employees.service";

@Module({
  imports: [UsersModule],
  controllers: [EmployeesController],
  providers: [EmployeesService, EmployeeImportService],
  exports: [EmployeesService],
})
export class EmployeesModule {}
