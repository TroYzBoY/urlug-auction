import {
  ROUNDS,
  TOTAL_ROUNDS,
  bidClockMs,
  roundEndOffsetMs,
  type RoundSpec,
} from "./auction";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * AUCTION ENGINE — the server's authority over time
 *
 * `src/lib/auction.ts` says what the rules ARE. This says where a given auction
 * has got to, given only the row and the current time. It is pure: no database,
 * no clock of its own, no I/O. That is deliberate — it makes the single most
 * consequential piece of logic in the system testable without a Postgres, and
 * it lets the same function run in three places that must agree:
 *
 *   1. the ticker, persisting round advances and hammers
 *   2. the bid path, deciding which round a bid actually lands in
 *   3. the SSE reader, rendering state that may be a moment ahead of the row
 *
 * ── Why replay rather than "advance one step" ────────────────────────────────
 *
 * The naive version advances a single round per tick. That is correct only
 * while the ticker never misses a beat. Miss ninety seconds — a deploy, a GC
 * pause, a restart — and a naive advance produces a state that never existed:
 * it moves the auction to round 2 at the moment it noticed, when the truth is
 * that round 2's bid clock also expired unanswered and the lot was hammered
 * forty seconds ago.
 *
 * So `settle` replays every boundary in order from where the row left off and
 * stops at the first terminal event, using the timestamp of the EVENT rather
 * than the timestamp of the observation. Downtime cannot change an outcome.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * The clocks decide when pressing stops, and the same instant decides who takes
 * the lot: the instant winner if an admin chose one while it ran, the last
 * presser otherwise (`winnerOf`). Nobody decides anything afterwards, so a lot
 * the clocks have closed is sold or unsold — it never waits.
 *
 * `review` is still a value of the database enum, because Postgres cannot drop
 * one. Nothing writes it any more: a row left there from when an admin named
 * every winner by hand is settled as a lot whose clock has just run out.
 */
export type Outcome = "scheduled" | "running" | "review" | "sold" | "unsold";

/** Every outcome `settle` can return. */
export type LiveOutcome = Exclude<Outcome, "review">;

/** States no clock can move out of. */
export function isTerminal(outcome: Outcome): outcome is "sold" | "unsold" {
  return outcome === "sold" || outcome === "unsold";
}

/** The subset of the `auctions` row the engine reasons about. */
export interface EngineState {
  /** Epoch ms the sale opens. Round boundaries are all measured from here. */
  opensAt: number;
  round: number;
  currentPts: number;
  /** null before the first bid — an unanswered lot goes unsold, not sold. */
  leaderPaddle: string | null;
  /**
   * The instant winner an admin chose while the lot runs, or null. It takes
   * the lot over the last presser the moment the clocks close it; until then
   * nothing a bidder reads carries it.
   */
  designatedPaddle: string | null;
  /** Epoch ms. Reset to the round's full clock by every accepted bid. */
  bidClockEndsAt: number;
  outcome: Outcome;
  /**
   * This lot's six rounds (`roundsOf` on the lot's row). Required, not
   * defaulted: a caller that forgot it would settle a lot the admin gave a
   * ten-minute round on the house's twenty-five, and the two sides of a sale
   * would disagree about when it ends.
   */
  rounds: readonly RoundSpec[];
}

export interface SettledState extends Omit<EngineState, "outcome"> {
  outcome: LiveOutcome;
  /** Epoch ms the current round rolls over. Derived, never stored as truth. */
  roundEndsAt: number;
  /** Epoch ms the terminal event occurred, once outcome is sold/unsold. */
  settledAt: number | null;
  /** Which round the hammer fell in. */
  hammerRound: number | null;
  /** True when settling produced something the caller must persist. */
  changed: boolean;
}

/** Absolute epoch ms at which round `n` ends. */
export function roundEndsAt(
  opensAt: number,
  round: number,
  rounds: readonly RoundSpec[] = ROUNDS,
): number {
  return opensAt + roundEndOffsetMs(round, rounds);
}

/** Absolute epoch ms at which the whole sale ends if nobody is hammered out. */
export function saleEndsAt(
  opensAt: number,
  rounds: readonly RoundSpec[] = ROUNDS,
): number {
  return roundEndsAt(opensAt, TOTAL_ROUNDS, rounds);
}

/**
 * Who takes a lot whose clocks have closed: the instant winner if an admin
 * chose one, the last presser otherwise. Null for a lot nobody pressed.
 */
export function winnerOf(state: EngineState): string | null {
  return state.designatedPaddle ?? state.leaderPaddle;
}

/**
 * Where this auction actually is at `now`.
 *
 * Terminal states are returned untouched: a sold lot does not un-sell because
 * time passed.
 */
export function settle(state: EngineState, now: number): SettledState {
  if (isTerminal(state.outcome)) {
    return {
      ...state,
      outcome: state.outcome,
      roundEndsAt: roundEndsAt(state.opensAt, state.round, state.rounds),
      settledAt: null,
      hammerRound: null,
      changed: false,
    };
  }

  /*
   * Left waiting for a person by an older version. Its pressing stopped long
   * ago, so it is decided now, as if its clock had just run out; the stored
   * stamps of when that happened stand.
   */
  if (state.outcome === "review") {
    const winner = winnerOf(state);
    return {
      ...state,
      outcome: winner ? "sold" : "unsold",
      leaderPaddle: winner,
      roundEndsAt: roundEndsAt(state.opensAt, state.round, state.rounds),
      settledAt: null,
      hammerRound: null,
      changed: true,
    };
  }

  let round = state.round;
  let outcome: LiveOutcome = state.outcome;
  let leaderPaddle = state.leaderPaddle;
  let bidClockEnds = state.bidClockEndsAt;
  let changed = false;
  let settledAt: number | null = null;
  let hammerRound: number | null = null;

  /*
   * The sale has not opened yet. Hold at `scheduled` — a bid before the open is
   * rejected on this, not on a clock comparison the client could get wrong.
   */
  if (now < state.opensAt) {
    return {
      ...state,
      outcome: "scheduled",
      roundEndsAt: roundEndsAt(state.opensAt, round, state.rounds),
      settledAt: null,
      hammerRound: null,
      changed: state.outcome !== "scheduled",
    };
  }

  if (outcome === "scheduled") {
    outcome = "running";
    changed = true;
    // The clock a bidder arriving at the open sees, before anyone has bid.
    bidClockEnds = state.opensAt + bidClockMs(round, state.rounds);
  }

  /*
   * Replay boundaries.
   *
   * Bounded by TOTAL_ROUNDS + 1 iterations, and it stays bounded because every
   * iteration either advances the round by exactly one or terminates — a
   * while(true) over timestamps read from the database is exactly the kind of
   * loop that takes a process down at 3am.
   *
   * A silent lot therefore CASCADES rather than stopping: round 1's five
   * minutes of quiet moves it to round 2's three, then to round 3's one, and
   * so on down to round 6's five seconds. Roughly ten minutes of total silence
   * closes a lot that would otherwise have run for 2h45m, and every one of
   * those steps is a real chance for somebody to bid and reset the clock.
   */
  for (let guard = 0; guard <= TOTAL_ROUNDS + 1; guard++) {
    if (outcome !== "running") break;

    const roundEnds = roundEndsAt(state.opensAt, round, state.rounds);
    /*
     * Whichever clock reaches zero first. Both do the SAME thing — move the
     * sale up a round — so which of the two it was does not change the
     * outcome, only the instant the next round is measured from. That is the
     * whole of the soft/hard distinction:
     *
     *   SOFT — the bid clock. Every bid pushes it back, so it only reaches
     *          zero when the room has gone quiet. Silence costs a gear, not
     *          the lot.
     *   HARD — the round clock. Fixed from the open and unmovable, so the sale
     *          still ends when it was always going to end however the bidding
     *          goes.
     */
    const nextEvent = Math.min(bidClockEnds, roundEnds);
    if (now < nextEvent) break;

    if (round >= TOTAL_ROUNDS) {
      /*
       * There is no round 7 to move up to, so whichever clock ran out, the
       * sale is over — and in the same instant it has its winner, so every
       * reader shows the result without waiting for anything to be written.
       * A lot nobody pressed has nobody to give it to and goes unsold.
       */
      leaderPaddle = winnerOf(state);
      outcome = leaderPaddle ? "sold" : "unsold";
      settledAt = nextEvent;
      hammerRound = round;
      changed = true;
      break;
    }

    round += 1;
    /*
     * The new, shorter clock starts at the boundary that ended the last round —
     * not at `now`, which may be later — so the round's full clock is exactly
     * what bidders were told.
     *
     * `nextEvent`, not `roundEnds`: when it was the SOFT clock that expired,
     * the next round begins at that moment rather than at the round boundary
     * the sale never reached.
     */
    bidClockEnds = nextEvent + bidClockMs(round, state.rounds);
    changed = true;
  }

  return {
    ...state,
    round,
    outcome,
    leaderPaddle,
    bidClockEndsAt: bidClockEnds,
    roundEndsAt: roundEndsAt(state.opensAt, round, state.rounds),
    settledAt,
    hammerRound,
    changed,
  };
}

/**
 * The next moment this auction needs attention, or null if no clock will move
 * it again.
 * The ticker sleeps until the earliest of these across all live lots rather
 * than polling on a fixed interval it has to guess at.
 */
export function nextEventAt(state: SettledState): number | null {
  if (isTerminal(state.outcome)) return null;
  if (state.outcome === "scheduled") return state.opensAt;
  return Math.min(state.bidClockEndsAt, state.roundEndsAt);
}
