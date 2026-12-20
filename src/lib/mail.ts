import "server-only";

import nodemailer from "nodemailer";
import { serverEnv } from "@/lib/env";

export type MailResult = { ok: true } | { ok: false; message: string };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function sendStaffInviteEmail({
  to,
  fullName,
  inviteUrl,
}: {
  to: string;
  fullName: string;
  inviteUrl: string;
}): Promise<MailResult> {
  const host = serverEnv.smtpHost;
  const user = serverEnv.smtpUser;
  const pass = serverEnv.smtpPass;
  const from = serverEnv.smtpFrom || user;

  if (!host || !user || !pass || !from) {
    return {
      ok: false,
      message:
        "Email is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM.",
    };
  }

  const port = serverEnv.smtpPort;
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  const greeting = fullName ? `Hi ${fullName},` : "Hi,";
  const text = [
    greeting,
    "",
    "You have been invited to Shoppinher staff.",
    "Set your password using this link:",
    inviteUrl,
    "",
    "This link expires in 7 days.",
  ].join("\n");

  const html = `
    <p>${escapeHtml(greeting)}</p>
    <p>You have been invited to Shoppinher staff.</p>
    <p><a href="${escapeHtml(inviteUrl)}">Set your password</a></p>
    <p>This link expires in 7 days.</p>
  `.trim();

  try {
    await transporter.sendMail({
      from,
      to,
      subject: "You're invited to Shoppinher staff",
      text,
      html,
    });
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      message: `Could not send the invite email: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    };
  }
}
