import nodemailer from "nodemailer";
import type { Logger } from "pino";
import type { Env } from "../config/env.js";

export type SendResult = "sent" | "skipped";

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<SendResult>;
}

/** SMTP mailer. Without SMTP settings it logs and reports "skipped" so nothing pretends to have been delivered. */
export function createMailer(env: Env, log: Logger): Mailer {
  if (!env.SMTP_HOST) {
    return {
      async send(to, subject) {
        log.warn({ subject }, "SMTP is not configured; e-mail not sent");
        void to;
        return "skipped";
      },
    };
  }
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT ?? 587,
    secure: (env.SMTP_PORT ?? 587) === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? "" } : undefined,
  });
  return {
    async send(to, subject, text) {
      await transport.sendMail({ from: env.EMAIL_FROM, to, subject, text });
      return "sent";
    },
  };
}
