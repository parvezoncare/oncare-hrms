import { Module } from "@nestjs/common";
import { EmployeesModule } from "../employees/employees.module";
import { DocumentTypesController, DocumentsController } from "./documents.controller";
import { DocumentsService } from "./documents.service";

@Module({ imports: [EmployeesModule], controllers: [DocumentTypesController, DocumentsController], providers: [DocumentsService] })
export class DocumentsModule {}
