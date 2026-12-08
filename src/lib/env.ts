import "server-only";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * ENVIRONMENT
 *
 * ── Why these are getters ────────────────────────────────────────────────────
 *
 * The obvious version reads and validates everything at module load, so a
 * missing DATABASE_URL is a loud failure rather than `undefined` appearing in a
 * connection string forty minutes later. That is the right instinct and the
 * wrong place: `next build` imports every server module to collect page data,
 * with NODE_ENV=production, so a module-level throw makes the app unbuildable
 * on any machine that does not hold production credentials. CI would need the
 * database password to typecheck a CSS change.
 *
 * So validation is split. Reading a value validates it — lazily, at the point
 * of use — and `assertRuntimeEnv()` forces the whole set at server boot, from
 * instrumentation.ts, which runs when a server starts and never during a build.
 * A misconfigured deploy still fails immediately and by name; a build no longer
 * needs secrets.
 *
 * `server-only` at the top makes importing this from a Client Component a build
 * error rather than a secret in a JS bundle.
 * ─────────────────────────────────────────────────────────────────────────────
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Missing required environment variable ${name}. See .env.example.`,
    );
  }
  return value;
}

function optionalInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) {
    throw new Error(
      `Environment variable ${name} must be an integer, got "${raw}".`,
    );
  }
  return n;
}

export const IS_PRODUCTION = process.env.NODE_ENV === "production";

/**
 * Set by Vercel on every build and every function. There is no process there
 * to keep the ticker in, so it is driven from outside through /api/cron/tick —
 * see DEPLOY-VERCEL.md.
 */
export const ON_VERCEL = process.env.VERCEL === "1";

export const env = {
  get databaseUrl(): string {
    return required("DATABASE_URL");
  },

  /** Rows in the pg pool. The listener and the ticker hold one each outside it. */
  get dbPoolMax(): number {
    return optionalInt("DATABASE_POOL_MAX", 10);
  },

  /** Session lifetime. Long enough to survive a 2h45m sale plus a night. */
  get sessionTtlDays(): number {
    return optionalInt("SESSION_TTL_DAYS", 30);
  },

  /**
   * SMS provider. Absent in development, where OTP codes go to the server log
   * instead — see src/lib/sms.ts. Absent in production is a boot failure, via
   * assertRuntimeEnv: a sign-up flow that silently drops its verification codes
   * locks every new bidder out, and looks fine from the outside.
   */
  get smsApiUrl(): string | null {
    return process.env.SMS_API_URL ?? null;
  },
  get smsApiKey(): string | null {
    return process.env.SMS_API_KEY ?? null;
  },
  get smsSender(): string {
    return process.env.SMS_SENDER ?? "URLUG";
  },

  /**
   * SMTP, for the one thing that goes by email: the password-reset code (see
   * src/lib/email.ts). SMTP rather than one provider's HTTP API so that any of
   * them works — Gmail with an app password, Zoho, or the SMTP endpoint that
   * Resend, SendGrid and Mailgun all offer.
   *
   * Absent in development, where the message goes to the server log. Absent in
   * production is a boot WARNING rather than a refusal: everything else on the
   * site works without it, and only a forgotten password cannot be reset.
   */
  get smtpHost(): string | null {
    return process.env.SMTP_HOST?.trim() || null;
  },
  /** 587 (STARTTLS) by default; 465 switches to implicit TLS. */
  get smtpPort(): number {
    return optionalInt("SMTP_PORT", 587);
  },
  get smtpUser(): string | null {
    return process.env.SMTP_USER?.trim() || null;
  },
  get smtpPass(): string | null {
    return process.env.SMTP_PASS || null;
  },
  /**
   * The From header. Falls back to the SMTP login, which is what Gmail sends
   * as regardless — most providers refuse a From they have not verified.
   */
  get smtpFrom(): string | null {
    return (
      process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim() || null
    );
  },

  /**
   * Skips phone verification entirely — see `otpBypassed()` in src/lib/sms.ts.
   * A development convenience for a machine with no SMS provider, where the
   * only place a code appears is the server log.
   *
   * Setting this in a production environment is refused at boot below, rather
   * than quietly ignored. Verification is not a formality: `placeBid` rejects
   * an unverified account, because a bidder who cannot be reached cannot be
   * handed a lot.
   */
  get devSkipOtp(): boolean {
    return process.env.DEV_SKIP_OTP === "1";
  },

  /**
   * ⚠ TEMPORARY: accept registrations without phone verification, IN
   * PRODUCTION.
   *
   * Deliberately NOT `DEV_SKIP_OTP`. That flag is development-only and the boot
   * assertion below refuses a production server carrying it — a guard worth
   * keeping exactly as it is, because its failure mode is a staging env file
   * travelling to production unnoticed. This is the opposite: a decision
   * somebody made on purpose, for a stated reason, with a name that says so and
   * a boot banner nobody can miss.
   *
   * What it costs while it is on: the site's public URL will accept unlimited
   * registrations on unverified numbers. `placeBid` still requires a verified
   * account, and verification is what makes a winner reachable — so this must
   * come off before the house takes real money.
   *
   * It never applies to a password reset — that goes by email and has nothing
   * to do with this flag. Handing out a session to somebody who knows a phone
   * number is one thing; letting them take over an existing account by
   * resetting its password is a different hole, and turning this on must not
   * open it.
   *
   *   fly secrets unset ALLOW_UNVERIFIED_SIGNUP --app urlug
   */
  get allowUnverifiedSignup(): boolean {
    return process.env.ALLOW_UNVERIFIED_SIGNUP === "1";
  },

  /**
   * The bearer token /api/cron/tick requires. Without it the route refuses
   * everything, which is the right default for an endpoint that hammers lots —
   * and on Vercel it is a boot failure below, because there nothing else
   * advances the clocks.
   */
  get cronSecret(): string | null {
    return process.env.CRON_SECRET || null;
  },

  /*
   * No `termsVersion`. It used to come from TERMS_VERSION here while the
   * consent rows and /terms read the constant in src/lib/legal.ts, so bumping
   * one after an edit to the rules left users.terms_version and consents
   * disagreeing about what a bidder had accepted. legal.ts is the only source
   * now — the version belongs to the text, and the text is in the repository.
   */
} as const;

/**
 * Forces every variable at server boot. Called from `register()` in
 * src/instrumentation.ts — which runs per server process and never during a
 * build, which is the whole point of it being a function rather than top-level
 * code.
 */
export function assertRuntimeEnv(): void {
  const problems: string[] = [];

  for (const check of [
    () => env.databaseUrl,
    () => env.dbPoolMax,
    () => env.sessionTtlDays,
  ]) {
    try {
      check();
    } catch (err) {
      problems.push((err as Error).message);
    }
  }

  /*
   * Unless registration has been told not to wait for a code. That is the
   * window ALLOW_UNVERIFIED_SIGNUP exists for — a site live before its gateway
   * — and requiring a gateway URL during it only forced a placeholder into the
   * environment, which reads as a gateway that works. Its banner below says
   * that no text will be sent.
   */
  if (IS_PRODUCTION && !env.smsApiUrl && !env.allowUnverifiedSignup) {
    problems.push(
      "SMS_API_URL is required in production — without it phone verification " +
        "codes are never delivered and nobody can complete registration. " +
        "(ALLOW_UNVERIFIED_SIGNUP=1 boots without one, as a stopgap.)",
    );
  }

  /*
   * Refused rather than ignored. Ignoring it would mean a production server
   * that boots and runs while its operator believes verification is off — and
   * the more dangerous inverse, a staging box promoted to production with the
   * flag still in its environment file, silently accepting unverified accounts.
   */
  if (IS_PRODUCTION && env.devSkipOtp) {
    problems.push(
      "DEV_SKIP_OTP is set in a production environment. It disables phone " +
        "verification and must never be set outside development — remove it.",
    );
  }

  /*
   * On Vercel the ticker lives behind /api/cron/tick, and a deploy without the
   * secret boots, serves pages and takes bids — but no lot is ever handed to its
   * winner and no text is ever sent. Nothing looks wrong until a sale ends.
   */
  if (IS_PRODUCTION && ON_VERCEL && !env.cronSecret) {
    problems.push(
      "CRON_SECRET is required on Vercel — /api/cron/tick refuses every call " +
        "without it, and nothing else settles lots there. See DEPLOY-VERCEL.md.",
    );
  }

  /*
   * Not a refusal — this one is meant to be usable in production, for a while,
   * on purpose. But it is the single largest hole an operator can open in this
   * system, so it is impossible to have running and not know about.
   */
  if (IS_PRODUCTION && env.allowUnverifiedSignup) {
    console.warn(
      [
        "",
        "  \u26a0  ALLOW_UNVERIFIED_SIGNUP=1 - PHONE VERIFICATION IS OFF.",
        "     Anyone can register on this public URL without receiving a code.",
        "     Intended as a stopgap while an SMS gateway is being connected.",
        ...(env.smsApiUrl
          ? []
          : [
              "     No SMS_API_URL either: NO TEXT IS SENT. Winners are not told.",
            ]),
        "     Remove it as soon as a gateway works:",
        "       fly secrets unset ALLOW_UNVERIFIED_SIGNUP",
        "       (on Vercel: Settings → Environment Variables)",
        "",
      ].join("\n"),
    );
  }

  /*
   * A warning, not a refusal. Without SMTP the site works in every respect but
   * one — nobody can reset a forgotten password, because the code goes by
   * email only — and taking the whole site down over that would be the larger
   * outage. But it is invisible from the outside (the reset form answers the
   * same way either way, on purpose), so the log says it at every boot.
   */
  if (IS_PRODUCTION && !env.smtpHost) {
    console.warn(
      [
        "",
        "  ⚠  SMTP_HOST is not set - PASSWORD RESET EMAILS ARE NOT SENT.",
        "     The reset code goes by email only; without SMTP nobody who",
        "     forgets a password can get back in. See .env.example.",
        "",
      ].join("\n"),
    );
  } else if (IS_PRODUCTION && !env.smtpFrom) {
    problems.push(
      "SMTP_HOST is set but neither SMTP_FROM nor SMTP_USER is — a reset " +
        "email needs a From address. See .env.example.",
    );
  }

  if (problems.length > 0) {
    throw new Error(
      `Environment is not usable:\n  - ${problems.join("\n  - ")}\n\nSee .env.example.`,
    );
  }
}
