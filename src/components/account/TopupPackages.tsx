"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { startTopup, type WalletState } from "@/app/actions/wallet";
import {
  MAX_TOPUP_POINTS,
  MIN_TOPUP_POINTS,
  PACKAGES,
  discountPct,
  faceMnt,
  isTopupPoints,
  priceMnt,
  type Package,
} from "@/lib/pricing";
import { groupNumber, pts } from "@/lib/format";
import { t } from "@/lib/copy";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * BUYING POINTS — the wallet's cards
 *
 * Each card is one big submit button, with a button-shaped label at its foot:
 * the old cards were plain bordered boxes and nothing said they could be
 * pressed. Below them, a field for any amount.
 *
 * Only `points` is sent, by either form. The ₮ figures here are labels worked
 * out from the same table the server charges from (src/lib/pricing.ts); the
 * server recomputes the price and never reads one from the request.
 *
 * Text is kept to the figures: how many points, what they cost, what a bigger
 * top-up saves, and the button.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/* One accent per card, from the site's palette, in the order the cards come.
   Whole class strings, so Tailwind can see every one of them. */
const ACCENTS = [
  {
    chip: "bg-signal/12 text-signal ring-signal/35 shadow-[0_0_28px_-6px_var(--color-signal)]",
    badge: "bg-signal/15 text-signal",
  },
  {
    chip: "bg-vivid/25 text-electric ring-vivid/55 shadow-[0_0_28px_-6px_var(--color-vivid)]",
    badge: "bg-vivid/30 text-electric",
  },
  {
    chip: "bg-electric/12 text-electric ring-electric/35 shadow-[0_0_28px_-6px_var(--color-electric)]",
    badge: "bg-electric/15 text-electric",
  },
  {
    chip: "bg-rust/12 text-rust ring-rust/35 shadow-[0_0_28px_-6px_var(--color-rust)]",
    badge: "bg-rust/15 text-rust",
  },
] as const;

const CUSTOM_CHIP =
  "bg-flare/10 text-flare ring-flare/30 shadow-[0_0_28px_-6px_var(--color-flare)]";

export function TopupPackages() {
  const [state, formAction] = useActionState<WalletState, FormData>(
    startTopup,
    { status: "idle" },
  );

  return (
    <>
      <form
        action={formAction}
        className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {PACKAGES.map((pkg, i) => (
          <PackageCard
            key={pkg.points}
            pkg={pkg}
            accent={ACCENTS[i % ACCENTS.length]}
          />
        ))}
      </form>

      <CustomAmount action={formAction} />

      {state.status === "error" && (
        <p role="alert" className="text-rust mt-4 text-sm font-medium">
          {state.message}
        </p>
      )}
    </>
  );
}

function PackageCard({
  pkg,
  accent,
}: {
  pkg: Package;
  accent: (typeof ACCENTS)[number];
}) {
  const { pending, data } = useFormStatus();
  /* The card that was pressed says so; the others only dim. */
  const mine = pending && data?.get("points") === String(pkg.points);

  const pct = discountPct(pkg.points);
  const price = priceMnt(pkg.points);
  const face = faceMnt(pkg.points);
  const popular = Boolean(pkg.tag);

  return (
    <button
      type="submit"
      name="points"
      value={pkg.points}
      disabled={pending}
      className={`group relative flex h-full w-full cursor-pointer flex-col rounded-2xl border p-5 text-left transition duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal disabled:cursor-wait disabled:opacity-60 disabled:hover:translate-y-0 ${
        popular
          ? "border-vivid/55 from-vivid/18 via-raise/70 to-surface hover:border-vivid bg-linear-to-b shadow-[0_24px_60px_-28px_var(--color-vivid)]"
          : "border-line from-raise/70 to-surface hover:border-line-strong bg-linear-to-b"
      }`}
    >
      <span className="flex items-start justify-between gap-3">
        <Chip className={accent.chip}>
          <CoinIcon />
        </Chip>
        <span className="flex flex-wrap justify-end gap-1.5">
          {pkg.tag && (
            <span className="border-line-strong bg-ground/50 text-ink rounded-full border px-2.5 py-1 text-[0.625rem] font-semibold tracking-wide">
              ★ {pkg.tag}
            </span>
          )}
          {pct > 0 && (
            <span
              data-numerals
              className={`rounded-full px-2.5 py-1 text-[0.625rem] font-bold ${accent.badge}`}
            >
              {t.account.discountOff(pct)}
            </span>
          )}
        </span>
      </span>

      <span data-numerals className="text-ink-soft mt-6 block text-sm font-medium">
        {pts(pkg.points)} {t.common.point}
      </span>
      <span className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
        <span
          data-numerals
          className="text-ink text-[1.75rem] leading-none font-semibold tracking-[-0.03em]"
        >
          {groupNumber(price)}₮
        </span>
        {pct > 0 && (
          <s data-numerals className="text-faint text-sm">
            {groupNumber(face)}₮
          </s>
        )}
      </span>

      {/* A label shaped like a button, inside the button: the whole card is
          the target, and this is what says so. */}
      <span
        className={`mt-6 flex h-11 items-center justify-center rounded-xl text-sm font-semibold transition-colors ${
          popular
            ? "bg-ink text-ground group-hover:bg-signal"
            : "border-line-strong bg-ground/40 text-ink group-hover:border-signal group-hover:text-signal border"
        }`}
      >
        {mine ? t.account.topupPending : t.account.topupCta}
      </span>

      <span
        data-numerals
        className="border-line text-muted mt-5 flex items-center gap-2 border-t pt-4 text-xs"
      >
        <CheckIcon />
        {pct > 0 ? t.account.saves(groupNumber(face - price)) : t.home.pointNote}
      </span>
    </button>
  );
}

/** Any number of points, priced as it is typed. */
function CustomAmount({ action }: { action: (formData: FormData) => void }) {
  const [value, setValue] = useState("");
  const points = value === "" ? Number.NaN : Number(value);
  const valid = isTopupPoints(points);
  const pct = valid ? discountPct(points) : 0;

  return (
    <form
      action={action}
      className="border-line from-raise/70 to-surface mt-4 flex flex-col gap-4 rounded-2xl border bg-linear-to-r p-5 md:flex-row md:items-center md:gap-6"
    >
      <div className="flex items-center gap-3 md:w-52 md:shrink-0">
        <Chip className={CUSTOM_CHIP}>
          <PlusIcon />
        </Chip>
        <div className="min-w-0">
          <p className="text-ink text-sm font-semibold">
            {t.account.customTitle}
          </p>
          <p data-numerals className="text-muted text-xs">
            {t.account.customRange(
              pts(MIN_TOPUP_POINTS),
              pts(MAX_TOPUP_POINTS),
            )}
          </p>
        </div>
      </div>

      <label className="border-line-strong bg-ground/50 focus-within:border-signal flex h-12 min-w-0 flex-1 items-center gap-3 rounded-xl border px-4 transition-colors">
        <span className="sr-only">{t.account.customLabel}</span>
        <input
          type="number"
          name="points"
          inputMode="numeric"
          min={MIN_TOPUP_POINTS}
          max={MAX_TOPUP_POINTS}
          step={1}
          required
          placeholder="100"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          data-numerals
          className="text-ink placeholder:text-faint w-full min-w-0 [appearance:textfield] bg-transparent text-lg font-medium outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <span className="text-muted text-sm">{t.common.point}</span>
      </label>

      <div
        aria-live="polite"
        className="flex min-h-7 items-baseline gap-2 md:w-52 md:shrink-0 md:justify-end"
      >
        {valid ? (
          <>
            {pct > 0 && (
              <span
                data-numerals
                className="bg-signal/15 text-signal self-center rounded-full px-2.5 py-1 text-[0.625rem] font-bold"
              >
                {t.account.discountOff(pct)}
              </span>
            )}
            <span
              data-numerals
              className="text-ink text-xl font-semibold tracking-[-0.02em]"
            >
              {groupNumber(priceMnt(points))}₮
            </span>
            {pct > 0 && (
              <s data-numerals className="text-faint text-xs">
                {groupNumber(faceMnt(points))}₮
              </s>
            )}
          </>
        ) : (
          <span className="text-faint text-xl">—</span>
        )}
      </div>

      <CustomSubmit disabled={!valid} />
    </form>
  );
}

function CustomSubmit({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      className="bg-signal text-ground hover:bg-flare focus-visible:outline-signal h-12 shrink-0 cursor-pointer rounded-xl px-6 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40 md:w-40"
    >
      {pending ? t.account.topupPending : t.account.topupCta}
    </button>
  );
}

function Chip({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  return (
    <span
      aria-hidden
      className={`grid size-10 shrink-0 place-items-center rounded-xl ring-1 ${className}`}
    >
      {children}
    </span>
  );
}

function CoinIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    >
      <circle cx="10" cy="10" r="7" />
      <circle cx="10" cy="10" r="3.6" opacity=".55" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    >
      <path d="M10 4.5v11M4.5 10h11" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="text-signal size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  );
}
