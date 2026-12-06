// Optional SMTP mail (Architecture §5, PRD §13). Without SMTP, features that
// need email degrade gracefully; message content is never logged.
import nodemailer, { type Transporter } from "nodemailer";
import { getConfig } from "./config";
import { logger } from "./logger";

let transporter: Transporter | null | undefined;

function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  const config = getConfig();
  if (!config.smtpEnabled) {
    transporter = null;
    return null;
  }
  transporter = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
  });
  return transporter;
}

export function isMailEnabled(): boolean {
  return getConfig().smtpEnabled;
}

export async function sendMail(message: { to: string; subject: string; text: string }): Promise<boolean> {
  const t = getTransporter();
  if (!t) {
    logger.warn({ kind: "mail.skipped" }, "SMTP is not configured; email not sent");
    return false;
  }
  try {
    await t.sendMail({ from: getConfig().SMTP_FROM, ...message });
    return true;
  } catch (error) {
    logger.error({ kind: "mail.failed", err: (error as Error).message }, "Email delivery failed");
    return false;
  }
}
