import { Module } from "@nestjs/common";
import { EmployeesModule } from "../employees/employees.module";
import { JoiningActivationService } from "./joining-activation.service";
import { JoiningController, JoiningPublicController } from "./joining.controller";
import { JoiningService } from "./joining.service";

@Module({ imports: [EmployeesModule], controllers: [JoiningController, JoiningPublicController], providers: [JoiningService, JoiningActivationService] })
export class JoiningModule {}
