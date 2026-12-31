import type { MailMessage } from "./email.service";

/** Content-ID of the Oncare logo, attached to every message so it shows without any internet link. */
export const LOGO_CID = "oncare-logo";

const BRAND = { purple: "#7126D9", navy: "#1C1A4F", muted: "#55527A", subtle: "#7D7697", border: "#E7E0F4", soft: "#F3EEFF", page: "#F6F3FC" };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

interface LayoutInput {
  /** Short text shown in the inbox list next to the subject. */
  preheader: string;
  title: string;
  /** Paragraphs of trusted HTML (callers escape user values with esc()). */
  bodyHtml: string;
  button?: { label: string; url: string };
  /** Small highlighted box under the button, for example the expiry or a security note. */
  callout?: { tone: "info" | "warning"; html: string };
  footerNote: string;
}

function layout(p: LayoutInput): string {
  const callout = p.callout
    ? `<tr><td style="padding:0 32px 24px"><div style="background:${p.callout.tone === "warning" ? "#FFFAEB" : BRAND.soft};border-left:4px solid ${p.callout.tone === "warning" ? "#B54708" : BRAND.purple};border-radius:8px;padding:12px 16px;font-size:13px;line-height:1.55;color:${BRAND.navy}">${p.callout.html}</div></td></tr>`
    : "";
  const button = p.button
    ? `<tr><td style="padding:4px 32px 28px"><a href="${esc(p.button.url)}" style="display:inline-block;background:${BRAND.purple};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:14px 28px;border-radius:10px">${esc(p.button.label)}</a>
<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:${BRAND.subtle};word-break:break-all">Button not working? Copy this link into your browser:<br><a href="${esc(p.button.url)}" style="color:${BRAND.purple}">${esc(p.button.url)}</a></p></td></tr>`
    : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(p.title)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.page};font-family:'Lexend',Segoe UI,Arial,Helvetica,sans-serif;color:${BRAND.navy}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(p.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.page}"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid ${BRAND.border};border-radius:16px;overflow:hidden">
<tr><td style="height:6px;background:linear-gradient(90deg,#7126D9,#4A2CC4,#272F82);font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:28px 32px 8px"><img src="cid:${LOGO_CID}" width="150" alt="Oncare Cancer Care Centre" style="display:block;border:0;height:auto"></td></tr>
<tr><td style="padding:16px 32px 4px"><h1 style="margin:0;font-size:22px;line-height:1.3;font-weight:600;color:${BRAND.navy}">${esc(p.title)}</h1></td></tr>
<tr><td style="padding:8px 32px 20px;font-size:14.5px;line-height:1.65;color:${BRAND.muted}">${p.bodyHtml}</td></tr>
${button}
${callout}
<tr><td style="padding:18px 32px;background:${BRAND.page};border-top:1px solid ${BRAND.border};font-size:12px;line-height:1.6;color:${BRAND.subtle}">${esc(p.footerNote)}<br><strong style="color:${BRAND.muted}">Oncare Cancer Care Centre</strong> · HRMS · This is an automated message, please do not reply.</td></tr>
</table></td></tr></table></body></html>`;
}

const p = (html: string) => `<p style="margin:0 0 12px">${html}</p>`;

export function inviteEmail(x: { to: string; name: string; link: string; hours: number }): MailMessage {
  return {
    to: x.to,
    subject: "Welcome to Oncare HRMS: set your password",
    text: `Hello ${x.name},\n\nAn Oncare HRMS account has been created for you. Set your password here (the link works once and expires in ${x.hours} hours):\n${x.link}\n\nIf you were not expecting this, you can ignore this email.\n\nOncare Cancer Care Centre`,
    html: layout({
      preheader: "Your Oncare HRMS account is ready. Set your password to get started.",
      title: `Welcome, ${x.name.split(" ")[0]}`,
      bodyHtml: p(`An Oncare HRMS account has been created for you. Choose a password to sign in and see your details, attendance and more.`) + p(`Your sign-in email is <strong style="color:${BRAND.navy}">${esc(x.to)}</strong>.`),
      button: { label: "Set your password", url: x.link },
      callout: { tone: "info", html: `This link works <strong>once</strong> and expires in <strong>${x.hours} hours</strong>. We will never ask for your password by email.` },
      footerNote: "Not expecting this email? You can safely ignore it, nothing happens until the link is used.",
    }),
  };
}

export function resetEmail(x: { to: string; name: string; link: string; minutes: number }): MailMessage {
  return {
    to: x.to,
    subject: "Reset your Oncare HRMS password",
    text: `Hello ${x.name},\n\nUse this link to choose a new password (works once, expires in ${x.minutes} minutes):\n${x.link}\n\nIf you did not ask for this, ignore this email. Your password stays the same.\n\nOncare Cancer Care Centre`,
    html: layout({
      preheader: "Use this link to choose a new password.",
      title: "Reset your password",
      bodyHtml: p(`Hello ${esc(x.name)}, we received a request to reset the password for your Oncare HRMS account.`) + p("Choose a new password with the button below."),
      button: { label: "Choose a new password", url: x.link },
      callout: { tone: "warning", html: `The link works <strong>once</strong> and expires in <strong>${x.minutes} minutes</strong>. If you did not ask for this, ignore this email: your password stays the same.` },
      footerNote: "Someone may have typed your email by mistake. If this keeps happening, tell your HR administrator.",
    }),
  };
}

export function passwordChangedEmail(x: { to: string; name: string; when: string; how: "CHANGE" | "RESET" }): MailMessage {
  const how = x.how === "RESET" ? "reset using an email link" : "changed from your account settings";
  return {
    to: x.to,
    subject: "Your Oncare HRMS password was changed",
    text: `Hello ${x.name},\n\nYour Oncare HRMS password was ${how} on ${x.when}. You were signed out of other devices.\n\nIf this was not you, contact your HR administrator immediately.\n\nOncare Cancer Care Centre`,
    html: layout({
      preheader: "Your password was changed. If this was not you, contact HR now.",
      title: "Your password was changed",
      bodyHtml: p(`Hello ${esc(x.name)}, your Oncare HRMS password was ${esc(how)} on <strong style="color:${BRAND.navy}">${esc(x.when)}</strong>.`) + p("For your safety you were signed out of your other devices."),
      callout: { tone: "warning", html: "<strong>Was this not you?</strong> Contact your HR administrator immediately so your account can be secured." },
      footerNote: "You are receiving this because a security setting on your account changed.",
    }),
  };
}

export function testEmail(x: { to: string; sentBy: string }): MailMessage {
  return {
    to: x.to,
    subject: "Oncare HRMS email test",
    text: `This is a test email from Oncare HRMS, sent by ${x.sentBy}. If you can read it, email is set up correctly.\n\nOncare Cancer Care Centre`,
    html: layout({
      preheader: "If you can read this, email is working.",
      title: "Email is working",
      bodyHtml: p(`This is a test message from Oncare HRMS, sent by <strong style="color:${BRAND.navy}">${esc(x.sentBy)}</strong>.`) + p("Invitations and password reset emails will look like this one."),
      callout: { tone: "info", html: "No action needed. You can delete this email." },
      footerNote: "Sent from the email settings in Company profile.",
    }),
  };
}

/** A short "something needs your attention / has been decided" message with a button into the app. */
export function notificationEmail(x: { to: string; name: string; title: string; body: string; url: string; buttonLabel: string }): MailMessage {
  return {
    to: x.to,
    subject: x.title,
    text: `Hello ${x.name},\n\n${x.title}\n${x.body}\n\nOpen it here: ${x.url}\n\nOncare Cancer Care Centre`,
    html: layout({
      preheader: x.title,
      title: x.title,
      bodyHtml: p(`Hello ${esc(x.name.split(" ")[0] ?? x.name)},`) + p(esc(x.body)),
      button: { label: x.buttonLabel, url: x.url },
      footerNote: "You get this because of your role in approvals at Oncare. Open Oncare HRMS to see everything waiting for you.",
    }),
  };
}

export function joiningInviteEmail(x: { to: string; name: string; link: string; joiningDate: string; days: number }): MailMessage {
  return {
    to: x.to,
    subject: "Welcome to Oncare: please fill in your joining form",
    text: `Hello ${x.name},\n\nWelcome to Oncare Cancer Care Centre. Before you join on ${x.joiningDate}, please fill in your details and upload your documents (including the signed offer letter) here. The link is private to you and works for ${x.days} days:\n${x.link}\n\nOncare Cancer Care Centre`,
    html: layout({
      preheader: "Fill in your details and upload your documents before you join.",
      title: `Welcome, ${x.name.split(" ")[0]}`,
      bodyHtml: p(`We are happy to have you join Oncare on <strong style="color:${BRAND.navy}">${esc(x.joiningDate)}</strong>. Please fill in your details and upload your documents, including your <strong>signed offer letter</strong>. HR will check them before your first day.`),
      button: { label: "Fill in my joining form", url: x.link },
      callout: { tone: "info", html: `This link is private to you and works for <strong>${x.days} days</strong>. Please do not forward it.` },
      footerNote: "Not expecting this email? You can ignore it, nothing happens until the form is submitted.",
    }),
  };
}

export function joiningSendBackEmail(x: { to: string; name: string; link: string; note: string }): MailMessage {
  return {
    to: x.to,
    subject: "Oncare joining form: a few things need your attention",
    text: `Hello ${x.name},\n\nHR checked your joining form and needs you to fix a few things:\n${x.note}\n\nOpen your form here:\n${x.link}\n\nOncare Cancer Care Centre`,
    html: layout({
      preheader: "HR needs you to fix a few things on your joining form.",
      title: "Your joining form needs a few changes",
      bodyHtml: p(`HR checked your joining form and needs you to fix the following:`) + p(`<em style="color:${BRAND.navy}">${esc(x.note)}</em>`),
      button: { label: "Open my joining form", url: x.link },
      footerNote: "Please do not forward this link, it is private to you.",
    }),
  };
}