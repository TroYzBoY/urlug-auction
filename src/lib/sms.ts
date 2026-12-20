import "server-only";
import { randomInt } from "node:crypto";
import { env, IS_PRODUCTION } from "./env";
import { query, queryOne } from "./db";
import { hashToken, tokensMatch } from "./password";
import { EmailDeliveryError, sendEmail } from "./email";
import { postToWesend } from "./wesend";
import { t } from "./copy";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * ONE-TIME CODES
 *
 * Phone verification (by SMS) and password reset (by SMS or by email, as the
 * bidder chooses). Codes are hashed like passwords, are single-use, expire in
 * ten minutes, and die after five wrong guesses.
 *
 * Both kinds live in `otp_codes`, keyed by the account's phone number. A reset
 * code is keyed by phone even when it travels by email: the phone is the
 * account's identity, and keeping one table means one attempt counter and one
 * expiry rule for both, rather than a second copy to drift.
 *
 * The attempt counter is the important one. Six digits is a million
 * possibilities, which sounds ample until you notice that a rate limit of ten
 * per fifteen minutes still permits a few thousand guesses a day against a code
 * that would otherwise live until it expired. Five strikes and the code is gone
 * regardless.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const CODE_TTL_MIN = 10;
const MAX_ATTEMPTS = 5;

/**
 * Whether to skip phone verification altogether.
 *
 * On a machine with no SMS provider the code only ever appears in the server
 * log, and copying it out on every sign-up is friction unrelated to whatever is
 * being worked on. This turns the step off.
 *
 * Three gates, because what it switches off is a real control rather than a
 * cosmetic one — `placeBid` refuses an unverified account, on the grounds that
 * a bidder who cannot be reached cannot be handed a lot:
 *
 *   1. DEV_SKIP_OTP must be exactly "1"; unset is off.
 *   2. NODE_ENV must not be production, checked here.
 *   3. assertRuntimeEnv() refuses to boot a production server that has the
 *      flag set at all, so gate 2 cannot be the only thing standing between a
 *      misplaced env file and unverified accounts.
 *
 * It never applies to a password reset. Handing out a session is one thing on a
 * developer's machine; skipping the proof of ownership that guards changing
 * somebody's password is a different shape of hole, and no more convenient.
 */
export function otpBypassed(): boolean {
  /*
   * Two switches, and they are not the same switch.
   *
   *   DEV_SKIP_OTP             — development only, and the boot assertion
   *                              refuses a production server that carries it.
   *   ALLOW_UNVERIFIED_SIGNUP  — works in production, on purpose, as a stopgap
   *                              while an SMS gateway is being connected. Boots
   *                              with a banner. See src/lib/env.ts.
   *
   * Neither ever applies to a password reset — see the note above.
   */
  return (!IS_PRODUCTION && env.devSkipOtp) || env.allowUnverifiedSignup;
}

export type OtpPurpose = "verify" | "reset";

/** `randomInt`, not `Math.random` — this value guards an account. */
function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * Stores a fresh code and returns it for delivery. Any previous unconsumed code
 * for the same phone and purpose is expired first, so "resend" cannot leave two
 * valid codes.
 */
async function storeCode(phone: string, purpose: OtpPurpose): Promise<string> {
  const code = newCode();

  await query(
    `UPDATE otp_codes SET consumed_at = now()
      WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL`,
    [phone, purpose],
  );

  await query(
    `INSERT INTO otp_codes (phone, purpose, code_hash, expires_at)
     VALUES ($1, $2, $3, now() + ($4 || ' minutes')::interval)`,
    [phone, purpose, hashToken(code), String(CODE_TTL_MIN)],
  );

  return code;
}

/**
 * Issues a phone-verification code and texts it.
 *
 * Verification only. A password-reset code is `issueResetCode`.
 */
export async function issueCode(phone: string): Promise<void> {
  const code = await storeCode(phone, "verify");

  /*
   * A gateway failure is turned into a NAMED error rather than left to
   * propagate as whatever the fetch threw.
   *
   * The code row above is already written, deliberately — the bidder may still
   * receive a message from a retry, and an orphaned row expires by itself. What
   * must not happen is the raw throw reaching the Server Function, which is how
   * a registration ends at Next's "A server error occurred" page: no
   * explanation, no retry affordance, and a bidder who reasonably concludes the
   * whole site is broken. Callers catch this and say what actually went wrong.
   */
  try {
    await sendSms(
      phone,
      `${t.brand.name} баталгаажуулах код: ${code}. ${CODE_TTL_MIN} минутын дотор хүчинтэй.`,
    );
  } catch (cause) {
    /* The message is never logged — it carries the code. Only the reason. */
    throw new SmsDeliveryError(cause);
  }
}

/**
 * Where a reset code goes: texted to the account's number, or emailed to the
 * address on it.
 */
export type ResetDelivery =
  { channel: "sms" } | { channel: "email"; email: string };

/**
 * Issues a password-reset code and sends it the way the bidder chose.
 *
 * `phone` keys the stored code (see the note at the top) and is where a text
 * goes; an email goes to `delivery.email`, which must be the address on the
 * account — the caller looked the account up by it. Throws `SmsDeliveryError`
 * or `EmailDeliveryError` when the provider refuses, for the caller to log
 * and swallow.
 */
export async function issueResetCode(
  phone: string,
  delivery: ResetDelivery,
): Promise<void> {
  const code = await storeCode(phone, "reset");

  /* The message carries the code, so only the reason travels in the error. */
  if (delivery.channel === "sms") {
    try {
      // One SMS part: under the 65 Cyrillic characters a part holds.
      await sendSms(
        phone,
        t.auth.resetSmsBody(t.brand.name, code, CODE_TTL_MIN),
      );
    } catch (cause) {
      throw new SmsDeliveryError(cause);
    }
    return;
  }

  try {
    await sendEmail(
      delivery.email,
      `${t.brand.name} — ${t.auth.resetEmailSubject}`,
      t.auth.resetEmailBody(t.brand.name, code, CODE_TTL_MIN),
    );
  } catch (cause) {
    throw new EmailDeliveryError(cause);
  }
}

/**
 * The gateway would not take the message.
 *
 * Its own class so a caller can tell "we could not send the code" — worth
 * showing the user and worth alerting on — apart from a bug in the code path
 * around it, which is not.
 */
export class SmsDeliveryError extends Error {
  constructor(cause: unknown) {
    super("SMS delivery failed", { cause });
    this.name = "SmsDeliveryError";
  }
}

export type OtpResult = "ok" | "invalid" | "expired" | "exhausted";

/**
 * Checks a code and consumes it on success.
 *
 * A wrong guess increments `attempts` on the stored row — the counter lives
 * with the code rather than in the rate limiter so that it survives across
 * limiter windows and cannot be reset by waiting.
 */
export async function verifyCode(
  phone: string,
  purpose: OtpPurpose,
  code: string,
): Promise<OtpResult> {
  return matchCode(phone, purpose, code, true);
}

/**
 * Checks a code WITHOUT consuming it — the password reset's middle step, which
 * confirms the code before asking for a new password. The step after redeems
 * the same code with `verifyCode`, so nothing is changed on the strength of
 * this check alone. A wrong guess here costs an attempt exactly as it would
 * there: one counter, whichever door it is tried at.
 */
export async function checkCode(
  phone: string,
  purpose: OtpPurpose,
  code: string,
): Promise<OtpResult> {
  return matchCode(phone, purpose, code, false);
}

async function matchCode(
  phone: string,
  purpose: OtpPurpose,
  code: string,
  consume: boolean,
): Promise<OtpResult> {
  const row = await queryOne<{
    id: number;
    code_hash: string;
    attempts: number;
    expired: boolean;
  }>(
    `
    SELECT id, code_hash, attempts, (expires_at <= now()) AS expired
      FROM otp_codes
     WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1
    `,
    [phone, purpose],
  );

  if (!row) return "invalid";
  if (row.expired) return "expired";
  if (row.attempts >= MAX_ATTEMPTS) return "exhausted";

  if (!tokensMatch(row.code_hash, hashToken(code))) {
    await query("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1", [
      row.id,
    ]);
    return row.attempts + 1 >= MAX_ATTEMPTS ? "exhausted" : "invalid";
  }

  if (consume) {
    await query("UPDATE otp_codes SET consumed_at = now() WHERE id = $1", [
      row.id,
    ]);
  }
  return "ok";
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * SMS DELIVERY — WeSend (https://wesend.mn/docs/sms)
 *
 *   POST https://api.wesend.mn/v1/sms
 *   Authorization: Bearer <SMS_API_KEY>
 *   { "to": "99112233", "text": "..." }
 *
 * `to` is the 8-digit number exactly as an account stores it. There is no
 * sender field: WeSend sends from its own number. A part is 80₮; Cyrillic
 * fits 65 characters a part, Latin 155, and four parts is the most it takes.
 *
 * One seam, one provider to swap: a different gateway changes this function
 * and nothing else in the codebase.
 *
 * In development, with no key configured, the code goes to the server log.
 * Production without a key is a boot failure (see env.ts), so this branch
 * cannot silently swallow a real user's code.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function sendDirect(to: string, text: string): Promise<void> {
  return sendSms(to, text);
}

async function sendSms(to: string, text: string): Promise<void> {
  const key = env.wesendApiKey;
  if (!key) {
    if (IS_PRODUCTION) throw new Error("SMS provider not configured");
    console.info(`\n[sms:dev] → ${to}\n[sms:dev] ${text}\n`);
    return;
  }

  await postToWesend(env.smsApiUrl, key, { to, text });
}

/** Old codes carry no value and are swept hourly with everything else. */
export async function sweepCodes(): Promise<void> {
  await query(
    "DELETE FROM otp_codes WHERE created_at < now() - interval '7 days'",
  );
}
