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
    this.transport = env.SMTP_HOST
      ? nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          secure: env.SMTP_SECURE,
          auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
        })
      : null;
  }

  /** True when an SMTP server is configured. Used by the settings screen, never to decide security. */
  get configured(): boolean {
    return this.transport !== null;
  }

  get from(): string {
    return this.env.MAIL_FROM;
  }

  async send(msg: MailMessage): Promise<SendResult> {
    if (this.env.NODE_ENV === "test") this.outbox.push(msg);
    if (!this.transport) {
      if (this.env.NODE_ENV === "development") this.logger.warn(`SMTP not configured. Would send to ${msg.to}: ${msg.subject}\n${msg.text}`);
      return { delivered: false, reason: "SMTP_NOT_CONFIGURED" };
    }
    try {
      await this.transport.sendMail({ from: this.env.MAIL_FROM, ...msg, attachments: [LOGO_ATTACHMENT] });
      return { delivered: true };
    } catch (err) {
      this.logger.error({ err, to: msg.to, subject: msg.subject }, "Email send failed");
      return { delivered: false, reason: "SEND_FAILED" };
    }
  }
}
