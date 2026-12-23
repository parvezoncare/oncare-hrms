import { Module } from "@nestjs/common";
import { CustomFieldsModule } from "../custom-fields/custom-fields.module";
import { UsersModule } from "../users/users.module";
import { EmployeesController } from "./employees.controller";
import { EmployeeImportService } from "./employee-import.service";
import { EmployeesService } from "./employees.service";

@Module({
  imports: [UsersModule, CustomFieldsModule],
  controllers: [EmployeesController],
  providers: [EmployeesService, EmployeeImportService],
  exports: [EmployeesService],
})
export class EmployeesModule {}
