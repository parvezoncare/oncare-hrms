import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { bgvStatusFilterSchema, bgvSubmitSchema, bgvVerifySchema, idSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { BgvService, MAX_BGV_FILE_BYTES } from "./bgv.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ version: "1" })
export class BgvController {
  constructor(private readonly svc: BgvService) {}

  @Get("bgv/status")
  @RequirePermission("bgv:verify")
  status(@CurrentAuth() auth: AuthContext, @Query("filter") filter: unknown) {
    return this.svc.status(auth, parse(bgvStatusFilterSchema, filter));
  }

  @Get("employees/:id/bgv")
  @RequirePermission("bgv:read")
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.getFor(auth, id(p));
  }

  @Post("employees/:id/bgv/consent")
  @HttpCode(200)
  @RequirePermission("bgv:submit")
  consent(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.consent(auth, id(p), meta);
  }

  /** multipart/form-data: optional `file`, plus `checkType`, optional `value` and `notApplicable`. */
  @Post("employees/:id/bgv/items")
  @RequirePermission("bgv:submit")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: MAX_BGV_FILE_BYTES, files: 1, fields: 6 } }))
  submit(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.submit(auth, id(p), parse(bgvSubmitSchema, body), file, meta);
  }

  @Post("employees/:id/bgv/items/:checkType/verify")
  @HttpCode(200)
  @RequirePermission("bgv:verify")
  verify(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Param("checkType") checkType: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.verify(auth, id(p), checkType, parse(bgvVerifySchema, body), meta);
  }

  @Get("employees/:id/bgv/items/:checkType/file")
  @RequirePermission("bgv:read")
  @Header("Cache-Control", "private, no-store")
  async download(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Param("checkType") checkType: string, @Meta() meta: RequestMeta) {
    const f = await this.svc.download(auth, id(p), checkType, meta);
    return new StreamableFile(f.bytes, { type: f.mimeType, disposition: `attachment; filename="${f.fileName.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}` });
  }
}
