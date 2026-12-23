import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { documentTypeInputSchema, documentUploadSchema, documentVerifySchema, idSchema, listQuerySchema, setActiveSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { DocumentsService, MAX_DOCUMENT_BYTES } from "./documents.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "document-types", version: "1" })
export class DocumentTypesController {
  constructor(private readonly svc: DocumentsService) {}

  @Get()
  @RequirePermission()
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.listTypes(auth, parse(listQuerySchema, q));
  }

  @Post()
  @RequirePermission("document:manage")
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.createType(auth, parse(documentTypeInputSchema, body), meta);
  }

  @Put(":id")
  @RequirePermission("document:manage")
  update(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.updateType(auth, id(p), parse(documentTypeInputSchema.omit({ code: true }), body), meta);
  }

  @Patch(":id/active")
  @RequirePermission("document:manage")
  setActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setTypeActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }
}

@Controller({ version: "1" })
export class DocumentsController {
  constructor(private readonly svc: DocumentsService) {}

  @Get("employees/:id/documents")
  @RequirePermission("document:read")
  list(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    return this.svc.listFor(auth, id(p));
  }

  /** multipart/form-data: `file` plus `documentTypeId`, optional `title` and `expiryDate`. */
  @Post("employees/:id/documents")
  @RequirePermission("document:upload")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 6 } }))
  upload(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.upload(auth, id(p), file, parse(documentUploadSchema, body), meta);
  }

  @Get("documents/:docId/file")
  @RequirePermission("document:read")
  @Header("Cache-Control", "private, no-store")
  async download(@CurrentAuth() auth: AuthContext, @Param("docId") p: string, @Meta() meta: RequestMeta) {
    const f = await this.svc.download(auth, id(p), meta);
    // Always a download, never rendered by the browser from our origin.
    return new StreamableFile(f.bytes, { type: f.mimeType, disposition: `attachment; filename="${f.fileName.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}` });
  }

  @Post("documents/:docId/verify")
  @HttpCode(200)
  @RequirePermission("document:verify")
  verify(@CurrentAuth() auth: AuthContext, @Param("docId") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.verify(auth, id(p), parse(documentVerifySchema, body), meta);
  }

  @Delete("documents/:docId")
  @HttpCode(204)
  @RequirePermission("document:read")
  async remove(@CurrentAuth() auth: AuthContext, @Param("docId") p: string, @Meta() meta: RequestMeta) {
    await this.svc.remove(auth, id(p), meta);
  }
}
