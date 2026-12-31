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
  /** True only when an SMTP server accepted the message. */
  delivered: boolean;
  reason?: "SMTP_NOT_CONFIGURED" | "SEND_FAILED";
}

/**
 * Outgoing email through Nodemailer.
 *
 * - With `SMTP_HOST` set, messages go through that SMTP server.
 * - Without it nothing leaves the machine: in development the message is logged (so you can click
 *   the link), in tests it is captured in `outbox`. In production a missing SMTP config is
 *   reported by `delivered: false` so callers can tell the administrator.
 * Failures never throw into request handlers, and message bodies (which contain one-time links)
 * are never logged in production.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger("Email");
  private readonly transport: Transporter | null;
  /** Captured messages, populated only when NODE_ENV is "test". */
  readonly outbox: MailMessage[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    this.transport = EmailService.buildTransport(env);
  }

  /**
   * Gmail OAuth2 when the account and its refresh token are set (Nodemailer swaps the refresh token for
   * short-lived access tokens itself, so no password and no access token is stored). Otherwise a plain
   * SMTP server when SMTP_HOST is set. Otherwise nothing: messages are skipped, never an error.
   * A test run never builds a real transport, even if it loads the real .env.
   */
  private static buildTransport(env: Env): Transporter | null {
    if (env.NODE_ENV === "test") return null;
    const v = (s?: string) => (s ?? "").trim();
    const oauth = v(env.SMTP_USER) && v(env.GMAIL_CLIENT_ID) && v(env.GMAIL_CLIENT_SECRET) && v(env.GMAIL_REFRESH_TOKEN);
    if (env.EMAIL_PROVIDER !== "smtp" && oauth) {
      return nodemailer.createTransport({
        host: v(env.SMTP_HOST) || "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { type: "OAuth2", user: v(env.SMTP_USER), clientId: v(env.GMAIL_CLIENT_ID), clientSecret: v(env.GMAIL_CLIENT_SECRET), refreshToken: v(env.GMAIL_REFRESH_TOKEN) },
        pool: true,
        maxConnections: 3,
        // Fail fast when a host blocks SMTP, instead of hanging the request.
        connectionTimeout: 15_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
    }
    if (!env.SMTP_HOST) return null;
    return nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  /** True when an SMTP server is configured. Used by the settings screen, never to decide security. */
  get configured(): boolean {
    return this.transport !== null;
  }

  get from(): string {
    return this.env.EMAIL_FROM?.trim() || this.env.MAIL_FROM;
  }

  async send(msg: MailMessage): Promise<SendResult> {
    if (this.env.NODE_ENV === "test") this.outbox.push(msg);
    if (!this.transport) {
      if (this.env.NODE_ENV === "development") this.logger.warn(`SMTP not configured. Would send to ${msg.to}: ${msg.subject}\n${msg.text}`);
      return { delivered: false, reason: "SMTP_NOT_CONFIGURED" };
    }
    try {
      await this.transport.sendMail({ from: this.from, ...msg, attachments: [LOGO_ATTACHMENT] });
      return { delivered: true };
    } catch (err) {
      this.logger.error({ err, to: msg.to, subject: msg.subject }, "Email send failed");
      return { delivered: false, reason: "SEND_FAILED" };
    }
  }
}
