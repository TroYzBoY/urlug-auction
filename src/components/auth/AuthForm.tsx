"use client";

import Link from "next/link";
import { useActionState, useId, useState } from "react";
import { useFormStatus } from "react-dom";
import { login, register, type AuthState } from "@/app/actions/auth";
import { DateSelect } from "@/components/site/DateSelect";
import { t } from "@/lib/copy";
import { MINIMUM_AGE } from "@/lib/legal";
import { OtpForm } from "./OtpForm";

type Mode = "login" | "register";

/**
 * The login and register forms are the same component in two modes — they share
 * every field except name and confirmation, and splitting them would mean two
 * copies of the password toggle, the validation styling and the submit state.
 *
 * Wired to `login` / `register` in src/app/actions/auth.ts through
 * `useActionState`, so the form posts and works with JavaScript disabled — the
 * fields are plain inputs with `name` attributes and the action reads FormData.
 *
 * Passwords are never put in component state that outlives the form, never
 * logged, and the inputs carry the right `autocomplete` values so password
 * managers behave correctly. The value lives only in the uncontrolled input and
 * goes straight into FormData.
 *
 * Both modes can end at the code step: registering always does, and logging in
 * does when the account exists but its number was never verified.
 */
export function AuthForm({
  mode,
  redirectTo,
}: {
  mode: Mode;
  redirectTo?: string;
}) {
  const isRegister = mode === "register";
  const [showPassword, setShowPassword] = useState(false);

  const [state, formAction] = useActionState<AuthState, FormData>(
    isRegister ? register : login,
    { status: "idle" },
  );

  const nameId = useId();
  const familyNameId = useId();
  const phoneId = useId();
  const emailId = useId();
  const passwordId = useId();
  const confirmId = useId();
  const dobId = useId();
  const termsId = useId();
  const noticeId = useId();

  /*
   * The server sent a code. Swapping the whole form out — rather than revealing
   * a code field below the password — is what stops a browser's password
   * manager from re-submitting the credentials when the code is entered.
   */
  if (state.status === "code-sent") {
    return <OtpForm phone={state.phone} />;
  }

  return (
    <form action={formAction} noValidate className="mt-8">
      {redirectTo && <input type="hidden" name="redirect" value={redirectTo} />}
      <div className="flex flex-col gap-5">
        {isRegister && (
          /*
            Овог and нэр side by side, and separate fields rather than one.
            A single box cannot be split back afterwards: both orders read
            naturally in Mongolian, so nothing can tell which half is which.

            `autoComplete` names them for the browser — family-name / given-name
            rather than the generic `name`, so a saved profile fills both.
          */
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              id={familyNameId}
              name="familyName"
              label={t.auth.familyName}
              type="text"
              autoComplete="family-name"
              required
            />
            <Field
              id={nameId}
              name="name"
              label={t.auth.name}
              type="text"
              autoComplete="given-name"
              required
            />
          </div>
        )}

        <Field
          id={phoneId}
          name="phone"
          label={t.auth.phone}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="9911 2233"
          required
        />

        {/*
          Required at sign-up: it is one of the two ways a forgotten password
          comes back, and the one that still works when the phone is lost.
        */}
        {isRegister && (
          <div>
            <Field
              id={emailId}
              name="email"
              label={t.auth.email}
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="name@example.com"
              maxLength={254}
              required
            />
            <p className="text-muted mt-1.5 text-xs">{t.auth.emailHint}</p>
          </div>
        )}

        {/* Password + its visibility toggle. The button is inside the field box
            so the tap target sits where the eye icon appears. */}
        <div>
          <label htmlFor={passwordId} className="eyebrow">
            {t.auth.password}
          </label>
          <div className="relative mt-2">
            <input
              id={passwordId}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={isRegister ? "new-password" : "current-password"}
              required
              minLength={isRegister ? 8 : undefined}
              className="border-line bg-ground text-ink placeholder:text-faint focus:border-accent h-12 w-full border pr-12 pl-3.5 text-base transition-colors focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={
                showPassword ? t.auth.hidePassword : t.auth.showPassword
              }
              aria-pressed={showPassword}
              className="text-muted hover:text-ink absolute inset-y-0 right-0 grid w-12 touch-manipulation place-items-center transition-colors"
            >
              <EyeIcon off={showPassword} />
            </button>
          </div>
          {isRegister && (
            <p className="text-muted mt-1.5 text-xs">{t.auth.passwordHint}</p>
          )}
        </div>

        {isRegister && (
          <Field
            id={confirmId}
            name="passwordConfirm"
            label={t.auth.passwordConfirm}
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
          />
        )}

        {/*
          18+, asked as a date rather than as a checkbox. The years offered
          start at the youngest that can qualify; the server re-checks the age
          regardless, because anything a browser sends can be changed.
        */}
        {isRegister && (
          <div>
            <span id={dobId} className="eyebrow block">
              {t.auth.dateOfBirth}
            </span>
            <div className="mt-2">
              <DateSelect
                name="dateOfBirth"
                fromYear={new Date().getFullYear() - MINIMUM_AGE}
                toYear={new Date().getFullYear() - 100}
                labelledBy={dobId}
                selectClassName="border-line bg-ground text-ink focus:border-accent h-12 w-full border px-2.5 text-base transition-colors focus:outline-none"
              />
            </div>
            <p className="text-muted mt-1.5 text-xs">
              {t.auth.dateOfBirthHint}
            </p>
          </div>
        )}
      </div>

      {/* Secondary row: remember/forgot for login, terms for register. */}
      {isRegister ? (
        <label
          htmlFor={termsId}
          className="text-ink-soft mt-6 flex cursor-pointer items-start gap-2.5 text-sm leading-relaxed"
        >
          <input
            id={termsId}
            name="terms"
            type="checkbox"
            required
            className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]"
          />
          <span>
            {t.auth.terms}{" "}
            <Link
              href="/terms"
              target="_blank"
              className="text-accent underline underline-offset-2"
            >
              {t.footer.terms}
            </Link>
            ,{" "}
            <Link
              href="/privacy"
              target="_blank"
              className="text-accent underline underline-offset-2"
            >
              {t.footer.privacy}
            </Link>
            ,{" "}
            <Link
              href="/rules"
              target="_blank"
              className="text-accent underline underline-offset-2"
            >
              {t.nav.rules}
            </Link>
            .
          </span>
        </label>
      ) : (
        <div className="mt-5 flex items-center justify-between gap-4">
          <label className="text-ink-soft flex cursor-pointer items-center gap-2.5 text-sm">
            <input
              name="remember"
              type="checkbox"
              className="size-4 accent-[var(--color-accent)]"
            />
            {t.auth.remember}
          </label>
          <Link
            href="/forgot"
            className="eyebrow text-accent transition-opacity hover:opacity-75"
          >
            {t.auth.forgot}
          </Link>
        </div>
      )}

      <SubmitButton
        label={isRegister ? t.auth.registerTitle : t.auth.loginTitle}
        describedBy={state.status === "error" ? noticeId : undefined}
      />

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
  );
}

/**
 * Split out because `useFormStatus` only reports the status of the form it is
 * rendered INSIDE — called in the same component as the `<form>` it would
 * always read false.
 */
function SubmitButton({
  label,
  describedBy,
}: {
  label: string;
  describedBy?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-describedby={describedBy}
      className="bg-accent text-accent-ink hover:bg-flare mt-7 h-12 w-full touch-manipulation rounded text-[0.75rem] font-bold tracking-[0.14em] uppercase transition-colors disabled:opacity-60"
    >
      {pending ? t.auth.working : label}
    </button>
  );
}

function Field({
  id,
  label,
  ...input
}: {
  id: string;
  label: string;
  /*
   * Required here, rather than left optional as InputHTMLAttributes has it. An
   * input with no `name` is not submitted at all, and it fails silently: the
   * field looks right, the browser sends nothing, and the action reads null.
   * That is exactly what happened — name, phone and the password confirmation
   * were all rendered through this component and none of them ever reached the
   * server. Requiring it makes the compiler catch the next omission.
   */
  name: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="eyebrow">
        {label}
      </label>
      <input
        id={id}
        {...input}
        className="border-line bg-ground text-ink placeholder:text-faint focus:border-accent mt-2 h-12 w-full border px-3.5 text-base transition-colors focus:outline-none"
      />
    </div>
  );
}

export function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden
      className="size-4.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M1.8 10S4.9 4.6 10 4.6 18.2 10 18.2 10 15.1 15.4 10 15.4 1.8 10 1.8 10Z" />
      <circle cx="10" cy="10" r="2.6" />
      {off && <path d="M3.5 3.5l13 13" />}
    </svg>
  );
}
