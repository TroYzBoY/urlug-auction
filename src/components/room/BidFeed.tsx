"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { t } from "@/lib/copy";
import { wallClock } from "@/lib/format";
import type { Bid } from "@/lib/types";

/**
 * A row's identity across the moment the server confirms it.
 *
 * Your own press shows the instant you tap, under a local id, and the server's
 * copy arrives a moment later under its own. Keyed by id, the list would drop
 * the first row and slide a second one in — the list grew, shrank and jumped
 * on every press. Your count after the press is the same on both copies, and
 * unique among your presses, so the row stays put and only its details
 * settle. Everyone else's presses only ever arrive from the server.
 */
function rowKey(bid: Bid): string {
  return bid.isYou ? `you-${bid.points}` : bid.id;
}

/** Who the lot went to. */
export interface FeedWinner {
  paddle: string;
  /** Display name, already "Та" for the viewer. */
  name: string;
  isYou: boolean;
}

/**
 * The presses, newest first, exactly as the server accepted them — each with
 * the presser's own count after it, so the list says who pressed how often.
 *
 * Once the lot is sold the winner goes on a line of its own above the list,
 * and their last press is tagged where it actually is. The list itself is
 * never reordered: when an instant winner is someone other than the last
 * presser, the feed must still say who pressed when.
 */
export function BidFeed({
  bids,
  winner = null,
}: {
  bids: Bid[];
  winner?: FeedWinner | null;
}) {
  /* The bid at the top when the feed opened. Only bids that arrive after it
     get the shine, so the feed does not greet a page load with one. */
  const [firstKey] = useState(bids[0] ? rowKey(bids[0]) : undefined);

  /* The winner's last press: their first appearance, newest first. */
  const winningBid = winner
    ? bids.find((b) => b.paddle === winner.paddle)
    : undefined;
  const winningId = winningBid?.id;

  return (
    <section aria-label={t.room.feed}>
      <div className="border-line flex items-baseline justify-between gap-4 border-b pb-2.5">
        <p className="eyebrow">{t.room.feed}</p>
        <p className="eyebrow flex items-center gap-1.5">
          <span
            aria-hidden
            className="bg-olive size-1.5 animate-pulse rounded-full"
          />
          {t.room.connected}
        </p>
      </div>

      {winner && (
        <div className="bg-flare/10 border-flare/30 mt-2 flex items-center justify-between gap-3 rounded-sm border px-2 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="eyebrow text-flare shrink-0">
              {t.room.feedWinner}
            </span>
            <span
              className={`truncate text-sm font-bold ${
                winner.isYou ? "text-flare" : "text-ink"
              }`}
            >
              {winner.name}
            </span>
          </div>
        </div>
      )}

      {bids.length === 0 ? (
        <p className="text-faint py-6 text-sm">{t.room.feedEmpty}</p>
      ) : (
        /* `layoutScroll`: the rows below a new one glide down rather than
           jump, measured correctly even when the list is scrolled. */
        <motion.ol
          layoutScroll
          aria-live="polite"
          className="scroll-quiet max-h-72 overflow-y-auto pr-1 lg:max-h-96"
        >
          <AnimatePresence initial={false}>
            {bids.map((bid, i) => (
              <motion.li
                key={rowKey(bid)}
                layout="position"
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                /* Every row has the same padding; only the newest one is
                   coloured. A padding that moved with the top row nudged each
                   row's text sideways as the next press pushed it down. */
                className={`relative flex items-center justify-between gap-3 overflow-hidden rounded-sm border-b px-2 py-2.5 transition-colors duration-300 ${
                  i === 0 && !winner
                    ? "bg-flare/10 border-flare/30"
                    : "border-line bg-transparent"
                }`}
              >
                {i === 0 && rowKey(bid) !== firstKey && (
                  <span aria-hidden className="feed-shine" />
                )}
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    data-numerals
                    className={`text-sm font-semibold ${
                      bid.isYou ? "text-flare font-bold" : "text-ink-soft"
                    }`}
                  >
                    {bid.isYou ? t.room.you : bid.name}
                  </span>
                  <span className="eyebrow border-line shrink-0 border px-1.5 py-0.5 text-[0.5625rem]">
                    {bid.round} {t.room.round.toLowerCase()}
                  </span>
                  {bid.id === winningId && (
                    <span className="eyebrow text-flare border-flare/40 shrink-0 border px-1.5 py-0.5 text-[0.5625rem]">
                      {t.room.feedWinner}
                    </span>
                  )}
                </div>

                {/* When, not how many: nobody's count of presses is shown. */}
                <p
                  data-numerals
                  className="text-muted shrink-0 text-right text-xs"
                >
                  {wallClock(bid.at)}
                </p>
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ol>
      )}
    </section>
  );
}
