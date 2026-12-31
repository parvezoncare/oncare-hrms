import { Inject, Injectable, Logger } from "@nestjs/common";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { ENV, type Env } from "../config/env";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** The Oncare logo, embedded in every message (Content-ID) so it shows in any mail client. */
const LOGO_ATTACHMENT = { filename: "oncare-logo.png", path: path.resolve(__dirname, "../../assets/oncare-logo.png"), cid: "oncare-logo" };

export interface SendResult {
  /** True only when a mail server (or Gmail) accepted the message. */
  delivered: boolean;
  reason?: "SMTP_NOT_CONFIGURED" | "SEND_FAILED";
}

interface GmailAccount {
  account: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

/**
 * Outgoing email. Nodemailer builds every message; where it goes depends on the settings:
 *
 * - `EMAIL_PROVIDER=gmail` with the account and its OAuth2 client and refresh token: sent through the
 *   Gmail API over HTTPS (port 443, so it works on hosts that block SMTP). No password is stored and the
 *   short-lived access token is only kept in memory. The refresh token needs the `gmail.send` scope
 *   (or the full `https://mail.google.com/`).
 * - `SMTP_HOST` set: that SMTP server.
 * - Neither: nothing leaves the machine. In development the message is logged (so you can click the
 *   link), in tests it is captured in `outbox`. In production `delivered: false` lets callers tell the
 *   administrator.
 * Failures never throw into request handlers, and message bodies (which contain one-time links) are
 * never logged in production.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger("Email");
  private readonly transport: Transporter | null;
  private readonly gmail: GmailAccount | null;
  /** Builds the raw message for the Gmail API; nothing is sent by it. */
  private readonly composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });
  private accessToken: { value: string; expiresAt: number } | null = null;
  /** Captured messages, populated only when NODE_ENV is "test". */
  readonly outbox: MailMessage[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    this.gmail = EmailService.gmailAccount(env);
    this.transport = this.gmail ? null : EmailService.smtpTransport(env);
  }

  /** The Gmail account to send from, when everything it needs is set. A test run never uses a real one. */
  private static gmailAccount(env: Env): GmailAccount | null {
    if (env.NODE_ENV === "test" || env.EMAIL_PROVIDER === "smtp") return null;
    const v = (s?: string) => (s ?? "").trim();
    const account = v(env.GMAIL_FROM) || v(env.SMTP_USER);
    if (!account || !v(env.GMAIL_CLIENT_ID) || !v(env.GMAIL_CLIENT_SECRET) || !v(env.GMAIL_REFRESH_TOKEN)) return null;
    return { account, clientId: v(env.GMAIL_CLIENT_ID), clientSecret: v(env.GMAIL_CLIENT_SECRET), refreshToken: v(env.GMAIL_REFRESH_TOKEN) };
  }

  private static smtpTransport(env: Env): Transporter | null {
    if (env.NODE_ENV === "test" || !env.SMTP_HOST) return null;
    return nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      // Fail fast when a host blocks SMTP, instead of hanging the request.
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  /** True when mail can be sent. Used by the settings screen, never to decide security. */
  get configured(): boolean {
    return this.gmail !== null || this.transport !== null;
  }

  get from(): string {
    const explicit = this.env.EMAIL_FROM?.trim();
    if (explicit) return explicit;
    const account = this.env.GMAIL_FROM?.trim();
    if (account) return this.env.GMAIL_FROM_NAME?.trim() ? `"${this.env.GMAIL_FROM_NAME.trim().replace(/"/g, "")}" <${account}>` : account;
    return this.env.MAIL_FROM;
  }

  /** A short-lived access token for Gmail, from the refresh token. Cached until just before it expires. */
  private async token(g: GmailAccount, fresh = false): Promise<string> {
    if (!fresh && this.accessToken && this.accessToken.expiresAt > Date.now() + 60_000) return this.accessToken.value;
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: g.clientId, client_secret: g.clientSecret, refresh_token: g.refreshToken, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || !j.access_token) throw new Error(`Google refused the refresh token: ${j.error ?? res.status} ${j.error_description ?? ""}`.trim());
    this.accessToken = { value: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 3000) * 1000 };
    return j.access_token;
  }

  private async sendViaGmail(g: GmailAccount, msg: MailMessage): Promise<void> {
    const built = await this.composer.sendMail({ from: this.from, ...msg, attachments: [LOGO_ATTACHMENT] });
    const raw = (built as unknown as { message: Buffer }).message.toString("base64url");
    for (const fresh of [false, true]) {
      const res = await fetch(SEND_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${await this.token(g, fresh)}`, "content-type": "application/json" },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return;
      // An access token can be revoked early: one retry with a new one.
      if (res.status === 401 && !fresh) continue;
      const j = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(`Gmail API ${res.status}: ${j.error?.message ?? "no details"}`);
    }
  }

  async send(msg: MailMessage): Promise<SendResult> {
    if (this.env.NODE_ENV === "test") this.outbox.push(msg);
    if (!this.configured) {
      if (this.env.NODE_ENV === "development") this.logger.warn(`Email not configured. Would send to ${msg.to}: ${msg.subject}\n${msg.text}`);
      return { delivered: false, reason: "SMTP_NOT_CONFIGURED" };
    }
    try {
      if (this.gmail) await this.sendViaGmail(this.gmail, msg);
      else await this.transport!.sendMail({ from: this.from, ...msg, attachments: [LOGO_ATTACHMENT] });
      return { delivered: true };
    } catch (err) {
      this.logger.error({ err: err instanceof Error ? err.message : String(err), to: msg.to, subject: msg.subject }, "Email send failed");
      return { delivered: false, reason: "SEND_FAILED" };
    }
  }
}
