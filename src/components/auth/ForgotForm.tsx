"use client";

import { useActionState, useId, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  checkResetCode,
  completeReset,
  requestReset,
  type AuthState,
} from "@/app/actions/auth";
import type { ResetTarget } from "@/lib/validation";
import { EyeIcon } from "@/components/auth/AuthForm";
import { t } from "@/lib/copy";

/**
 * Password reset, in three steps, by SMS or by email as the bidder chooses.
 *
 *   1. ForgotForm        — how to get the code, and the number or address.
 *   2. ResetCodeForm     — the code, checked on its own.
 *   3. NewPasswordForm   — the new password, typed twice, which must match.
 *
 * Step two does not use the code up; step three sends it again and the server
 * consumes it there, so nothing changes unless all three steps are honest.
 *
 * The request reports the same "code sent" whether or not the number or the
 * address is registered, so this component cannot tell them apart either —
 * which is the point. A form that says "no such account" is a membership
 * oracle for anyone with a list.
 */

type Channel = ResetTarget["channel"];

const FIELD =
  "border-line bg-ground text-ink placeholder:text-faint focus:border-accent mt-2 h-12 w-full border px-3.5 text-base transition-colors focus:outline-none";

export function ForgotForm() {
  const [state, formAction] = useActionState<AuthState, FormData>(
    requestReset,
    { status: "idle" },
  );
  const [channel, setChannel] = useState<Channel>("sms");
  /*
   * Controlled, so a refused request (a mistyped number) leaves what was typed
   * in the box rather than the empty field a form action resets to. Cleared on
   * a switch: a phone number is no use in the email box.
   */
  const [value, setValue] = useState("");
  const fieldId = useId();

  if (state.status === "reset-sent") {
    return <ResetCodeForm target={state.target} />;
  }

  const sms = channel === "sms";

  return (
    <form action={formAction} noValidate className="mt-8">
      <fieldset>
        <legend className="eyebrow">{t.auth.resetVia}</legend>
        <div className="border-line mt-2 grid grid-cols-2 border">
          {(["sms", "email"] as const).map((option) => (
            <label
              key={option}
              className="text-muted hover:text-ink has-checked:bg-accent has-checked:text-accent-ink has-focus-visible:outline-accent flex h-11 cursor-pointer touch-manipulation items-center justify-center text-[0.75rem] font-bold tracking-[0.14em] uppercase transition-colors has-focus-visible:outline-2 has-focus-visible:-outline-offset-2"
            >
              <input
                type="radio"
                name="channel"
                value={option}
                checked={channel === option}
                onChange={() => {
                  setChannel(option);
                  setValue("");
                }}
                className="sr-only"
              />
              {option === "sms" ? t.auth.viaSms : t.auth.viaEmail}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-5">
        <label htmlFor={fieldId} className="eyebrow">
          {sms ? t.auth.phone : t.auth.email}
        </label>
        <input
          key={channel}
          id={fieldId}
          name={sms ? "phone" : "email"}
          type={sms ? "tel" : "email"}
          inputMode={sms ? "tel" : "email"}
          autoComplete={sms ? "tel" : "email"}
          placeholder={sms ? "9911 2233" : "name@example.com"}
          maxLength={sms ? 12 : 254}
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={FIELD}
        />
      </div>

      <SubmitButton label={t.auth.sendCode} />

      <ErrorLine state={state} />

      <p className="text-muted mt-6 text-xs leading-relaxed">
        {sms ? t.auth.forgotNoPhone : t.auth.forgotNoEmail}
      </p>
    </form>
  );
}

/**
 * The number or address, carried through every later step in hidden fields.
 *
 * Hidden fields for the reason OtpForm carries the phone that way: it has to
 * survive the round trip, and a query parameter would leave it in browser
 * history and in the Referer of everything the page loads. On its own it is
 * not a credential — knowing a number gets nobody anywhere without the code
 * that went to it.
 */
function TargetFields({ target }: { target: ResetTarget }) {
  return (
    <>
      <input type="hidden" name="channel" value={target.channel} />
      {target.channel === "sms" ? (
        <input type="hidden" name="phone" value={target.phone} />
      ) : (
        <input type="hidden" name="email" value={target.email} />
      )}
    </>
  );
}

/** Step two: the code from the text or the email, and nothing else yet. */
function ResetCodeForm({ target }: { target: ResetTarget }) {
  const [state, formAction] = useActionState<AuthState, FormData>(
    checkResetCode,
    { status: "idle" },
  );
  const [resendState, resendAction] = useActionState<AuthState, FormData>(
    requestReset,
    { status: "idle" },
  );
  const codeId = useId();

  if (state.status === "reset-verified") {
    return <NewPasswordForm target={state.target} code={state.code} />;
  }

  return (
    <div className="mt-8">
      <p className="text-ink-soft text-sm leading-relaxed">
        {target.channel === "sms"
          ? t.auth.codeSent(target.phone)
          : t.auth.resetSent(target.email)}
      </p>

      <form action={formAction} noValidate className="mt-6">
        <TargetFields target={target} />

        <div>
          <label htmlFor={codeId} className="eyebrow">
            {t.auth.code}
          </label>
          <input
            id={codeId}
            name="code"
            type="text"
            /* Lets the phone offer the code from the text or a recent email. */
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            data-numerals
            className="border-line bg-ground text-ink focus:border-accent mt-2 h-12 w-full border px-3.5 text-center text-2xl tracking-[0.4em] transition-colors focus:outline-none"
          />
        </div>

        <SubmitButton label={t.auth.verify} />

        <ErrorLine state={state} />
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <form action={resendAction}>
          <TargetFields target={target} />
          <ResendButton />
        </form>
        {/* A plain navigation back to step one — the typo case. */}
        <a
          href="/forgot"
          className="eyebrow text-muted hover:text-ink transition-colors"
        >
          {target.channel === "sms" ? t.auth.otherPhone : t.auth.otherEmail}
        </a>
      </div>
      {resendState.status === "error" && (
        <p role="alert" className="text-rust mt-2 text-xs">
          {resendState.message}
        </p>
      )}
    </div>
  );
}

/**
 * Step three: the new password, twice.
 *
 * The button stays off until the two boxes hold the same password of at least
 * eight characters, and a line under the second box says whether they match —
 * a typo here is an account its owner cannot sign in to. The server checks the
 * same rules again; this is only so nobody has to submit to find out.
 */
function NewPasswordForm({
  target,
  code,
}: {
  target: ResetTarget;
  code: string;
}) {
  const [state, formAction] = useActionState<AuthState, FormData>(
    completeReset,
    { status: "idle" },
  );
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const passwordId = useId();
  const confirmId = useId();
  const matchId = useId();

  const longEnough = password.length >= 8;
  const matches = confirm.length > 0 && password === confirm;
  const mismatched = confirm.length > 0 && password !== confirm;

  return (
    <div className="mt-8">
      <p className="text-ink-soft text-sm leading-relaxed">
        {t.auth.resetVerified}
      </p>

      <form action={formAction} noValidate className="mt-6">
        <TargetFields target={target} />
        <input type="hidden" name="code" value={code} />

        <div>
          <label htmlFor={passwordId} className="eyebrow">
            {t.auth.newPassword}
          </label>
          <div className="relative mt-2">
            <input
              id={passwordId}
              name="password"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              minLength={8}
              maxLength={200}
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="border-line bg-ground text-ink focus:border-accent h-12 w-full border pr-12 pl-3.5 text-base transition-colors focus:outline-none"
            />
            {/* One switch for both boxes: they are read together. */}
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? t.auth.hidePassword : t.auth.showPassword}
              aria-pressed={show}
              className="text-muted hover:text-ink absolute inset-y-0 right-0 grid w-12 touch-manipulation place-items-center transition-colors"
            >
              <EyeIcon off={show} />
            </button>
          </div>
          <p className="text-muted mt-1.5 text-xs">{t.auth.passwordHint}</p>
        </div>

        <div className="mt-5">
          <label htmlFor={confirmId} className="eyebrow">
            {t.auth.newPasswordConfirm}
          </label>
          <input
            id={confirmId}
            name="passwordConfirm"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            minLength={8}
            maxLength={200}
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={mismatched || undefined}
            aria-describedby={matchId}
            /* Red while they differ, focused or not — the focus colour would
               otherwise cover it at the very moment it is being typed. */
            className={`bg-ground text-ink mt-2 h-12 w-full border px-3.5 text-base transition-colors focus:outline-none ${
              mismatched ? "border-rust" : "border-line focus:border-accent"
            }`}
          />
          <p
            id={matchId}
            aria-live="polite"
            className={`mt-1.5 min-h-4 text-xs ${mismatched ? "text-rust" : "text-muted"}`}
          >
            {mismatched
              ? t.auth.passwordsMismatch
              : matches && longEnough
                ? t.auth.passwordsMatch
                : ""}
          </p>
        </div>

        <SubmitButton
          label={t.auth.resetSubmit}
          disabled={!longEnough || !matches}
        />

        <ErrorLine state={state} />
      </form>

      <div className="mt-5 text-right">
        {/* The way out when the code ran out while the password was typed. */}
        <a
          href="/forgot"
          className="eyebrow text-muted hover:text-ink transition-colors"
        >
          {t.auth.startOver}
        </a>
      </div>
    </div>
  );
}

function ErrorLine({ state }: { state: AuthState }) {
  if (state.status !== "error") return null;
  return (
    <p
      role="alert"
      className="border-rust text-rust mt-4 border-l-2 pl-3 text-sm leading-relaxed"
    >
      {state.message}
    </p>
  );
}

/**
 * Split out because `useFormStatus` only reports the status of the form it is
 * rendered INSIDE.
 */
function SubmitButton({
  label,
  disabled = false,
}: {
  label: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="bg-accent text-accent-ink hover:bg-flare mt-7 h-12 w-full touch-manipulation rounded text-[0.75rem] font-bold tracking-[0.14em] uppercase transition-colors disabled:opacity-60"
    >
      {pending ? t.auth.working : label}
    </button>
  );
}

function ResendButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="eyebrow text-accent transition-opacity hover:opacity-75 disabled:opacity-50"
    >
      {t.auth.resend}
    </button>
  );
}
