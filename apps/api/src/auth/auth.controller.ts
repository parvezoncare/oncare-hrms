import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { z } from "zod";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  mfaConfirmSchema,
  mfaLoginSchema,
  resetPasswordSchema,
  totpCodeSchema,
} from "@peopleos/validation";
import type { LoginResponse } from "@peopleos/shared-types";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { AllowPasswordChangePending, CurrentAuth, Meta, Public } from "../common/decorators";
import { parse } from "../common/zod";
import { ENV, loadEnv, type Env } from "../config/env";
import { Inject } from "@nestjs/common";
import { ACCESS_COOKIE, REFRESH_COOKIE, REFRESH_COOKIE_PATH } from "./auth.constants";
import { AuthService, type LoginOutcome } from "./auth.service";
import { PasswordResetService } from "./password-reset.service";
import { SessionService, type IssuedTokens } from "./session.service";

const loginLimit = { default: { limit: () => loadEnv().LOGIN_RATE_LIMIT_PER_MINUTE, ttl: 60_000 } };
const disableMfaSchema = z.object({ password: z.string().min(1).max(128), code: totpCodeSchema });

@Controller({ path: "auth", version: "1" })
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly passwordReset: PasswordResetService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ------------------------------------------------------------ sign in

  @Public()
  @Post("login")
  @HttpCode(200)
  @Throttle(loginLimit)
  async login(@Body() body: unknown, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<LoginResponse> {
    const outcome = await this.auth.login(parse(loginSchema, body), meta);
    return this.respond(outcome, res);
  }

  @Public()
  @Post("mfa/login")
  @HttpCode(200)
  @Throttle(loginLimit)
  async mfaLogin(@Body() body: unknown, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response): Promise<LoginResponse> {
    const input = parse(mfaLoginSchema.extend({ clientType: loginSchema.shape.clientType }), body);
    const outcome = await this.auth.loginWithMfa(input.mfaToken, input.code, input.clientType, meta);
    return this.respond(outcome, res);
  }

  @Public()
  @Post("refresh")
  @HttpCode(200)
  @Throttle(loginLimit)
  async refresh(@Req() req: Request, @Body() body: unknown, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    const fromBody = (body as { refreshToken?: unknown } | undefined)?.refreshToken;
    const fromCookie = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
    const presented = typeof fromBody === "string" && fromBody ? fromBody : fromCookie;
    if (!presented) throw AppError.unauthorized("INVALID_REFRESH_TOKEN", "Please sign in again");

    const usedCookie = !fromBody && !!fromCookie;
    if (usedCookie) {
      // Cookie-borne refresh is CSRF-sensitive too.
      if (req.headers["x-peopleos-client"] !== "web") throw AppError.forbidden("CSRF_REJECTED", "Missing client header");
    }
    const issued = await this.sessions.refresh(presented, meta);
    if (usedCookie) {
      this.setCookies(res, issued);
      return { status: "REFRESHED" };
    }
    return { status: "REFRESHED", accessToken: issued.accessToken, refreshToken: issued.refreshToken };
  }

  /** Always answers the same way, so it cannot be used to find out which emails are registered. */
  @Public()
  @Post("forgot-password")
  @HttpCode(202)
  @Throttle(loginLimit)
  async forgotPassword(@Body() body: unknown, @Meta() meta: RequestMeta) {
    await this.passwordReset.requestReset(parse(forgotPasswordSchema, body).email, meta);
    return { status: "ACCEPTED" };
  }

  @Public()
  @Post("reset-password")
  @HttpCode(204)
  @Throttle(loginLimit)
  async resetPassword(@Body() body: unknown, @Meta() meta: RequestMeta) {
    const input = parse(resetPasswordSchema, body);
    await this.passwordReset.reset(input.token, input.newPassword, meta);
  }

  @Post("logout")
  @HttpCode(204)
  @AllowPasswordChangePending()
  async logout(@CurrentAuth() auth: AuthContext, @Meta() meta: RequestMeta, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(auth, meta);
    this.clearCookies(res);
  }

  // ------------------------------------------------------------ profile

  @Get("me")
  @AllowPasswordChangePending()
  async me(@CurrentAuth() auth: AuthContext) {
    return this.auth.toDto(auth);
  }

  @Post("change-password")
  @HttpCode(204)
  @AllowPasswordChangePending()
  @Throttle(loginLimit)
  async changePassword(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    await this.auth.changePassword(auth, parse(changePasswordSchema, body), meta);
  }

  // ---------------------------------------------------------------- MFA

  @Post("mfa/setup")
  @HttpCode(200)
  mfaSetup(@CurrentAuth() auth: AuthContext) {
    return this.auth.beginMfaSetup(auth);
  }

  @Post("mfa/enable")
  @HttpCode(204)
  @Throttle(loginLimit)
  async mfaEnable(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    await this.auth.enableMfa(auth, parse(mfaConfirmSchema, body).code, meta);
  }

  @Post("mfa/disable")
  @HttpCode(204)
  @Throttle(loginLimit)
  async mfaDisable(@CurrentAuth() auth: AuthContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    const input = parse(disableMfaSchema, body);
    await this.auth.disableMfa(auth, input.password, input.code, meta);
  }

  // ----------------------------------------------------------- sessions

  @Get("sessions")
  async listSessions(@CurrentAuth() auth: AuthContext) {
    const items = await this.sessions.listActive(auth.userId);
    return { items: items.map((s) => ({ ...s, current: s.id === auth.sessionId })) };
  }

  @Delete("sessions/:id")
  @HttpCode(204)
  async revokeSession(@CurrentAuth() auth: AuthContext, @Param("id") id: string, @Meta() meta: RequestMeta) {
    parse(z.uuid(), id);
    await this.auth.revokeOwnSession(auth, id, meta);
  }

  @Post("sessions/revoke-others")
  @HttpCode(200)
  async revokeOthers(@CurrentAuth() auth: AuthContext, @Meta() meta: RequestMeta) {
    return { revoked: await this.auth.revokeOtherSessions(auth, meta) };
  }

  @Get("login-history")
  async loginHistory(@CurrentAuth() auth: AuthContext) {
    return { items: await this.auth.loginHistory(auth.userId) };
  }

  // ------------------------------------------------------------ helpers

  private respond(outcome: LoginOutcome, res: Response): LoginResponse {
    if (outcome.response.status !== "AUTHENTICATED" || !outcome.issued) return outcome.response;
    if (outcome.clientType === "MOBILE") {
      // Native clients keep tokens in secure storage and send them as Bearer credentials.
      return { ...outcome.response, accessToken: outcome.issued.accessToken, refreshToken: outcome.issued.refreshToken };
    }
    this.setCookies(res, outcome.issued);
    return outcome.response;
  }

  private setCookies(res: Response, issued: IssuedTokens): void {
    const secure = this.env.NODE_ENV === "production";
    res.cookie(ACCESS_COOKIE, issued.accessToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: this.env.ACCESS_TOKEN_TTL_SECONDS * 1000,
    });
    res.cookie(REFRESH_COOKIE, issued.refreshToken, {
      httpOnly: true,
      secure,
      sameSite: "strict",
      path: REFRESH_COOKIE_PATH,
      expires: issued.expiresAt,
    });
  }

  private clearCookies(res: Response): void {
    res.clearCookie(ACCESS_COOKIE, { path: "/" });
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
  }
}
