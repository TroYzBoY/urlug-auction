"use client";

import { useSyncExternalStore } from "react";
import { roundSpec, type RoundSpec } from "@/lib/auction";
import { RollingNumber } from "@/components/site/RollingNumber";
import { useLivePrices } from "./useLivePrices";

/**
 * The moving parts of a live lot's card: its head count and bid clock.
 *
 * Both render exactly what the server rendered during hydration (the clock's
 * server snapshot is null), then start moving — so a page that is read before
 * JavaScript arrives, or without it, shows the rendered count, and nothing
 * flickers or mismatches on the way in.
 */

/* One shared ticker per interval, however many cards read it. */
const clocks = new Map<
  number,
  { subscribe: (fn: () => void) => () => void; now: () => number }
>();

function clock(ms: number) {
  let c = clocks.get(ms);
  if (!c) {
    let now = Date.now();
    let timer = 0;
    const fns = new Set<() => void>();
    c = {
      subscribe(fn) {
        fns.add(fn);
        if (fns.size === 1) {
          now = Date.now();
          timer = window.setInterval(() => {
            now = Date.now();
            for (const f of fns) f();
          }, ms);
        }
        return () => {
          fns.delete(fn);
          if (!fns.size) window.clearInterval(timer);
        };
      },
      now: () => now,
    };
    clocks.set(ms, c);
  }
  return c;
}

/** The time, refreshed every `ms`; null on the server and while hydrating. */
function useNow(ms: number): number | null {
  const c = clock(ms);
  return useSyncExternalStore(c.subscribe, c.now, () => null);
}

/**
 * How many people have pressed on a live lot, rising as the poll brings them
 * in. Starts from the count the page was rendered with, so it paints at once.
 */
export function LiveParticipants({
  lotId,
  initial,
}: {
  lotId: string;
  initial: number;
}) {
  const live = useLivePrices().get(lotId);
  return <RollingNumber value={live?.participants ?? initial} />;
}

/**
 * A hairline along the foot of the photograph showing how much of the bid
 * clock is left — it empties, turns to the hot clock's rust in the last fifth,
 * and fills again when somebody bids. Nothing until the first poll, since the
 * page render does not carry the clock.
 */
export function BidClockBar({
  lotId,
  rounds,
}: {
  lotId: string;
  /** The lot's own schedule; the house's when absent. */
  rounds?: readonly RoundSpec[];
}) {
  const live = useLivePrices().get(lotId);
  const now = useNow(250);
  if (!live || now === null) return null;

  const total = roundSpec(live.round, rounds).bidClockSec * 1000;
  const frac = Math.max(0, Math.min(1, (live.bidClockEndsAt - now) / total));

  return (
    <span
      aria-hidden
      className="card-clock"
      data-hot={frac <= 0.2 || undefined}
    >
      <span style={{ transform: `scaleX(${frac})` }} />
    </span>
  );
}
