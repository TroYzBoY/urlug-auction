"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Header } from "@/components/site/Header";
import { RollingNumber } from "@/components/site/RollingNumber";
import { LiveDot } from "@/components/lot/LotCard";
import { LotPlate } from "@/components/lot/LotPlate";
import type { BidResult } from "@/lib/api";
import { ROUND_TIME_SCALE, TOTAL_ROUNDS } from "@/lib/auction";
import { t } from "@/lib/copy";
import { coverOf, type RoomState } from "@/lib/types";
import { BidClock } from "./BidClock";
import { BidFeed } from "./BidFeed";
import { BidPanel } from "./BidPanel";
import { DecisionPanel } from "./DecisionPanel";
import { LotDetails } from "./LotDetails";
import { RoundTimer } from "./RoundTimer";
import { WinnerReveal, buzz } from "./RoomEffects";
import { useAuctionRoom } from "./useAuctionRoom";
import { useFocusMode } from "./useFocusMode";

/** How often a room whose clock is out asks for the result, and for how long. */
const CLOSING_ASK_MS = 1_500;
const CLOSING_MAX_ASKS = 20;

/**
 * Sends one press. A plain request rather than a Server Function: Next runs a
 * client's Server Functions one after another, so a quick second press used
 * to wait for the first one's whole round trip (src/lib/press.ts).
 */
async function submitBid(
  lotId: string,
  idempotencyKey: string,
): Promise<BidResult> {
  try {
    const res = await fetch(`/api/room/${encodeURIComponent(lotId)}/press`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idempotencyKey }),
      cache: "no-store",
    });
    return (await res.json()) as BidResult;
  } catch {
    return { ok: false, reason: "error" };
  }
}

/** What the presser is told when the server turns a press down. */
const REJECTION_COPY: Record<string, string> = {
  "round-closed": t.room.rejectClosed,
  "not-registered": t.room.rejectSignIn,
  "not-verified": t.room.rejectVerify,
  "insufficient-funds": t.room.rejectFunds,
  suspended: t.room.rejectSuspended,
  error: t.room.rejectError,
};

export function AuctionRoom({
  initialState,
  viewerPaddle,
  viewerName,
  canBid,
  balancePts,
}: {
  initialState: RoomState;
  /** null when signed out. The identity the lead is decided on. */
  viewerPaddle: string | null;
  /** null when signed out. What an optimistic bid of theirs shows. */
  viewerName: string | null;
  /** Signed in, verified and not suspended. The server checks this too. */
  canBid: boolean;
  /** The viewer's points. 0 when signed out. Every press spends from them. */
  balancePts: number;
}) {
  const {
    state,
    spec,
    isYourLead,
    leaderName,
    applyOptimistic,
    rollback,
    refetch,
  } = useAuctionRoom(initialState, viewerPaddle, viewerName);
  const lot = state.lot;
  const [focus, setFocus] = useFocusMode();

  const [rejection, setRejection] = useState<string | null>(null);

  /*
   * The balance as the last press left it. Each answer carries it, so the room
   * no longer re-renders the page to learn it. Kept against the balance the
   * page was rendered with: a fresh render (a top-up elsewhere, a navigation)
   * brings a new prop, and that wins.
   */
  const [pressed, setPressed] = useState<{ from: number; pts: number } | null>(
    null,
  );
  const balance =
    pressed && pressed.from === balancePts ? pressed.pts : balancePts;

  /*
   * Optimistic pressing: the press is applied on the click frame so the count,
   * the lead and the clock move immediately, and the network call follows.
   * `submitBid` asks the server, which charges and records it under a row
   * lock, so a rejection here is a real one, and rolls the press back.
   *
   * The idempotency key is generated once per attempt and travels with it. If
   * the connection drops after the server committed but before the response
   * arrived, the retry resolves to the press that already landed instead of
   * charging a second one.
   */
  function attemptPress() {
    const bidId = applyOptimistic();
    const idempotencyKey = crypto.randomUUID();
    setRejection(null);

    void submitBid(lot.id, idempotencyKey).then((res) => {
      if (res.ok) {
        setPressed({ from: balancePts, pts: res.balancePts });
      } else {
        rollback(bidId);
        setRejection(REJECTION_COPY[res.reason] ?? t.room.rejectError);
      }
    });
  }

  /*
   * Which deadlines have run out on THIS screen, by value.
   *
   * Kept by value rather than as a flag so it clears itself: a bid that lands in
   * the last instant arrives as a new `bidClockEndsAt`, which no longer matches,
   * and the room is live again without anything having to reset it.
   */
  const [expiredBidClock, setExpiredBidClock] = useState<number | null>(null);
  const [expiredRound, setExpiredRound] = useState<number | null>(null);

  /*
   * Both clocks call these when they reach zero. They do not decide anything —
   * they reconnect the stream, and the server's first message is the truth. The
   * normal path is that the push has already arrived and they never fire.
   */
  const bidClockExpired = useCallback(() => {
    setExpiredBidClock(state.bidClockEndsAt);
    refetch();
  }, [state.bidClockEndsAt, refetch]);
  const roundExpired = useCallback(() => {
    setExpiredRound(state.roundEndsAt);
    refetch();
  }, [state.roundEndsAt, refetch]);

  const frozen = state.outcome !== "running";

  /*
   * The last round's clock has hit zero here and the server has not said so yet.
   *
   * In rounds 1–5 a clock reaching zero moves the sale up a round; in round 6
   * there is nowhere to move, so it ends the lot (auction-engine.ts), and the
   * server names the winner in that same instant. The gap before the push is
   * usually well under a second, but for that second the room used to show 0.0
   * above a live bid button the server would refuse. It now shows that the
   * result is on its way, and the result replaces it the moment it arrives.
   */
  const closing =
    state.outcome === "running" &&
    state.round >= TOTAL_ROUNDS &&
    (expiredBidClock === state.bidClockEndsAt ||
      expiredRound === state.roundEndsAt);

  /*
   * The winner is announced from the server's answer, and the server settles a
   * lot the moment it is read after its clock ran out — it does not wait for
   * the ticker. So while this screen says the clock is out and the result has
   * not come, it asks again every second and a half. That covers a phone
   * clock a little ahead of the server's (the first ask lands just before the
   * deadline) and a push that never arrives. It stops when the result lands, a
   * last-instant press reopens the lot, or after half a minute.
   */
  useEffect(() => {
    if (!closing) return;
    let asks = 0;
    const timer = setInterval(() => {
      asks += 1;
      if (asks > CLOSING_MAX_ASKS) {
        clearInterval(timer);
        return;
      }
      refetch();
    }, CLOSING_ASK_MS);
    return () => clearInterval(timer);
  }, [closing, refetch]);

  /*
   * Focus mode is for BIDDING. Once there is nothing left to bid on, the room
   * goes back to its full self whatever the preference says: focus mode hides
   * the header, and a bidder looking at a result needs the way out of the room
   * and the name of what they just won or lost more than a bigger clock. The
   * preference itself is untouched, so the next live lot opens focused again.
   */
  const focused = focus && !frozen && !closing;

  /*
   * The lot's photograph — phones only, and only while bids are being taken.
   *
   * A phone shows the picture, the clocks and the bid button, and the words go
   * behind "Дэлгэрэнгүй". The standing price and leader ride on the picture
   * rather than taking a row of their own, which is the row the picture needs.
   * Focus mode keeps its bare clock, and a closed lot gives the space back to
   * the bid history, as before.
   */
  const showPicture = !focused && !frozen && !closing;
  const cover = coverOf(lot);

  /* With no bid panel to show, the wait takes the rest of a phone screen
     rather than sitting at the foot of an empty one. The result does not: it
     sits at the foot at its own height, and the bid history above it gets the
     space instead (see the feed below). */
  const panelFills = closing;

  const bidClockTotalMs = spec.bidClockSec * 1000;

  /*
   * The room's signals (RoomEffects). All of them key off a CHANGE seen on
   * this screen, never off the state a page loaded into: opening a lot you
   * already won, or one already past its first bid, does not reveal, flash or
   * buzz.
   *
   *   flash   a light behind the count whenever it moves
   *   reveal  the winner's name in the middle of the screen, with small
   *           sparks, for five seconds once the lot closes — for everyone in
   *           the room, not only the winner
   *   buzz    a double pulse when somebody presses after them, and a longer
   *           one when they win — on phones that have a vibrator
   *
   * A press the server rejects rolls the lead back too, and that is not being
   * overtaken, so it does not buzz: the rejection message is the feedback.
   */
  const [initialPts] = useState(state.currentPts);
  const [initialOutcome] = useState(state.outcome);
  const justSold = state.outcome === "sold" && initialOutcome !== "sold";
  const youJustWon = justSold && isYourLead;
  const wasLeading = useRef(isYourLead);

  /*
   * The reveal opens the moment the last clock reaches zero here — "Ялагч",
   * the name to follow — and the server's result fills the name in. Only once
   * somebody has pressed: a lot nobody pressed has no winner to wait for.
   *
   * The name is the server's and nobody else's. Until it lands the reveal
   * names nobody, because who pressed last is not always who takes the lot.
   * A press landing in the final instant reopens the lot, and the reveal
   * closes again with `closing`. Shown once; it does not come back.
   */
  const [revealDone, setRevealDone] = useState(false);
  const endReveal = useCallback(() => setRevealDone(true), []);
  const revealing =
    !revealDone && (justSold || (closing && state.leader !== null));

  useEffect(() => {
    if (
      wasLeading.current &&
      !isYourLead &&
      state.outcome === "running" &&
      !rejection
    ) {
      buzz([70, 50, 70]);
    }
    wasLeading.current = isYourLead;
  }, [isYourLead, state.outcome, rejection]);

  useEffect(() => {
    if (youJustWon) buzz([120, 60, 120, 60, 260]);
  }, [youJustWon]);
  const roundTotalMs = (spec.durationMin * 60_000) / ROUND_TIME_SCALE;

  return (
    /*
     * Phones: exactly one screen. The room is a column the height of the
     * dynamic viewport — header, the console, and the bid panel as the last
     * row IN the flow. The panel used to be `position: fixed` over a padded
     * page, which fitted only while the panel stayed its usual height; every
     * line it grew by (you lead, late entry, a rejection) slid over the price.
     * In the flow it pushes instead, and if a very short screen still cannot
     * hold everything, the console scrolls under a panel that never moves.
     *
     * From lg up the page flows as before: two columns, sticky sidebar.
     *
     * ⚠ If any animation is ever put back on this element, it must be OPACITY
     * ONLY. No transform or filter here — no entrance animation at all, in fact:
     * the price and the bid button should be legible on the frame they arrive,
     * because a five-second clock may already be running.
     */
    <div className="bg-ground text-ink flex h-dvh flex-col lg:block lg:h-auto lg:min-h-dvh">
      {/* Focus mode drops the site header; the toggle below is the way back. */}
      {!focused && <Header minimal />}

      {/*
        The room is deliberately spare: no catalogue facts and no prose note on
        the page. Those open in a sheet (LotDetails), and in full on the
        catalogue page (LotPreview). What is left is the console a bidder acts
        on — the two timers, the price, the panel, and on a phone the picture —
        and focus mode takes away the rest of the words as well.
      */}
      <main
        id="main"
        className={`gutter flex min-h-0 flex-1 flex-col lg:block lg:pb-16 ${
          focused ? "pt-3 lg:pt-6" : "pt-3 sm:pt-5 lg:pt-8"
        }`}
      >
        <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start lg:gap-10">
          {/* ── Left: identity, the two clocks, price, feed ──────────────── */}
          <div
            className={`scroll-quiet flex min-h-0 flex-col overflow-y-auto pb-3 lg:overflow-visible lg:pb-0 ${
              panelFills ? "flex-none" : "flex-1"
            } ${focused ? "gap-3" : "short:gap-2.5 gap-3.5 lg:gap-6"}`}
          >
            {/* Identity — one status line and the name. The maker and year
                are the first thing to go when the screen is short. */}
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-3">
                <p className="eyebrow flex min-w-0 items-center gap-2">
                  {!frozen && !closing && <LiveDot />}
                  <span
                    className={
                      closing ? "text-flare" : frozen ? "" : "text-rust"
                    }
                  >
                    {closing
                      ? t.room.closingTag
                      : frozen
                        ? state.outcome === "sold"
                          ? t.room.sold
                          : t.room.unsold
                        : t.room.live}
                  </span>
                  <span aria-hidden className="text-line-strong">
                    /
                  </span>
                  <span className="truncate">{lot.code}</span>
                </p>
                {!frozen && !closing && (
                  <FocusToggle on={focus} onChange={setFocus} />
                )}
              </div>
              {/* In focus mode the name leaves the screen but not the page:
                  it is still the heading a screen reader lands on. So it does
                  on a phone showing the picture, where it moves into the
                  details sheet. */}
              <h1
                className={
                  focused
                    ? "sr-only"
                    : `mt-1.5 truncate text-lg leading-tight font-medium tracking-[-0.03em] sm:text-2xl lg:overflow-visible lg:whitespace-normal ${
                        showPicture ? "max-lg:sr-only" : ""
                      }`
                }
              >
                {lot.title}
              </h1>
              {!focused && (
                <p
                  className={`text-muted short:hidden mt-0.5 text-sm ${
                    showPicture ? "max-lg:hidden" : ""
                  }`}
                >
                  {lot.maker} · {lot.year}
                </p>
              )}
              {/* Wherever there is no picture to carry the button. */}
              {!focused && (
                <LotDetails
                  lot={lot}
                  variant="link"
                  className={`short:mt-1.5 mt-2 ${showPicture ? "max-lg:hidden" : ""}`}
                />
              )}
            </div>

            {/*
              The picture takes whatever height the phone has left once the
              clocks and the panel are placed, down to a strip on the shortest
              screens — it gives way before the clock does.

              ⚠ The count here is a `div` live region, not the row's `p`: only
              one of the two is ever displayed, so only one is announced, and
              the e2e suite locates the row's by that `p`.
            */}
            {showPicture && (
              <div className="border-line short:min-h-24 relative isolate min-h-28 flex-1 overflow-hidden border lg:hidden">
                <div className="absolute inset-0">
                  <LotPlate
                    category={lot.category}
                    image={cover?.url}
                    alt={cover?.alt || lot.title}
                    ratio="size-full"
                    sizes="100vw"
                  />
                </div>
                <div
                  aria-hidden
                  className="from-ground via-ground/75 absolute inset-x-0 bottom-0 h-3/4 bg-linear-to-t to-transparent"
                />

                <LotDetails
                  lot={lot}
                  variant="chip"
                  className="absolute top-2.5 right-2.5"
                />

                {/* On a short screen the picture is a strip, and the labels
                    go so the figures stay clear of the button above them. */}
                <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 px-3.5 pb-3">
                  <div className="shrink-0">
                    <p className="eyebrow short:hidden">
                      {t.room.totalPresses}
                    </p>
                    <div
                      aria-live="polite"
                      aria-atomic="true"
                      className="display text-ink short:mt-0 short:text-[1.875rem] relative isolate mt-1 text-[clamp(1.875rem,8.5vw,2.5rem)] leading-none"
                    >
                      {state.currentPts !== initialPts && (
                        <span
                          key={state.currentPts}
                          aria-hidden
                          className="price-flash"
                        />
                      )}
                      <RollingNumber value={state.currentPts} />
                      <span className="text-muted ml-1.5 align-baseline text-sm font-normal tracking-normal">
                        {t.room.timesUnit}
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 text-right">
                    <p className="eyebrow short:hidden">{t.room.leader}</p>
                    <p
                      data-numerals
                      className={`short:mt-0 mt-1 truncate text-lg font-medium ${
                        isYourLead ? "text-flare" : "text-ink"
                      }`}
                    >
                      {state.leader
                        ? isYourLead
                          ? t.room.you
                          : leaderName
                        : "—"}
                    </p>
                    {state.hasBid && !isYourLead && (
                      <p className="text-rust mt-0.5 text-xs font-medium">
                        {t.room.outbid}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/*
              The console: bid clock and round clock. Side by side normally, so
              the whole clock situation is one glance; in focus mode the bid
              clock takes the height and the round becomes one row beneath it.

              Only while bids are being taken. Once the lot closes both clocks
              read 00:00 and neither counts towards anything — the round clock
              would even keep running down to a round that will never start —
              and two dead timers beside a result read as a frozen page.
            */}
            {!frozen &&
              !closing &&
              (focused ? (
                /*
                  On a desktop nothing above this has a set height — the page
                  scrolls — so the box takes its own: most of the screen, with
                  a floor and a ceiling. On a phone it shares the screen.
                */
                <div className="short:min-h-28 flex min-h-48 flex-1 flex-col gap-2.5 lg:h-[clamp(20rem,58dvh,40rem)] lg:flex-none">
                  <div className="relative min-h-0 flex-1">
                    <BidClock
                      endsAt={state.bidClockEndsAt}
                      totalMs={bidClockTotalMs}
                      frozen={frozen}
                      onExpire={bidClockExpired}
                      focus
                    />
                  </div>
                  <RoundTimer
                    round={state.round}
                    roundEndsAt={state.roundEndsAt}
                    roundTotalMs={roundTotalMs}
                    frozen={frozen}
                    onExpire={roundExpired}
                    strip
                  />
                </div>
              ) : (
                <div className="grid grid-cols-[1.35fr_1fr] items-stretch gap-2.5 sm:gap-3">
                  <BidClock
                    endsAt={state.bidClockEndsAt}
                    totalMs={bidClockTotalMs}
                    frozen={frozen}
                    onExpire={bidClockExpired}
                  />
                  <RoundTimer
                    round={state.round}
                    roundEndsAt={state.roundEndsAt}
                    roundTotalMs={roundTotalMs}
                    frozen={frozen}
                    onExpire={roundExpired}
                  />
                </div>
              ))}

            {/* Total presses + the last presser. One row; in focus mode a
                smaller one. On a phone showing the picture, the picture
                carries them instead. */}
            <div
              className={`border-line items-end justify-between gap-4 border-b sm:gap-6 ${
                focused ? "pb-3" : "short:pb-2.5 pb-3.5 lg:pb-5"
              } ${showPicture ? "hidden lg:flex" : "flex"}`}
            >
              {/* The count never gives way; a long name does, by truncating —
                  wrapping it onto its own line cost the phone a whole row. */}
              <div className="shrink-0">
                <p className="eyebrow">{t.room.totalPresses}</p>
                {/* The headline number rolls rather than swaps. aria-live sits
                    on the wrapper with plain text, so assistive tech announces
                    "120 удаа" once instead of narrating every digit. */}
                <p
                  aria-live="polite"
                  aria-atomic="true"
                  className={`display text-ink relative isolate leading-none ${
                    focused
                      ? "mt-1.5 text-[clamp(2rem,8vw,2.75rem)]"
                      : "short:mt-1.5 short:text-[2.25rem] mt-2 text-[clamp(2.5rem,9vw,3.75rem)]"
                  }`}
                >
                  {/* Keyed on the count, so each new press remounts it and
                      the flash plays again. Behind the digits, never over
                      them. */}
                  {state.currentPts !== initialPts && (
                    <span
                      key={state.currentPts}
                      aria-hidden
                      className="price-flash"
                    />
                  )}
                  <RollingNumber value={state.currentPts} />
                  <span className="text-muted ml-2 align-baseline text-base font-normal tracking-normal">
                    {t.room.timesUnit}
                  </span>
                </p>
              </div>

              <div className="min-w-0 text-right">
                {/* Once sold this is the winner, whoever pressed last. */}
                <p className="eyebrow">
                  {state.outcome === "sold" ? t.room.winner : t.room.leader}
                </p>
                <p
                  data-numerals
                  className={`truncate font-medium ${
                    focused
                      ? "mt-1.5 text-xl"
                      : "short:mt-1.5 short:text-xl mt-2 text-2xl"
                  } ${isYourLead ? "text-flare" : "text-ink"}`}
                >
                  {state.leader ? (isYourLead ? t.room.you : leaderName) : "—"}
                </p>
                {state.hasBid && !isYourLead && !frozen && (
                  <p className="text-rust mt-1 text-xs font-medium">
                    {t.room.outbid}
                  </p>
                )}
                {closing && isYourLead && (
                  <p className="text-flare mt-1 text-xs font-medium">
                    {t.room.closingYouLast}
                  </p>
                )}
              </div>
            </div>

            {/* While bidding the feed is richness, not a control — kept on the
                desktop where there is room beneath the fold, dropped on phones
                and in focus mode where it would only push the console around.
                Once the lot is decided there is no console left to push, and
                the history is what a bidder wants to read: phones get it too,
                in the column that scrolls above the result. */}
            {!focused && (
              <div className={frozen ? undefined : "hidden lg:block"}>
                <BidFeed
                  bids={state.bids}
                  winner={
                    state.outcome === "sold" && state.leader
                      ? {
                          paddle: state.leader,
                          name: isYourLead
                            ? t.room.you
                            : (leaderName ?? state.leader),
                          isYou: isYourLead,
                        }
                      : null
                  }
                />
              </div>
            )}
          </div>

          {/* ── Right: the press panel. The last row of the column on phones,
              bled to the screen edges; a sticky sidebar from lg up. Either way
              it is on screen with the clocks, never a scroll away. ────────── */}
          <aside
            className={`-mx-5 md:-mx-10 lg:sticky lg:top-24 lg:mx-0 lg:block ${
              panelFills ? "flex min-h-0 flex-1 flex-col" : "shrink-0"
            }`}
          >
            {closing ? (
              <DecisionPanel bids={state.bids} />
            ) : (
              <BidPanel
                state={state}
                isYourLead={isYourLead}
                leaderName={leaderName}
                canBid={canBid}
                balancePts={balance}
                rejection={rejection}
                onPress={attemptPress}
              />
            )}
          </aside>
        </div>
      </main>

      {revealing && (
        <WinnerReveal
          name={justSold ? (leaderName ?? state.leader) : null}
          isYou={youJustWon}
          onDone={endReveal}
        />
      )}
    </div>
  );
}

/**
 * Focus mode on and off.
 *
 * The label says what pressing it DOES — "Фокус" to go in, "Бүгдийг харах" to
 * come back out — rather than carrying an on/off state a bidder has to decode
 * in the middle of a sale. With the header gone in focus mode this is the only
 * way out, so it stays in the same corner in both states.
 */
function FocusToggle({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      title={on ? undefined : t.room.focusHint}
      className={`eyebrow flex h-8 shrink-0 touch-manipulation items-center gap-1.5 rounded-full border px-3 text-[0.625rem] transition-colors max-[22rem]:px-2.5 ${
        on
          ? "border-flare/60 text-flare hover:border-flare"
          : "border-line-strong/30 text-ink-soft hover:border-accent hover:text-accent"
      }`}
    >
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="size-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      >
        {on ? (
          // Corners pointing out: back to the whole room.
          <path d="M6 2H2v4M10 2h4v4M6 14H2v-4M10 14h4v-4" />
        ) : (
          // Corners pointing in: close in on the clock.
          <path d="M2 6h4V2M14 6h-4V2M2 10h4v4M14 10h-4v4" />
        )}
      </svg>
      {/* Icon only on the narrowest phones, where the long label pushed the
          lot code off the line; the words stay for screen readers. */}
      <span className="max-[22rem]:sr-only">
        {on ? t.room.focusOff : t.room.focusOn}
      </span>
    </button>
  );
}
