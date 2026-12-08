"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { recordDetached } from "@/lib/audit";
import { LIMITS, consume } from "@/lib/rate-limit";
import { hashPassword, verifyPassword } from "@/lib/password";
import { findByPhone, setEmail, setNames, setPassword } from "@/lib/repo/users";
import {
  clientIpFrom,
  createSession,
  currentUser,
  revokeAllSessions,
} from "@/lib/session";
import {
  emailChangeSchema,
  firstError,
  nameChangeSchema,
  passwordChangeSchema,
} from "@/lib/validation";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE BIDDER'S OWN ACCOUNT
 *
 * What somebody may change about themselves: their display name, the email a
 * reset code goes to, and their password. Not their phone number — that is the account's identity and its
 * login credential, and changing it is a support operation with an SMS behind
 * it rather than a form field. Not their paddle either: it appears on every bid
 * they have ever placed.
 *
 * Both actions read the user from the session and never from the form. A userId
 * accepted from a client is an account takeover with extra steps.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type AccountState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "ok"; message: string };

async function context() {
  const h = await headers();
  return {
    ip: clientIpFrom(h),
    userAgent: h.get("user-agent")?.slice(0, 500) ?? null,
  };
}

export async function changeName(
  _prev: AccountState,
  formData: FormData,
): Promise<AccountState> {
  const user = await currentUser();
  if (!user) return { status: "error", message: "Нэвтэрнэ үү." };

  const parsed = nameChangeSchema.safeParse({
    familyName: formData.get("familyName"),
    name: formData.get("name"),
  });
  if (!parsed.success) {
    return { status: "error", message: firstError(parsed.error) };
  }

  if (
    parsed.data.name === user.name &&
    parsed.data.familyName === user.familyName
  ) {
    return { status: "ok", message: "Нэр өөрчлөгдөөгүй." };
  }

  await setNames(user.id, parsed.data.familyName, parsed.data.name);

  const { ip, userAgent } = await context();
  recordDetached({
    actorUserId: user.id,
    action: "user.name_changed",
    targetType: "user",
    targetId: String(user.id),
    /* The old value, because the new one is already in the row. */
    detail: { from: user.name },
    ip,
    userAgent,
  });

  refresh();
  return { status: "ok", message: "Нэр шинэчлэгдлээ." };
}

/**
 * Adds or changes the address a password-reset code goes to.
 *
 * Behind the current password, like `changePassword` and for a sharper reason:
 * whoever controls this address can reset the password, so changing it from an
 * unattended session would be a slow account takeover.
 */
export async function changeEmail(
  _prev: AccountState,
  formData: FormData,
): Promise<AccountState> {
  const user = await currentUser();
  if (!user) return { status: "error", message: "Нэвтэрнэ үү." };

  const parsed = emailChangeSchema.safeParse({
    current: formData.get("current"),
    email: formData.get("email"),
  });
  if (!parsed.success) {
    return { status: "error", message: firstError(parsed.error) };
  }

  if (parsed.data.email === user.email?.toLowerCase()) {
    return { status: "ok", message: "И-мэйл өөрчлөгдөөгүй." };
  }

  const { ip, userAgent } = await context();

  /* The same bucket as the password form: both guess at the same password. */
  const limited = await consume(`password-change:${user.id}`, LIMITS.login);
  if (!limited.ok) {
    return {
      status: "error",
      message: `Хэт олон оролдлого. ${Math.ceil(limited.retryAfterSec / 60)} минутын дараа дахин оролдоно уу.`,
    };
  }

  const row = await findByPhone(user.phone);
  if (!row) return { status: "error", message: "Бүртгэл олдсонгүй." };

  if (!(await verifyPassword(row.password_hash, parsed.data.current))) {
    recordDetached({
      actorUserId: user.id,
      action: "user.email_change_failed",
      ip,
      userAgent,
    });
    return { status: "error", message: "Одоогийн нууц үг буруу байна." };
  }

  /*
   * Said plainly, unlike on /register. This form is behind a session and the
   * account's password, so it is no directory for a stranger — and an owner
   * told "saved" for an address that went nowhere would find out the day they
   * needed it.
   */
  if (!(await setEmail(user.id, parsed.data.email))) {
    return {
      status: "error",
      message: "Энэ и-мэйл хаяг өөр бүртгэлд ашиглагдаж байна.",
    };
  }

  recordDetached({
    actorUserId: user.id,
    action: "user.email_changed",
    targetType: "user",
    targetId: String(user.id),
    /* Whether one was set before — not the address, which is in the row. */
    detail: { hadEmail: user.email !== null },
    ip,
    userAgent,
  });

  refresh();
  return { status: "ok", message: "И-мэйл хадгалагдлаа." };
}

export async function changePassword(
  _prev: AccountState,
  formData: FormData,
): Promise<AccountState> {
  const user = await currentUser();
  if (!user) return { status: "error", message: "Нэвтэрнэ үү." };

  const parsed = passwordChangeSchema.safeParse({
    current: formData.get("current"),
    password: formData.get("password"),
    passwordConfirm: formData.get("passwordConfirm"),
  });
  if (!parsed.success) {
    return { status: "error", message: firstError(parsed.error) };
  }

  const { ip, userAgent } = await context();

  /*
   * Limited like a login, and by account rather than by IP. This form is a
   * password oracle for anyone sitting at an unlocked machine: they cannot read
   * the current password out of it, but they can guess at it without limit
   * unless something counts.
   */
  const limited = await consume(`password-change:${user.id}`, LIMITS.login);
  if (!limited.ok) {
    return {
      status: "error",
      message: `Хэт олон оролдлого. ${Math.ceil(limited.retryAfterSec / 60)} минутын дараа дахин оролдоно уу.`,
    };
  }

  const row = await findByPhone(user.phone);
  if (!row) return { status: "error", message: "Бүртгэл олдсонгүй." };

  const valid = await verifyPassword(row.password_hash, parsed.data.current);
  if (!valid) {
    recordDetached({
      actorUserId: user.id,
      action: "user.password_change_failed",
      ip,
      userAgent,
    });
    return { status: "error", message: "Одоогийн нууц үг буруу байна." };
  }

  await setPassword(user.id, await hashPassword(parsed.data.password));

  /*
   * Every session ends, including this one, and a fresh one is issued for the
   * browser that made the change.
   *
   * This is the point of changing a password after losing a phone: if the old
   * sessions survived it, the change would move the lock while leaving every
   * copied key working. The person doing it stays signed in because they have
   * just proved who they are twice over.
   */
  await revokeAllSessions(user.id);
  await createSession(user.id);

  recordDetached({
    actorUserId: user.id,
    action: "user.password_changed",
    targetType: "user",
    targetId: String(user.id),
    ip,
    userAgent,
  });

  refresh();
  return {
    status: "ok",
    message: "Нууц үг солигдлоо. Бусад төхөөрөмжөөс гарсан.",
  };
}
