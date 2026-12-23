import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { z } from "zod";
import {
  centreInputSchema,
  copyDepartmentsSchema,
  departmentInputSchema,
  designationInputSchema,
  idSchema,
  legalEntityInputSchema,
  listQuerySchema,
  organizationUpdateSchema,
  setActiveSchema,
} from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { CentresService } from "./centres.service";
import { DepartmentsService } from "./departments.service";
import { DesignationsService } from "./designations.service";
import { LegalEntitiesService } from "./legal-entities.service";
import { OrganizationService } from "./organization.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "organization", version: "1" })
export class OrganizationController {
  constructor(private readonly svc: OrganizationService) {}

  @Get()
  @RequirePermission("organization:read")
  get(@CurrentAuth() auth: AuthContext) {
    return this.svc.get(auth);
  }

  @Get("setup-summary")
  @RequirePermission("organization:read")
  summary(@CurrentAuth() auth: AuthContext) {
    return this.svc.setupSummary(auth);
  }

  @Put()
  @RequirePermission("organization:manage")
  update(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, parse(organizationUpdateSchema, body), meta);
  }
}

@Controller({ path: "legal-entities", version: "1" })
export class LegalEntitiesController {
  constructor(private readonly svc: LegalEntitiesService) {}

  @Get()
  @RequirePermission("legal_entity:read")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(listQuerySchema, q));
  }

  @Get(":id")
  @RequirePermission("legal_entity:read")
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Post()
  @RequirePermission("legal_entity:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(legalEntityInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("legal_entity:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(legalEntityInputSchema.omit({ code: true }), body), meta);
  }

  @Patch(":id/active")
  @RequirePermission("legal_entity:manage")
  setActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }
}

@Controller({ path: "centres", version: "1" })
export class CentresController {
  constructor(
    private readonly svc: CentresService,
    private readonly departments: DepartmentsService,
  ) {}

  @Post(":id/copy-departments")
  @HttpCode(200)
  @RequirePermission("department:manage")
  copyDepartments(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.departments.copyFromCentre(auth, id(p), parse(copyDepartmentsSchema, body), meta);
  }

  @Get()
  @RequirePermission("centre:read")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(listQuerySchema.extend({ legalEntityId: z.uuid().optional() }), q));
  }

  @Get(":id")
  @RequirePermission("centre:read")
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Post()
  @RequirePermission("centre:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(centreInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("centre:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(centreInputSchema.omit({ code: true, legalEntityId: true }), body), meta);
  }

  @Patch(":id/active")
  @RequirePermission("centre:manage")
  setActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }
}

@Controller({ path: "departments", version: "1" })
export class DepartmentsController {
  constructor(private readonly svc: DepartmentsService) {}

  @Get()
  @RequirePermission("department:read")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(listQuerySchema.extend({ centreId: z.uuid().optional() }), q));
  }

  @Get(":id")
  @RequirePermission("department:read")
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Post()
  @RequirePermission("department:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(departmentInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("department:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(departmentInputSchema.omit({ code: true, centreId: true }), body), meta);
  }

  @Patch(":id/active")
  @RequirePermission("department:manage")
  setActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }
}

@Controller({ path: "designations", version: "1" })
export class DesignationsController {
  constructor(private readonly svc: DesignationsService) {}

  @Get()
  @RequirePermission("designation:read")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(listQuerySchema.extend({ centreId: z.uuid().optional(), departmentId: z.uuid().optional() }), q));
  }

  @Get(":id")
  @RequirePermission("designation:read")
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Post()
  @RequirePermission("designation:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(designationInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("designation:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(designationInputSchema.omit({ code: true, departmentId: true }), body), meta);
  }

  @Patch(":id/active")
  @RequirePermission("designation:manage")
  setActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }
}
