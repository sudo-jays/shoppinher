import "server-only";

import nodemailer from "nodemailer";

import { query, withTransaction } from "@/lib/db/server";
import { renderSubject, renderTemplate, type TemplatePayload } from "@/lib/domain/email";
import { serverEnv } from "@/lib/env";

export interface OutboxRow {
  id: string;
  to_email: string;
  template: string;
  payload: TemplatePayload;
  attempts: number;
  order_id: string | null;
}

export interface ProcessEmailResult {
  configured: boolean;
  processed: number;
  sent: number;
  failed: number;
  pending: number;
  errors: string[];
}

async function pendingCount(): Promise<number> {
  const result = await query<{ count: string }>(
    `select count(*)::text as count from public.email_outbox
      where status = 'queued' and attempts < 6`,
  );
  return Number(result.rows[0]?.count ?? 0);
}

function buildContext(payload: TemplatePayload): TemplatePayload {
  const context: TemplatePayload = { ...payload };
  const token = typeof payload.tracking_token === "string" ? payload.tracking_token : "";
  if (token && !context.tracking_url) {
    context.tracking_url = serverEnv.trackerUrlForToken(token);
  }
  if (!context.site_url) context.site_url = serverEnv.siteUrl.replace(/\/$/, "");
  return context;
}

/**
 * Send up to `limit` queued outbox rows. When SMTP is not configured the
 * queue is left untouched and reported as skipped (never faked as sent).
 */
export async function processEmailOutbox(limit = 20): Promise<ProcessEmailResult> {
  const pendingBefore = await pendingCount();
  if (!serverEnv.smtpConfigured) {
    return {
      configured: false,
      processed: 0,
      sent: 0,
      failed: 0,
      pending: pendingBefore,
      errors: ["SMTP is not configured (SMTP_HOST/SMTP_USER/SMTP_PASS)."],
    };
  }

  const transporter = nodemailer.createTransport({
    host: serverEnv.smtpHost,
    port: serverEnv.smtpPort,
    secure: serverEnv.smtpPort === 465,
    auth: { user: serverEnv.smtpUser, pass: serverEnv.smtpPass },
  });

  let processed = 0;
  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  try {
    await withTransaction(async (client) => {
      const rows = await client.query<OutboxRow>(
        `select id, to_email, template, payload, attempts, order_id
           from public.email_outbox
          where status = 'queued' and attempts < 6
          order by created_at
          limit $1
          for update skip locked`,
        [limit],
      );

      for (const row of rows.rows) {
        processed += 1;
        try {
          const templateResult = await client.query<{
            subject: string;
            body: string;
            is_active: boolean;
          }>(
            `select subject, body, is_active from public.email_templates where key = $1`,
            [row.template],
          );
          const template = templateResult.rows[0];
          if (!template || !template.is_active) {
            throw new Error(`Email template "${row.template}" is missing or inactive.`);
          }
          const context = buildContext(row.payload ?? {});
          const subject = renderSubject(template.subject, context);
          const text = renderTemplate(template.body, context);
          await transporter.sendMail({
            from: serverEnv.smtpFrom,
            to: row.to_email,
            subject,
            text,
          });
          await client.query(
            `update public.email_outbox
                set status = 'sent', attempts = attempts + 1, sent_at = now(),
                    last_error = null, smtp_account = $2
              where id = $1`,
            [row.id, serverEnv.smtpUser],
          );
          sent += 1;
        } catch (error) {
          const message =
            error instanceof Error ? error.message.slice(0, 500) : "Could not send email.";
          const attempts = row.attempts + 1;
          await client.query(
            `update public.email_outbox
                set status = $2, attempts = $3, last_error = $4, smtp_account = $5
              where id = $1`,
            [row.id, attempts >= 6 ? "failed" : "queued", attempts, message, serverEnv.smtpUser],
          );
          failed += 1;
          errors.push(message);
        }
      }
    });
  } finally {
    transporter.close();
  }

  const pending = await pendingCount();
  return { configured: true, processed, sent, failed, pending, errors };
}
