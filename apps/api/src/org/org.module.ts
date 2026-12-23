import { Module } from "@nestjs/common";
import { CentresService } from "./centres.service";
import { DepartmentsService } from "./departments.service";
import { DesignationsService } from "./designations.service";
import { LegalEntitiesService } from "./legal-entities.service";
import { OrganizationService } from "./organization.service";
import {
  CentresController,
  DepartmentsController,
  DesignationsController,
  LegalEntitiesController,
  OrganizationController,
} from "./org.controllers";

@Module({
  controllers: [OrganizationController, LegalEntitiesController, CentresController, DepartmentsController, DesignationsController],
  providers: [OrganizationService, LegalEntitiesService, CentresService, DepartmentsService, DesignationsService],
  exports: [OrganizationService],
})
export class OrgModule {}
