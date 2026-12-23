import { Body, Controller, Get, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { customFieldInputSchema, customFieldUpdateSchema, idSchema, listQuerySchema, setActiveSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { CustomFieldsService } from "./custom-fields.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "custom-fields", version: "1" })
export class CustomFieldsController {
  constructor(private readonly svc: CustomFieldsService) {}

  @Get()
  @RequirePermission()
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(listQuerySchema, q));
  }

  @Post()
  @RequirePermission("custom_field:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(customFieldInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("custom_field:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(customFieldUpdateSchema, body), meta);
  }

  @Patch(":id/active")
  @RequirePermission("custom_field:manage")
  setActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }
}
