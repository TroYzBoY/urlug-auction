import "server-only";
import type { PoolClient } from "pg";
import { getPool, transaction, tryAdvisoryLock } from "./db";
import { roundsOf } from "./auction";
import { settle, type EngineState } from "./auction-engine";
import { persistSettlement } from "./repo/bids";
import { closeBidding } from "./repo/award";
import { publish } from "./realtime";
import { recordDetached } from "./audit";
import { sweep as sweepRateLimits } from "./rate-limit";
import { sweepSessions } from "./session";
import { sweepCodes } from "./sms";
import { expireStaleTopups } from "./repo/topups";
import {
  deliverPending,
  enqueue,
  sweepNotifications,
} from "./repo/notifications";
import { watchersOf } from "./repo/watchlist";
import { t } from "./copy";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TICKER
 *
 * Something has to notice that a clock reached zero when nobody was bidding.
 * Reads settle lazily — every query runs the row through the engine — so the
 * ticker is not what makes the state correct. What it is for:
 *
 *   • persisting transitions, so the stored row does not drift arbitrarily far
 *     from the truth and the catalogue does not advertise a lot that is over
 *   • pushing, so a bidder staring at a 00:00 clock is told the hammer fell
 *     instead of waiting for their next navigation
 *
 * ── One ticker, however many instances ───────────────────────────────────────
 *
 * Elected with a Postgres advisory lock. Without it, four instances each settle
 * the same auction, each publish, and every subscriber gets four notifications
 * per event. The lock lives on a dedicated connection and is released when that
 * connection closes — including if the process is killed — so a crashed leader
 * is replaced within one retry interval rather than deadlocking the fleet.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Arbitrary but fixed. Any other advisory lock in this database must differ. */
const LOCK_KEY = 0x4d41_4930; // "URL0"

/*
 * 250ms. Round 6's bid clock is five seconds, so the hammer must not be
 * announced a whole second late — at that resolution a bidder can watch the
 * clock pass zero and still see the lot as live, which reads as a broken
 * auction. The scan is one indexed query over live lots only.
 */
const INTERVAL_MS = 250;
const RETRY_LOCK_MS = 5_000;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;
/*
 * The notification outbox. Not on the 250ms tick — an SMS gateway round trip
 * takes longer than that, and a delivery pass stacking up behind itself would
 * starve the clock work that actually has a deadline. Five seconds is well
 * inside "felt as immediate" for a text message.
 */
const OUTBOX_INTERVAL_MS = 5_000;

interface TickerHandle {
  timer: ReturnType<typeof setTimeout> | null;
  outboxTimer: ReturnType<typeof setInterval> | null;
  sweepTimer: ReturnType<typeof setInterval> | null;
  lockClient: PoolClient | null;
  stopped: boolean;
}

declare global {
  var __urlugTicker: TickerHandle | undefined;
}

interface DueRow {
  lot_id: string;
  opens_at: Date;
  round: number;
  current_pts: number;
  leader_paddle: string | null;
  designated_paddle: string | null;
  bid_clock_ends_at: Date;
  outcome: EngineState["outcome"];
}

/** A due row re-read under its lock, with the lot's own schedule. */
interface LockedRow extends DueRow {
  round_minutes: number[] | null;
  round_clock_secs: number[] | null;
}

/** The instant winner's paddle, beside the row it belongs to. */
const DESIGNATED_PADDLE =
  "(SELECT paddle FROM users WHERE id = designated_user_id) AS designated_paddle";

/**
 * Settles every auction whose clock is due and returns the lots that changed.
 *
 * Each lot is settled in its own transaction, taking the same `FOR UPDATE` lock
 * the bid path takes. That ordering is what stops the ticker hammering a lot in
 * the same instant a bid lands on it: one of the two waits, and whichever goes
 * second sees the other's result.
 */
export async function settleDueAuctions(now = Date.now()): Promise<string[]> {
  const due = await getPool().query<DueRow>(
    /*
     * Split by outcome rather than OR-ing all three timestamps together. The
     * combined form included `opens_at <= now()`, which is true of every
     * running auction — so the scan returned the whole live catalogue four
     * times a second and leaned on `settle` reporting no change to do nothing
     * with it.
     *
     * `review` is a lot an older version left for a person to decide. Nothing
     * puts one there any more, so in a normal sale there are none; one that is
     * there is due now, and is handed over like any lot that just closed.
     */
    `SELECT lot_id, opens_at, round, current_pts, leader_paddle,
            ${DESIGNATED_PADDLE}, bid_clock_ends_at, outcome
       FROM auctions
      WHERE (outcome = 'scheduled' AND opens_at <= now())
         OR (outcome = 'running'
             AND (bid_clock_ends_at <= now() OR round_ends_at <= now()))
         OR outcome = 'review'`,
  );

  const changed: string[] = [];

  for (const row of due.rows) {
    try {
      const didChange = await transaction(async (client) => {
        // Re-read under the lock: the row may have moved since the scan.
        const fresh = await client.query<LockedRow>(
          `SELECT a.lot_id, a.opens_at, a.round, a.current_pts, a.leader_paddle,
                  ${DESIGNATED_PADDLE}, a.bid_clock_ends_at, a.outcome,
                  l.round_minutes, l.round_clock_secs
             FROM auctions a JOIN lots l ON l.id = a.lot_id
            WHERE a.lot_id = $1 FOR UPDATE OF a`,
          [row.lot_id],
        );
        const r = fresh.rows[0];
        if (!r) return false;

        const live = settle(
          {
            opensAt: r.opens_at.getTime(),
            round: r.round,
            currentPts: r.current_pts,
            leaderPaddle: r.leader_paddle,
            designatedPaddle: r.designated_paddle,
            bidClockEndsAt: r.bid_clock_ends_at.getTime(),
            outcome: r.outcome,
            rounds: roundsOf(r.round_minutes, r.round_clock_secs),
          },
          now,
        );
        if (!live.changed) return false;

        const wasScheduled = r.outcome === "scheduled";
        await persistSettlement(client, r.lot_id, live);

        /*
         * The lot just opened. Everyone following it hears once — for a sale
         * that starts at a fixed time, that message is the difference between
         * taking part and reading the result afterwards.
         */
        if (wasScheduled && live.outcome === "running") {
          const meta = await client.query<{ code: string }>(
            "SELECT code FROM lots WHERE id = $1",
            [r.lot_id],
          );
          const code = meta.rows[0]?.code ?? r.lot_id;
          for (const userId of await watchersOf(r.lot_id)) {
            await enqueue(client, {
              userId,
              channel: "sms",
              kind: "lot.opening",
              body: `${t.brand.name}: ${code} лотын дуудлага худалдаа эхэллээ.`,
              href: `/auction/${r.lot_id}`,
              dedupeKey: `opening:${r.lot_id}`,
            });
          }
        }

        /*
         * Pressing is over and the lot is sold: `closeBidding` hands it to the
         * instant winner an admin chose, or else to the last presser, in this
         * same transaction. The winner's text and everyone else's "decided"
         * line go with it (`grantLot`).
         *
         * A lot nobody pressed goes straight to unsold, with nobody to tell.
         */
        if (live.outcome === "sold") await closeBidding(client, r.lot_id);

        if (live.outcome === "unsold") {
          recordDetached({
            action: `auction.${live.outcome}`,
            targetType: "lot",
            targetId: r.lot_id,
            detail: {
              standingPts: live.currentPts,
              closedInRound: live.hammerRound,
              standingLeader: live.leaderPaddle,
              settledAt: live.settledAt,
            },
          });
        }
        return true;
      });

      if (didChange) changed.push(row.lot_id);
    } catch (err) {
      // One bad lot must not stop the others. The next tick retries it.
      console.error("[ticker] failed to settle", row.lot_id, err);
    }
  }

  for (const lotId of changed) await publish(lotId);
  return changed;
}

async function sweepAll(): Promise<void> {
  /*
   * allSettled, not all: these are independent housekeeping jobs, and one
   * failing must not stop the other three from running for another hour.
   */
  await Promise.allSettled([
    sweepRateLimits(),
    sweepSessions(),
    sweepCodes(),
    expireStaleTopups(),
    sweepNotifications(),
  ]);
}

/**
 * Starts the ticker if this process wins the election. Idempotent — safe to
 * call from instrumentation on every boot, including `next dev`'s reloads.
 */
export async function startTicker(): Promise<void> {
  const handle: TickerHandle = (globalThis.__urlugTicker ??= {
    timer: null,
    outboxTimer: null,
    sweepTimer: null,
    lockClient: null,
    stopped: false,
  });

  if (handle.timer || handle.stopped) return;

  const client = await getPool().connect();
  const won = await tryAdvisoryLock(client, LOCK_KEY);
  if (!won) {
    client.release();
    /*
     * Another instance is the leader. Try again later rather than giving up
     * forever: if the leader is redeployed, this process should take over
     * within one retry interval and not leave the fleet without a ticker.
     */
    handle.timer = setTimeout(() => {
      handle.timer = null;
      void startTicker().catch((err) =>
        console.error("[ticker] election retry failed", err),
      );
    }, RETRY_LOCK_MS);
    return;
  }

  handle.lockClient = client;

  /*
   * ⚠ A checked-out PoolClient emits its OWN errors.
   *
   * The pool's handler in db.ts covers idle clients only, so it does not see
   * this one — and an `error` event with no listener is an uncaught exception.
   * This connection is held for the life of the process, which makes a routine
   * Postgres restart, a failover or a network blip enough to take the whole
   * server down. On the elected leader that is the auction's clock: no round
   * advances and no hammer falls until somebody notices the box is gone.
   *
   * Observed in production as `uncaughtException: Connection terminated
   * unexpectedly`, which is what this handler exists to answer.
   *
   * Recovered rather than merely logged. The advisory lock died with the
   * connection, so this process is no longer the leader whatever it believes —
   * the election has to be re-run, or the fleet is left with no ticker at all.
   */
  client.on("error", (err) => {
    console.error("[ticker] lock connection lost", err);

    /* Cleared BEFORE releasing, so a concurrent stopTicker cannot double-release. */
    handle.lockClient = null;
    try {
      // Passing the error tells the pool to destroy this client, not reuse it.
      client.release(err);
    } catch {
      // Already gone; the pool is discarding it regardless.
    }

    if (handle.timer) {
      clearTimeout(handle.timer);
      handle.timer = null;
    }
    if (handle.stopped) return;

    handle.timer = setTimeout(() => {
      handle.timer = null;
      void startTicker().catch((e) =>
        console.error("[ticker] re-election after lock loss failed", e),
      );
    }, RETRY_LOCK_MS);
  });

  console.info("[ticker] elected leader");

  const loop = async () => {
    if (handle.stopped) return;
    try {
      await settleDueAuctions();
    } catch (err) {
      console.error("[ticker] tick failed", err);
    }
    // Scheduled after the work finishes, not on a fixed interval: a tick that
    // takes longer than INTERVAL_MS would otherwise stack up behind itself.
    if (!handle.stopped) handle.timer = setTimeout(loop, INTERVAL_MS);
  };

  handle.timer = setTimeout(loop, INTERVAL_MS);

  handle.outboxTimer = setInterval(() => {
    void deliverPending().catch((err) =>
      console.error("[ticker] outbox failed", err),
    );
  }, OUTBOX_INTERVAL_MS);

  handle.sweepTimer = setInterval(() => {
    void sweepAll().catch((err) => console.error("[ticker] sweep failed", err));
  }, SWEEP_INTERVAL_MS);
}

/**
 * Releases the advisory lock and closes the listener on the way out, so the
 * next instance takes over immediately instead of waiting for Postgres to
 * notice a dead connection.
 *
 * Registered here rather than in instrumentation.ts because that file is
 * compiled for the Edge runtime as well, where `process.once` does not exist —
 * Turbopack warns on it even inside a runtime guard, since the guard is a
 * runtime check and the reference is static. This module is only ever reached
 * through a dynamic import behind that guard.
 *
 * Bound once: `next dev` reloads modules, and without the flag every edit would
 * add another pair of listeners until Node warns about a leak.
 */
export function bindShutdown(): void {
  const g = globalThis as { __urlugShutdownBound?: boolean };
  if (g.__urlugShutdownBound) return;
  g.__urlugShutdownBound = true;

  const shutdown = async () => {
    const { shutdownRealtime } = await import("./realtime");
    await Promise.allSettled([stopTicker(), shutdownRealtime()]);
  };

  process.once("SIGTERM", () => void shutdown());
  process.once("SIGINT", () => void shutdown());
}

export async function stopTicker(): Promise<void> {
  const handle = globalThis.__urlugTicker;
  if (!handle) return;
  handle.stopped = true;
  if (handle.timer) clearTimeout(handle.timer);
  if (handle.outboxTimer) clearInterval(handle.outboxTimer);
  if (handle.sweepTimer) clearInterval(handle.sweepTimer);
  handle.timer = null;
  handle.outboxTimer = null;
  handle.sweepTimer = null;
  if (handle.lockClient) {
    try {
      await handle.lockClient.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
    } catch {
      // The connection is going away regardless; the lock dies with it.
    }
    handle.lockClient.release();
    handle.lockClient = null;
  }
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TICKER, DRIVEN FROM OUTSIDE
 *
 * For a host with no process to keep the loop in. On Vercel an instance is
 * frozen between requests, so Supabase's pg_cron calls /api/cron/tick in every
 * second that a clock is close to due (db/supabase.sql), and this runs the same
 * work as `startTicker`, at the same 250ms, for as long as it is needed.
 *
 * The same advisory lock, held for the length of the call. Overlapping calls
 * from pg_cron return at once rather than doubling the scan, and a server
 * running `startTicker` against the same database keeps the job.
 *
 * It lets go once nothing is due within LOOKAHEAD_MS. A clock minutes away
 * needs nobody watching it, the function is billed for every second it runs,
 * and pg_cron starts another as the next deadline comes into view.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * The same five seconds as the guard in db/supabase.sql. Shorter, and a call
 * pg_cron made for a deadline would find it not yet near and leave at once —
 * to be called again a second later, and again, until it was.
 */
const LOOKAHEAD_MS = 5_000;

export interface TickReport {
  /** False when another call, or a running `startTicker`, holds the lock. */
  leader: boolean;
  /** Lot transitions persisted, counted per pass. */
  settled: number;
  /** Notifications delivered. */
  sent: number;
}

export async function tickFor(
  budgetMs: number,
  opts: { sweep?: boolean } = {},
): Promise<TickReport> {
  const report: TickReport = { leader: false, settled: 0, sent: 0 };

  /*
   * Before the election, not after it. The sweeps are housekeeping and safe to
   * run twice, and behind the lock pg_cron's hourly call would be skipped
   * whenever it landed during a call for the clocks — which in a sale is always.
   */
  if (opts.sweep) await sweepAll();

  const client = await getPool().connect();
  /*
   * As in `startTicker`: a checked-out client emits its own errors, and one
   * with no listener is an uncaught exception. The lock went with the
   * connection, so the loop stops; pg_cron's next call holds a new election.
   */
  let lost = false;
  const onError = (err: Error) => {
    lost = true;
    console.error("[ticker] lock connection lost", err);
  };
  client.on("error", onError);

  try {
    if (!(await tryAdvisoryLock(client, LOCK_KEY))) return report;
    report.leader = true;

    const deadline = Date.now() + budgetMs;
    let outbox: Promise<void> | null = null;
    let outboxAt = 0;

    for (;;) {
      try {
        report.settled += (await settleDueAuctions()).length;
      } catch (err) {
        console.error("[ticker] tick failed", err);
      }

      /*
       * Beside the clock work rather than in front of it, as in `startTicker`:
       * a batch of texts can take seconds, and a hammer must not wait behind
       * them.
       */
      if (!outbox && Date.now() - outboxAt >= OUTBOX_INTERVAL_MS) {
        outboxAt = Date.now();
        outbox = deliverPending()
          .then((n) => {
            report.sent += n;
          })
          .catch((err) => console.error("[ticker] outbox failed", err))
          .finally(() => {
            outbox = null;
          });
      }

      if (lost || Date.now() + INTERVAL_MS >= deadline) break;
      if (!(await dueSoon(client))) break;
      await new Promise((resolve) => setTimeout(resolve, INTERVAL_MS));
    }

    /*
     * Waited for here, not left running behind the response: a frozen function
     * finishes nothing, and a batch half-sent is texted again by the next one.
     */
    await outbox;

    /*
     * One more pass on the way out, so the texts a hammer just queued leave
     * with the call that hammered it rather than with the next one.
     */
    report.sent += await deliverPending().catch((err) => {
      console.error("[ticker] outbox failed", err);
      return 0;
    });
  } finally {
    if (report.leader && !lost) {
      await client
        .query("SELECT pg_advisory_unlock($1)", [LOCK_KEY])
        .catch(() => {});
    }
    client.off("error", onError);
    // An error tells the pool to destroy the client rather than reuse it.
    client.release(lost ? new Error("lock connection lost") : undefined);
  }

  return report;
}

/** Is any clock due within LOOKAHEAD_MS? The ticker scan's WHERE, moved forward. */
async function dueSoon(client: PoolClient): Promise<boolean> {
  const res = await client.query<{ due: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM auctions
        WHERE (outcome = 'scheduled'
               AND opens_at <= now() + $1::int * interval '1 millisecond')
           OR (outcome = 'running'
               AND (bid_clock_ends_at <= now() + $1::int * interval '1 millisecond'
                    OR round_ends_at <= now() + $1::int * interval '1 millisecond'))
     ) AS due`,
    [LOOKAHEAD_MS],
  );
  return res.rows[0]?.due === true;
}
