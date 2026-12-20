import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env, IS_PRODUCTION } from "./env";
import { postToWesend, WESEND_EMAIL_URL } from "./wesend";
import { t } from "./copy";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * EMAIL DELIVERY
 *
 * One seam, like `sendSms` in src/lib/sms.ts, and for one message: the
 * password-reset code. Two ways out, and the environment picks:
 *
 *   - WeSend, by default: the same SMS_API_KEY that sends the texts, 10₮ an
 *     email, from WeSend's shared address under the house's name.
 *   - SMTP, when SMTP_HOST is set: Gmail with an app password, Zoho, or the
 *     SMTP endpoint of Resend, SendGrid or Mailgun. Setting it is how email
 *     comes off WeSend, so it wins over the key.
 *
 * In development, with neither, the message goes to the server log, the same
 * way an SMS code does. In production that branch throws instead, so a
 * missing configuration cannot pass for a delivered message.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * The provider would not take the message.
 *
 * Its own class for the same reason as `SmsDeliveryError`: a caller can tell
 * "we could not send it" — worth alerting on — apart from a bug in the code
 * around it.
 */
export class EmailDeliveryError extends Error {
  constructor(cause: unknown) {
    super("Email delivery failed", { cause });
    this.name = "EmailDeliveryError";
  }
}

/*
 * One transport per process, created on first use. Not at module load: the
 * build imports this module too, and has no SMTP settings.
 */
let transporter: Transporter | null = null;

function transport(host: string): Transporter {
  transporter ??= nodemailer.createTransport({
    host,
    port: env.smtpPort,
    // 465 is implicit TLS; anything else starts plain and upgrades (STARTTLS).
    secure: env.smtpPort === 465,
    // Some relays take no login (a local Postfix); most do.
    ...(env.smtpUser
      ? { auth: { user: env.smtpUser, pass: env.smtpPass ?? "" } }
      : {}),
    /*
     * A server that hangs must not hold a Server Function open indefinitely —
     * the same reasoning as the SMS gateway's 10-second abort.
     */
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transporter;
}

export async function sendEmail(
  to: string,
  subject: string,
  text: string,
): Promise<void> {
  /* The body is never logged — it carries the code. Only a failure's reason. */
  const host = env.smtpHost;
  if (host) {
    await transport(host).sendMail({
      from: env.smtpFrom ?? undefined,
      to,
      subject,
      text,
    });
    return;
  }

  const key = env.wesendApiKey;
  if (key) {
    /*
     * No From address: WeSend sends from its own domain (one of the house's
     * own is a paid add-on), so `from_name` is the part a reader goes by.
     */
    await postToWesend(WESEND_EMAIL_URL, key, {
      to,
      subject,
      text,
      from_name: t.brand.name,
    });
    return;
  }

  if (IS_PRODUCTION) throw new Error("Email not configured");
  console.info(
    `\n[email:dev] → ${to}\n[email:dev] ${subject}\n[email:dev] ${text}\n`,
  );
}
