"use client";

import { useActionState, useId } from "react";
import { useFormStatus } from "react-dom";
import {
  completeReset,
  requestReset,
  type AuthState,
} from "@/app/actions/auth";
import { t } from "@/lib/copy";

/**
 * Password reset, by EMAIL only.
 *
 * Step one asks for the address; step two takes the emailed code and the new
 * password. Nothing in this flow is ever texted.
 *
 * The action reports the same "code sent" result whether or not the address is
 * registered, so this component cannot distinguish them either — which is the
 * point. A form that says "no such account" is a membership oracle for anyone
 * with a list of addresses.
 */
export function ForgotForm() {
  const [state, formAction] = useActionState<AuthState, FormData>(
    requestReset,
    { status: "idle" },
  );
  const emailId = useId();

  if (state.status === "reset-sent") {
    return <ResetCodeForm email={state.email} />;
  }

  return (
    <form action={formAction} noValidate className="mt-8">
      <div>
        <label htmlFor={emailId} className="eyebrow">
          {t.auth.email}
        </label>
        <input
          id={emailId}
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="name@example.com"
          required
          maxLength={254}
          className="border-line bg-ground text-ink placeholder:text-faint focus:border-accent mt-2 h-12 w-full border px-3.5 text-base transition-colors focus:outline-none"
        />
      </div>

      <SubmitButton label={t.auth.sendCode} />

      {state.status === "error" && (
        <p
          role="alert"
          className="border-rust text-rust mt-4 border-l-2 pl-3 text-sm leading-relaxed"
        >
          {state.message}
        </p>
      )}

      <p className="text-muted mt-6 text-xs leading-relaxed">
        {t.auth.forgotNoEmail}
      </p>
    </form>
  );
}

/**
 * Step two: the code from the email, and the new password.
 *
 * The address travels in a hidden field, for the reason OtpForm carries the
 * phone that way — it has to survive the round trip, and a query parameter
 * would leave it in browser history and in the Referer of everything the page
 * loads. On its own it is not a credential: knowing an address gets nobody
 * anywhere without the code that went to its inbox.
 */
function ResetCodeForm({ email }: { email: string }) {
  const [state, formAction] = useActionState<AuthState, FormData>(
    completeReset,
    { status: "idle" },
  );
  const [resendState, resendAction] = useActionState<AuthState, FormData>(
    requestReset,
    { status: "idle" },
  );

  const codeId = useId();
  const passwordId = useId();
  const confirmId = useId();

  return (
    <div className="mt-8">
      <p className="text-ink-soft text-sm leading-relaxed">
        {t.auth.resetSent(email)}
      </p>

      <form action={formAction} noValidate className="mt-6">
        <input type="hidden" name="email" value={email} />

        <div>
          <label htmlFor={codeId} className="eyebrow">
            {t.auth.code}
          </label>
          <input
            id={codeId}
            name="code"
            type="text"
            /* Lets iOS offer a code from a recent email, as it does from SMS. */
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

        <div className="mt-5">
          <label htmlFor={passwordId} className="eyebrow">
            {t.auth.newPassword}
          </label>
          <input
            id={passwordId}
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            className="border-line bg-ground text-ink focus:border-accent mt-2 h-12 w-full border px-3.5 text-base transition-colors focus:outline-none"
          />
          <p className="text-muted mt-1.5 text-xs">{t.auth.passwordHint}</p>
        </div>

        <div className="mt-5">
          <label htmlFor={confirmId} className="eyebrow">
            {t.auth.newPasswordConfirm}
          </label>
          <input
            id={confirmId}
            name="passwordConfirm"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            className="border-line bg-ground text-ink focus:border-accent mt-2 h-12 w-full border px-3.5 text-base transition-colors focus:outline-none"
          />
        </div>

        <SubmitButton label={t.auth.resetSubmit} />

        {state.status === "error" && (
          <p
            role="alert"
            className="border-rust text-rust mt-4 border-l-2 pl-3 text-sm leading-relaxed"
          >
            {state.message}
          </p>
        )}
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <form action={resendAction}>
          <input type="hidden" name="email" value={email} />
          <ResendButton />
        </form>
        {/* A plain navigation back to step one — the typo case. */}
        <a
          href="/forgot"
          className="eyebrow text-muted hover:text-ink transition-colors"
        >
          {t.auth.otherEmail}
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
 * Split out because `useFormStatus` only reports the status of the form it is
 * rendered INSIDE.
 */
function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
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
