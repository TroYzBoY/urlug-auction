"use client";

import { Spinner } from "@/components/site/Spinner";
import { t } from "@/lib/copy";
import type { Bid } from "@/lib/types";

/** How many of the last pressers the panel goes over. */
const SHOWN = 3;

/**
 * The last few people to press, most recent first, each with their count.
 *
 * The feed is newest first, so a presser's first appearance in it is their
 * last press — the one that counts, since the last presser takes the lot.
 */
function standings(bids: readonly Bid[]): Bid[] {
  const seen = new Map<string, Bid>();
  for (const bid of bids) {
    if (!seen.has(bid.paddle)) seen.set(bid.paddle, bid);
    if (seen.size === SHOWN) break;
  }
  return [...seen.values()];
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE MOMENT A LOT CLOSES
 *
 * Takes the bid panel's place from the moment the final clock reaches zero on
 * THIS screen until the server's answer lands over the stream — usually under
 * a second. The server names the winner in the same instant it closes the lot,
 * so there is nothing else to wait for. The button is already gone because the
 * server refuses a late press regardless.
 *
 * What it shows is a loading screen over the leading bids: a sweeping bar, a
 * band passing down the list, each row lighting in turn. That is decoration,
 * and it is decoration over the REAL standing bids — the room already shows
 * every one of them in the feed — under a plain "Loading…" headline. It does not pretend to a progress figure or to
 * steps being ticked off, because there are none to report.
 *
 * `role="status"` because it replaces a panel somebody may have had focus in;
 * the motion is aria-hidden and stops for prefers-reduced-motion (globals.css),
 * leaving the text, which was always the content.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function DecisionPanel({ bids }: { bids: readonly Bid[] }) {
  const leading = standings(bids);

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-line bg-surface/95 short:pt-3 flex flex-1 flex-col justify-center border-t px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:block lg:border lg:p-6"
    >
      <div className="flex items-center gap-2.5">
        <Spinner className="size-4" />
        <p className="eyebrow text-flare">{t.room.closing}</p>
      </div>
      <p className="text-ink short:text-sm mt-2 text-base leading-snug font-medium">
        {t.room.closingBody}
      </p>

      {leading.length > 0 && (
        <div className="border-line bg-ground/60 relative mt-3 overflow-hidden border">
          {/* An indeterminate bar: it says "working", and claims no amount. */}
          <div aria-hidden className="bg-line relative h-0.5 overflow-hidden">
            <span className="animate-decision-sweep bg-flare absolute inset-y-0 left-0 w-2/5" />
          </div>

          <p className="eyebrow text-faint px-3 pt-2.5">
            {t.room.decisionStandings}
          </p>
          <ol className="pb-1.5">
            {leading.map((bid, i) => (
              <li
                key={bid.paddle}
                className="animate-decision-row text-ink-soft flex items-baseline justify-between gap-3 px-3 py-1.5 text-sm"
                style={{ animationDelay: `${i * 0.35}s` }}
              >
                <span className="flex min-w-0 items-baseline gap-2.5">
                  <span data-numerals className="text-faint w-3 text-xs">
                    {i + 1}
                  </span>
                  <span className="truncate font-medium">
                    {bid.isYou ? t.room.you : bid.name}
                  </span>
                </span>
                <span data-numerals className="shrink-0 font-semibold">
                  {t.room.times(bid.points)}
                </span>
              </li>
            ))}
          </ol>

          {/* The band passing down the list. */}
          <span
            aria-hidden
            className="animate-decision-scan via-flare/10 pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-linear-to-b from-transparent to-transparent"
          />
        </div>
      )}

      <p className="text-muted mt-3 text-xs leading-relaxed">
        {t.room.closingWait}
      </p>
    </div>
  );
}
