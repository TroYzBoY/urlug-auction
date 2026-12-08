"use client";

import { useActionState, useId } from "react";
import { useFormStatus } from "react-dom";
import { resendCode, verifyPhone, type AuthState } from "@/app/actions/auth";
import { t } from "@/lib/copy";

/**
 * The SMS code step of phone verification.
 *
 * Verification only. A password reset never goes by SMS — its code is emailed,
 * and its step is `ResetCodeForm` in ForgotForm.tsx.
 *
 * The phone number travels in a hidden field rather than in a cookie or the
 * URL. It has to survive the round trip somehow, and of the three this is the
 * one that leaves nothing behind: a query parameter ends up in browser history,
 * in the Referer header of anything the page loads, and in server access logs.
 *
 * On its own the field is not a credential — knowing a number gets you nowhere
 * without the code that was sent to it — so nothing is lost by the user being
 * able to edit it.
 */
export function OtpForm({ phone }: { phone: string }) {
  const [state, formAction] = useActionState<AuthState, FormData>(verifyPhone, {
    status: "idle",
  });
  const [resendState, resendAction] = useActionState<AuthState, FormData>(
    resendCode,
    { status: "idle" },
  );

  const codeId = useId();
  const noticeId = useId();

  return (
    <div className="mt-8">
      <p className="text-ink-soft text-sm leading-relaxed">
        {t.auth.codeSent(phone)}
      </p>

      <form action={formAction} noValidate className="mt-6">
        <input type="hidden" name="phone" value={phone} />

        <div>
          <label htmlFor={codeId} className="eyebrow">
            {t.auth.code}
          </label>
          <input
            id={codeId}
            name="code"
            type="text"
            /*
             * `one-time-code` is what lets iOS and Android offer the code from
             * the SMS above the keyboard. `inputMode="numeric"` gives a digit
             * pad without `type="number"`, whose spinners and scroll-to-change
             * behaviour are wrong for a fixed-length code.
             */
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="\\d{6}"
            maxLength={6}
            required
            autoFocus
            data-numerals
            className="border-line bg-ground text-ink focus:border-accent mt-2 h-12 w-full border px-3.5 text-center text-2xl tracking-[0.4em] transition-colors focus:outline-none"
          />
        </div>

        <SubmitButton label={t.auth.verify} />

        {state.status === "error" && (
          <p
            id={noticeId}
            role="alert"
            className="border-rust text-rust mt-4 border-l-2 pl-3 text-sm leading-relaxed"
          >
            {state.message}
          </p>
        )}
      </form>

      <form action={resendAction} className="mt-5">
        <input type="hidden" name="phone" value={phone} />
        <ResendButton />
        {resendState.status === "error" && (
          <p role="alert" className="text-rust mt-2 text-xs">
            {resendState.message}
          </p>
        )}
      </form>
    </div>
  );
}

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
