import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import {
  createLoginSchema,
  employeeCreateSchema,
  employeeListQuerySchema,
  employeeStatusSchema,
  employeeTransferSchema,
  employeeImportSchema,
  orgChartQuerySchema,
  employeeUpdateSchema,
  idSchema,
} from "@peopleos/validation";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { EmployeeImportService } from "./employee-import.service";
import { EmployeesService } from "./employees.service";
import { MAX_PHOTO_BYTES } from "./image-kind";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "employees", version: "1" })
export class EmployeesController {
  constructor(
    private readonly svc: EmployeesService,
    private readonly importer: EmployeeImportService,
  ) {}

  /** Declared before `:id` routes so "import" is never read as an employee id. */
  @Get("import/template")
  @RequirePermission("employee:create")
  importTemplate(@CurrentAuth() auth: AuthContext) {
    return this.importer.template(auth);
  }

  @Get("org-chart")
  @RequirePermission("employee:read")
  orgChart(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.orgChart(auth, parse(orgChartQuerySchema, q));
  }

  @Post("import")
  @HttpCode(200)
  @RequirePermission("employee:create")
  import(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    const { csv, dryRun } = parse(employeeImportSchema, body);
    return this.importer.run(auth, csv, dryRun, meta);
  }

  @Get()
  @RequirePermission("employee:read")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(employeeListQuerySchema, q));
  }

  @Get(":id")
  @RequirePermission("employee:read")
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  /** The picture is shown inline in the app, so only the three image types the upload accepts are ever served. */
  @Get(":id/photo")
  @RequirePermission("employee:read")
  @Header("Cache-Control", "private, max-age=300")
  @Header("X-Content-Type-Options", "nosniff")
  async photo(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    const f = await this.svc.photo(auth, id(p));
    return new StreamableFile(f.bytes, { type: f.mime });
  }

  @Put(":id/photo")
  @RequirePermission("employee:update")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0 } }))
  setPhoto(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @UploadedFile() file: Express.Multer.File | undefined, @Meta() meta: RequestMeta) {
    if (!file) throw AppError.badRequest("FILE_REQUIRED", "Choose a picture to upload.");
    return this.svc.setPhoto(auth, id(p), file.buffer, meta);
  }

  @Get(":id/employment-history")
  @RequirePermission("employee:read")
  history(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.history(auth, id(p));
  }

  @Post()
  @RequirePermission("employee:create")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(employeeCreateSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("employee:update")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(employeeUpdateSchema, body), meta);
  }

  @Post(":id/transfer")
  @HttpCode(200)
  @RequirePermission("employee:update")
  transfer(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.transfer(auth, id(p), parse(employeeTransferSchema, body), meta);
  }

  @Patch(":id/status")
  @RequirePermission("employee:archive")
  setStatus(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setStatus(auth, id(p), parse(employeeStatusSchema, body).status, meta);
  }

  @Post(":id/login")
  @RequirePermission("user:manage", "role:manage")
  createLogin(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.createLogin(auth, id(p), parse(createLoginSchema, body ?? {}).sendInvite, meta);
  }
}
