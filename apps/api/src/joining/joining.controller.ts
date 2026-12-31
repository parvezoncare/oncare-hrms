import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { idSchema, joiningConvertSchema, joiningDocumentDecisionSchema, joiningDraftSchema, joiningInviteSchema, joiningSendBackSchema, paginationSchema } from "@peopleos/validation";
import { z } from "zod";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, Public, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { JoiningActivationService } from "./joining-activation.service";
import { JoiningService, MAX_JOINING_FILE_BYTES } from "./joining.service";

const id = (raw: string) => parse(idSchema, raw);
const listQuery = paginationSchema.extend({ status: z.enum(["SENT", "SUBMITTED", "CHANGES_REQUESTED", "CONVERTED", "CANCELLED"]).optional() });

/** HR: send joining forms, check them, and create the employee. */
@Controller({ path: "joining-forms", version: "1" })
export class JoiningController {
  constructor(
    private readonly svc: JoiningService,
    private readonly activation: JoiningActivationService,
  ) {}

  @Get()
  @RequirePermission("joining:manage")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(listQuery, q));
  }

  @Post()
  @RequirePermission("joining:manage")
  invite(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.invite(auth, parse(joiningInviteSchema, body), meta);
  }

  /** Activates anyone whose joining day has come and emails their sign-in. Runs by itself every 15 minutes. */
  @Post("activate-due")
  @HttpCode(200)
  @RequirePermission("joining:manage")
  activateDue(@CurrentAuth() auth: AuthContext) {
    return this.activation.activateDue(auth.organizationId);
  }

  @Get(":id")
  @RequirePermission("joining:manage")
  get(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.get(auth, id(p));
  }

  @Post(":id/resend")
  @HttpCode(200)
  @RequirePermission("joining:manage")
  resend(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.resend(auth, id(p), meta);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  @RequirePermission("joining:manage")
  cancel(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.cancel(auth, id(p), meta);
  }

  @Get(":id/documents/:key/file")
  @RequirePermission("joining:manage")
  @Header("Cache-Control", "private, no-store")
  async file(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Param("key") key: string, @Meta() meta: RequestMeta) {
    const f = await this.svc.download(auth, id(p), key, meta);
    return new StreamableFile(f.bytes, { type: f.mimeType, disposition: `attachment; filename="${f.fileName.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}` });
  }

  @Post(":id/documents/:key/decision")
  @HttpCode(200)
  @RequirePermission("joining:manage")
  decide(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Param("key") key: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    const v = parse(joiningDocumentDecisionSchema, body);
    return this.svc.decideDocument(auth, id(p), key, { status: v.status, reason: v.reason }, meta);
  }

  @Post(":id/send-back")
  @HttpCode(200)
  @RequirePermission("joining:manage")
  sendBack(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.sendBack(auth, id(p), parse(joiningSendBackSchema, body).note, meta);
  }

  @Post(":id/create-employee")
  @HttpCode(200)
  @RequirePermission("joining:manage")
  convert(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.convert(auth, id(p), parse(joiningConvertSchema, body).workEmail, meta);
  }
}

/** The new joiner's own page. No sign-in: the long random token in the link is the key. */
@Controller({ path: "join", version: "1" })
export class JoiningPublicController {
  constructor(private readonly svc: JoiningService) {}

  @Public()
  @Get(":token")
  @Header("Cache-Control", "private, no-store")
  get(@Param("token") token: string) {
    return this.svc.publicGet(token);
  }

  @Public()
  @Get(":token/ifsc/:code")
  @Header("Cache-Control", "private, max-age=3600")
  ifsc(@Param("token") token: string, @Param("code") code: string) {
    return this.svc.publicIfsc(token, code);
  }

  @Public()
  @Put(":token")
  save(@Param("token") token: string, @Body() body: unknown) {
    return this.svc.publicSave(token, parse(joiningDraftSchema, body));
  }

  /** multipart/form-data with the file in `file`. */
  @Public()
  @Post(":token/documents/:key")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: MAX_JOINING_FILE_BYTES, files: 1, fields: 2 } }))
  upload(@Param("token") token: string, @Param("key") key: string, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.svc.publicUpload(token, key, file);
  }

  @Public()
  @Delete(":token/documents/:key")
  remove(@Param("token") token: string, @Param("key") key: string) {
    return this.svc.publicRemove(token, key);
  }

  @Public()
  @Post(":token/submit")
  @HttpCode(200)
  submit(@Param("token") token: string, @Meta() meta: RequestMeta) {
    return this.svc.publicSubmit(token, meta);
  }
}
