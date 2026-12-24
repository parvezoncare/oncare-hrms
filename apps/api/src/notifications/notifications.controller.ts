import { Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { idSchema, notificationListQuerySchema } from "@peopleos/validation";
import type { AuthContext } from "../common/auth-context";
import { CurrentAuth, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { NotificationsService } from "./notifications.service";

/** Everyone who is signed in has their own notifications; nobody can read anyone else's. */
@Controller({ path: "notifications", version: "1" })
export class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Get()
  @RequirePermission()
  list(@CurrentAuth() auth: AuthContext, @Query() q: unknown) {
    return this.svc.list(auth, parse(notificationListQuerySchema, q));
  }

  @Get("unread-count")
  @RequirePermission()
  unread(@CurrentAuth() auth: AuthContext) {
    return this.svc.unreadCount(auth);
  }

  @Post("read-all")
  @HttpCode(200)
  @RequirePermission()
  readAll(@CurrentAuth() auth: AuthContext) {
    return this.svc.markAllRead(auth);
  }

  @Post(":id/read")
  @HttpCode(200)
  @RequirePermission()
  read(@CurrentAuth() auth: AuthContext, @Param("id") id: string) {
    return this.svc.markRead(auth, parse(idSchema, id));
  }
}