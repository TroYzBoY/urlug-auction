"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { REGISTRATION_CONSENTS, TERMS_VERSION } from "@/lib/legal";
import { LIMITS, consume } from "@/lib/rate-limit";
import { recordDetached } from "@/lib/audit";
import { reportError } from "@/lib/observability";
import { t } from "@/lib/copy";
import { fakeVerifyDelay, hashPassword, verifyPassword } from "@/lib/password";
import {
  clientIpFrom,
  createSession,
  destroySession,
  revokeAllSessions,
} from "@/lib/session";
import {
  SmsDeliveryError,
  checkCode,
  issueCode,
  issueResetCode,
  otpBypassed,
  verifyCode,
  type OtpResult,
  type ResetDelivery,
} from "@/lib/sms";
import { EmailDeliveryError } from "@/lib/email";
import {
  createUser,
  findByEmail,
  findByPhone,
  markPhoneVerified,
  setPassword,
} from "@/lib/repo/users";
import {
  firstError,
  loginSchema,
  otpSchema,
  registerSchema,
  resetCodeSchema,
  resetPasswordSchema,
  resetTargetSchema,
  type ResetTarget,
} from "@/lib/validation";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * AUTHENTICATION
 *
 * Phone number and password, with an SMS code proving the number is real. A
 * bidder who cannot be reached cannot be handed a lot, so verification is not
 * an optional extra here — `placeBid` refuses an unverified account.
 *
 * A forgotten password is recovered by SMS or by email, as the bidder chooses:
 * the reset code goes to the number or the address on the account.
 *
 * ── On not saying which half was wrong ───────────────────────────────────────
 *
 * Every failure below returns one message: "Утасны дугаар эсвэл нууц үг буруу
 * байна." Distinguishing them turns the login form into a directory of who
 * banks here. The same reasoning runs through `requestReset`, which reports
 * success for addresses that do not exist.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type AuthState =
  | { status: "idle" }
  | { status: "error"; message: string }
  /** Registered, or logged in unverified: the form switches to the SMS code step. */
  | { status: "code-sent"; phone: string }
  /** Reset requested: the form switches to the code step. */
  | { status: "reset-sent"; target: ResetTarget }
  /** The reset code checks out: the form asks for the new password. */
  | { status: "reset-verified"; target: ResetTarget; code: string }
  | { status: "ok" };

const GENERIC_LOGIN_ERROR = "Утасны дугаар эсвэл нууц үг буруу байна.";

/**
 * Sends a code, and turns a gateway failure into something the form can show.
 *
 * ⚠ Every `issueCode` call goes through here. A raw throw from the gateway
 * reaches the client as Next's "A server error occurred" page — which tells a
 * bidder nothing, offers no retry, and looks like the whole site is down when
 * in fact one upstream is. It also happens at the single worst moment: the
 * first thing anybody does on the site.
 *
 * The failure is logged so it can be alerted on. A gateway that is refusing
 * messages is an outage — every new bidder is locked out for its duration —
 * and it is invisible from the outside, because the pages all still render.
 */
async function sendCode(phone: string): Promise<AuthState | null> {
  try {
    await issueCode(phone);
    return null;
  } catch (err) {
    if (!(err instanceof SmsDeliveryError)) throw err;
    reportError(err, { event: "otp.delivery_failed", purpose: "verify" });
    return { status: "error", message: t.auth.codeUndelivered };
  }
}

async function context() {
  const h = await headers();
  return {
    ip: clientIpFrom(h),
    userAgent: h.get("user-agent")?.slice(0, 500) ?? null,
  };
}

/* ── Register ────────────────────────────────────────────────────────────── */

export async function register(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const parsed = registerSchema.safeParse({
    familyName: formData.get("familyName"),
    name: formData.get("name"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    password: formData.get("password"),
    passwordConfirm: formData.get("passwordConfirm"),
    dateOfBirth: formData.get("dateOfBirth"),
    terms: formData.get("terms") === "on",
  });
  if (!parsed.success) {
    return { status: "error", message: firstError(parsed.error) };
  }

  const { ip, userAgent } = await context();

  const limited = await consume(`register:${ip ?? "unknown"}`, LIMITS.register);
  if (!limited.ok) {
    return {
      status: "error",
      message: `Хэт олон оролдлого. ${limited.retryAfterSec} секундын дараа дахин оролдоно уу.`,
    };
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const created = await createUser({
    familyName: parsed.data.familyName,
    name: parsed.data.name,
    phone: parsed.data.phone,
    email: parsed.data.email,
    passwordHash,
    dateOfBirth: parsed.data.dateOfBirth,
    termsVersion: TERMS_VERSION,
    consents: REGISTRATION_CONSENTS,
    ip,
    userAgent,
  });

  if (!created.ok) {
    /*
     * The number — or the email — is already registered. Reported as if it
     * were not, and no code is sent: a distinct message here would confirm
     * membership to anyone who types a number or an address in.
     */
    recordDetached({
      action: "user.register_duplicate",
      detail: { phone: parsed.data.phone, reason: created.reason },
      ip,
      userAgent,
    });
    return { status: "code-sent", phone: parsed.data.phone };
  }

  /*
   * Development only — see otpBypassed() in src/lib/sms.ts.
   *
   * Where this sits matters more than what it does. It is BELOW the duplicate
   * branch above, which has already returned. Bypassing there would hand out a
   * session for an existing account on nothing but its phone number: the one
   * path through this function where no password is ever checked.
   */
  if (otpBypassed()) {
    await markPhoneVerified(parsed.data.phone);
    await createSession(created.userId);
    recordDetached({
      actorUserId: created.userId,
      action: "user.verified",
      detail: { via: "DEV_SKIP_OTP" },
      ip,
      userAgent,
    });
    redirect("/lots");
  }

  const undelivered = await sendCode(parsed.data.phone);
  if (undelivered) return undelivered;
  return { status: "code-sent", phone: parsed.data.phone };
}

/* ── Verify the phone ────────────────────────────────────────────────────── */

export async function verifyPhone(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const parsed = otpSchema.safeParse({
    phone: formData.get("phone"),
    code: formData.get("code"),
  });
  if (!parsed.success) {
    return { status: "error", message: firstError(parsed.error) };
  }

  const { ip, userAgent } = await context();
  const limited = await consume(
    `otp-verify:${parsed.data.phone}`,
    LIMITS.otpVerify,
  );
  if (!limited.ok) {
    return { status: "error", message: "Хэт олон оролдлого. Түр хүлээнэ үү." };
  }

  const result = await verifyCode(
    parsed.data.phone,
    "verify",
    parsed.data.code,
  );
  if (result !== "ok") {
    recordDetached({
      action: "otp.verify_failed",
      detail: { result },
      ip,
      userAgent,
    });
    return {
      status: "error",
      message:
        result === "expired"
          ? "Кодын хугацаа дууссан. Дахин илгээнэ үү."
          : result === "exhausted"
            ? "Хэт олон удаа буруу оруулсан. Шинэ код авна уу."
            : "Код буруу байна.",
    };
  }

  await markPhoneVerified(parsed.data.phone);

  const user = await findByPhone(parsed.data.phone);
  if (!user || user.status !== "active") {
    return { status: "error", message: GENERIC_LOGIN_ERROR };
  }

  await createSession(user.id);
  recordDetached({
    actorUserId: user.id,
    action: "user.verified",
    ip,
    userAgent,
  });
  redirect("/lots");
}

export async function resendCode(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const phone = String(formData.get("phone") ?? "");
  const parsed = otpSchema.shape.phone.safeParse(phone);
  if (!parsed.success) {
    return { status: "error", message: "Утасны дугаар буруу байна." };
  }

  const limited = await consume(`otp-send:${parsed.data}`, LIMITS.otpSend);
  if (!limited.ok) {
    return {
      status: "error",
      message: `Дахин илгээхийн тулд ${Math.ceil(limited.retryAfterSec / 60)} минут хүлээнэ үү.`,
    };
  }

  const undelivered = await sendCode(parsed.data);
  if (undelivered) return undelivered;
  return { status: "code-sent", phone: parsed.data };
}

/* ── Log in ──────────────────────────────────────────────────────────────── */

export async function login(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const parsed = loginSchema.safeParse({
    phone: formData.get("phone"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { status: "error", message: GENERIC_LOGIN_ERROR };
  }

  const { ip, userAgent } = await context();

  /*
   * Limited by number AND by IP. By number alone, an attacker spreads across
   * many accounts from one host; by IP alone, they distribute and the per-
   * account guess rate stays high. Neither is sufficient on its own.
   */
  const [byPhone, byIp] = await Promise.all([
    consume(`login:phone:${parsed.data.phone}`, LIMITS.login),
    consume(`login:ip:${ip ?? "unknown"}`, LIMITS.login),
  ]);
  if (!byPhone.ok || !byIp.ok) {
    return {
      status: "error",
      message: `Хэт олон оролдлого. ${Math.ceil(byPhone.retryAfterSec / 60)} минутын дараа дахин оролдоно уу.`,
    };
  }

  const user = await findByPhone(parsed.data.phone);
  if (!user) {
    // Spend the time a real verify would, so the response time does not
    // distinguish "no such account" from "wrong password".
    await fakeVerifyDelay();
    return { status: "error", message: GENERIC_LOGIN_ERROR };
  }

  const valid = await verifyPassword(user.password_hash, parsed.data.password);
  if (!valid || user.status !== "active") {
    recordDetached({
      actorUserId: user.id,
      action: "user.login_failed",
      detail: { reason: valid ? user.status : "bad-password" },
      ip,
      userAgent,
    });
    return { status: "error", message: GENERIC_LOGIN_ERROR };
  }

  if (!user.phone_verified_at && !otpBypassed()) {
    // Correct credentials, unverified number: send a fresh code rather than
    // stranding them at a form they cannot get past.
    const undelivered = await sendCode(user.phone);
    if (undelivered) return undelivered;
    return { status: "code-sent", phone: user.phone };
  }
  /*
   * Safe to fall through with the bypass on: the password was verified above,
   * so this is not a way in, only a way past the second factor.
   */
  if (!user.phone_verified_at) await markPhoneVerified(user.phone);

  await createSession(user.id, formData.get("remember") === "on");
  recordDetached({
    actorUserId: user.id,
    action: "user.login",
    ip,
    userAgent,
  });

  const redirectTo = String(formData.get("redirect") ?? "");
  /*
   * Only same-origin relative paths. Reflecting an arbitrary `redirect` into a
   * post-login navigation is an open redirect: a link to our own login page
   * that lands on someone else's, with our domain in the address bar right up
   * until it does.
   */
  redirect(
    redirectTo.startsWith("/") && !redirectTo.startsWith("//")
      ? redirectTo
      : "/lots",
  );
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/");
}

/* ── Password reset ──────────────────────────────────────────────────────── */

/*
 * Three steps, by SMS or by email as the bidder chooses:
 *
 *   1. requestReset    — a number or an address; the code goes to it if, and
 *                        only if, an active account has it.
 *   2. checkResetCode  — the code, confirmed WITHOUT being used up, so a wrong
 *                        one is caught before a new password is typed.
 *   3. completeReset   — the same code again, consumed here, and the new
 *                        password twice. Nothing changes on step 2's say-so.
 *
 * Every step answers a missing account exactly as it answers a wrong code: the
 * form must not become a way to ask whether a number or an address banks here.
 */

const TOO_MANY = "Хэт олон оролдлого. Түр хүлээнэ үү.";

function resetTargetFrom(formData: FormData) {
  return resetTargetSchema.safeParse({
    channel: formData.get("channel"),
    phone: formData.get("phone"),
    email: formData.get("email"),
  });
}

/** One rate-limit key per number or address, whichever the reset names. */
function targetKey(target: ResetTarget): string {
  return target.channel === "sms"
    ? `sms:${target.phone}`
    : `email:${target.email}`;
}

/** The active account a reset names, or null — callers must not say which. */
async function resetAccount(target: ResetTarget) {
  const user =
    target.channel === "sms"
      ? await findByPhone(target.phone)
      : await findByEmail(target.email);
  return user && user.status === "active" ? user : null;
}

function codeFailure(result: Exclude<OtpResult, "ok">): string {
  return result === "expired"
    ? "Кодын хугацаа дууссан. Шинэ код авна уу."
    : result === "exhausted"
      ? "Хэт олон удаа буруу оруулсан. Шинэ код авна уу."
      : "Код буруу байна.";
}

export async function requestReset(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const parsed = resetTargetFrom(formData);
  if (!parsed.success) {
    return { status: "error", message: firstError(parsed.error) };
  }
  const target = parsed.data;

  /*
   * By number or address AND by IP. By target alone, one host can message
   * every number on a list; by IP alone, a distributed sender can bury one
   * inbox. The IP budget is wider because Mongolian mobile carriers put many
   * people behind one address. A text costs money, so a number gets the SMS
   * budget; an inbox gets the email one.
   */
  const { ip } = await context();
  const [byTarget, byIp] = await Promise.all([
    consume(
      `reset:${targetKey(target)}`,
      target.channel === "sms" ? LIMITS.otpSend : LIMITS.passwordReset,
    ),
    consume(`reset:ip:${ip ?? "unknown"}`, LIMITS.passwordResetIp),
  ]);
  if (!byTarget.ok || !byIp.ok) {
    return { status: "error", message: TOO_MANY };
  }

  const user = await resetAccount(target);
  const delivery: ResetDelivery | null = !user
    ? null
    : target.channel === "sms"
      ? { channel: "sms" }
      : user.email
        ? { channel: "email", email: user.email }
        : null;

  if (user && delivery) {
    const { phone } = user;
    /*
     * Sent AFTER the response, not before it. Talking to the provider takes a
     * second or more, and a reply that came back that much slower for numbers
     * and addresses that exist would be the very membership oracle the
     * identical answer below exists to deny. `after` keeps the function alive
     * until the message is handed over (waitUntil on Vercel).
     *
     * A delivery failure is logged and swallowed for the same reason: telling
     * the visitor "we could not reach that number" says the number is ours.
     */
    after(async () => {
      try {
        await issueResetCode(phone, delivery);
      } catch (err) {
        reportError(err, {
          event:
            err instanceof SmsDeliveryError || err instanceof EmailDeliveryError
              ? "reset.delivery_failed"
              : "reset.issue_failed",
          channel: delivery.channel,
        });
      }
    });
  }

  // Reported identically whether or not the account exists.
  return { status: "reset-sent", target };
}

export async function checkResetCode(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const target = resetTargetFrom(formData);
  if (!target.success) {
    return { status: "error", message: firstError(target.error) };
  }
  const parsed = resetCodeSchema.safeParse({ code: formData.get("code") });
  if (!parsed.success) {
    return { status: "error", message: firstError(parsed.error) };
  }

  const limited = await consume(
    `reset-verify:${targetKey(target.data)}`,
    LIMITS.otpVerify,
  );
  if (!limited.ok) {
    return { status: "error", message: TOO_MANY };
  }

  /*
   * No account behind the number or address reads exactly like a wrong code —
   * the same answer the request step gave, carried through to this one.
   */
  const user = await resetAccount(target.data);
  if (!user) {
    return { status: "error", message: codeFailure("invalid") };
  }

  const result = await checkCode(user.phone, "reset", parsed.data.code);
  if (result !== "ok") {
    return { status: "error", message: codeFailure(result) };
  }

  return {
    status: "reset-verified",
    target: target.data,
    code: parsed.data.code,
  };
}

export async function completeReset(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const target = resetTargetFrom(formData);
  if (!target.success) {
    return { status: "error", message: firstError(target.error) };
  }
  const parsed = resetPasswordSchema.safeParse({
    code: formData.get("code"),
    password: formData.get("password"),
    passwordConfirm: formData.get("passwordConfirm"),
  });
  if (!parsed.success) {
    return { status: "error", message: firstError(parsed.error) };
  }

  const { ip, userAgent } = await context();
  const limited = await consume(
    `reset-verify:${targetKey(target.data)}`,
    LIMITS.otpVerify,
  );
  if (!limited.ok) {
    return { status: "error", message: TOO_MANY };
  }

  const user = await resetAccount(target.data);
  if (!user) {
    return { status: "error", message: codeFailure("invalid") };
  }

  /*
   * The code is checked again, and only now consumed. Step 2 proved nothing
   * this step relies on: a request can arrive here without ever passing it.
   */
  const result = await verifyCode(user.phone, "reset", parsed.data.code);
  if (result !== "ok") {
    return { status: "error", message: codeFailure(result) };
  }

  await setPassword(user.id, await hashPassword(parsed.data.password));
  /*
   * Every existing session dies with the old password. Someone resetting
   * because their account was taken is not helped by a reset that leaves the
   * intruder logged in.
   */
  await revokeAllSessions(user.id);
  recordDetached({
    actorUserId: user.id,
    action: "user.password_reset",
    detail: { channel: target.data.channel },
    ip,
    userAgent,
  });

  await createSession(user.id);
  redirect("/lots");
}
