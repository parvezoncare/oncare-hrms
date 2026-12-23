import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { holidayInputSchema, holidayQuerySchema, idSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { HolidaysService } from "./holidays.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "holidays", version: "1" })
export class HolidaysController {
  constructor(private readonly svc: HolidaysService) {}

  @Get()
  @RequirePermission("holiday:read")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(holidayQuerySchema, q));
  }

  @Post()
  @RequirePermission("holiday:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.create(auth, parse(holidayInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("holiday:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.update(auth, id(p), parse(holidayInputSchema, body), meta);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("holiday:manage")
  async remove(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    await this.svc.remove(auth, id(p), meta);
  }
}
