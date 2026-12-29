import { Module } from "@nestjs/common";
import { EmployeesModule } from "../employees/employees.module";
import { BgvController } from "./bgv.controller";
import { BgvService } from "./bgv.service";

@Module({ imports: [EmployeesModule], controllers: [BgvController], providers: [BgvService] })
export class BgvModule {}
