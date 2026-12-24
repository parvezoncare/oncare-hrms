import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { decisionSchema, expenseCategoryInputSchema, expenseClaimInputSchema, expenseListQuerySchema, expensePaySchema, idSchema, listQuerySchema, setActiveSchema } from "@peopleos/validation";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { CurrentAuth, Meta, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { ExpensesService, MAX_RECEIPT_BYTES } from "./expenses.service";

const id = (raw: string) => parse(idSchema, raw);

@Controller({ path: "expenses", version: "1" })
export class ExpensesController {
  constructor(private readonly svc: ExpensesService) {}

  @Get("categories")
  @RequirePermission()
  categories(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.categories(auth, parse(listQuerySchema, q));
  }

  @Post("categories")
  @RequirePermission("expense:manage")
  createCategory(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.createCategory(auth, parse(expenseCategoryInputSchema, body), meta);
  }

  @Put("categories/:id")
  @RequirePermission("expense:manage")
  updateCategory(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.updateCategory(auth, id(p), parse(expenseCategoryInputSchema.omit({ code: true }), body), meta);
  }

  @Patch("categories/:id/active")
  @RequirePermission("expense:manage")
  setCategoryActive(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.setCategoryActive(auth, id(p), parse(setActiveSchema, body).isActive, meta);
  }

  @Get("me")
  @RequirePermission("expense:claim")
  mine(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.mine(auth, parse(expenseListQuerySchema, q));
  }

  /** The claim's details as form fields, with the receipt as a file called `receipt`. */
  @Post()
  @RequirePermission("expense:claim")
  @UseInterceptors(FileInterceptor("receipt", { storage: memoryStorage(), limits: { fileSize: MAX_RECEIPT_BYTES, files: 1, fields: 8 } }))
  claim(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @UploadedFile() file: Express.Multer.File | undefined, @Meta() meta: RequestMeta) {
    return this.svc.claim(auth, parse(expenseClaimInputSchema, body), file, meta);
  }

  @Get()
  @RequirePermission("expense:manage")
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(expenseListQuerySchema, q));
  }

  @Get(":id/receipt")
  @RequirePermission()
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async receipt(@CurrentAuth() auth: AuthContext, @Param("id") p: string) {
    const f = await this.svc.receipt(auth, id(p));
    // Always a download, never rendered by the browser from our origin.
    return new StreamableFile(f.bytes, { type: f.mime, disposition: `attachment; filename="${f.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "_")}"` });
  }

  @Post(":id/decision")
  @HttpCode(200)
  @RequirePermission("expense:approve")
  decide(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.decide(auth, id(p), parse(decisionSchema, body), meta);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  @RequirePermission("expense:claim")
  cancel(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Meta() meta: RequestMeta) {
    return this.svc.cancel(auth, id(p), meta);
  }

  @Post(":id/pay")
  @HttpCode(200)
  @RequirePermission("expense:manage")
  pay(@CurrentAuth() auth: AuthContext, @Param("id") p: string, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.svc.pay(auth, id(p), parse(expensePaySchema, body ?? {}).reference ?? null, meta);
  }
}