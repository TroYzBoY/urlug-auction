import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applySchema,
  resetDatabase,
  seedRunningLot,
  seedUser,
  testDatabaseUrl,
} from "../../../test/db";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * WHO TAKES THE LOT — against a real Postgres
 *
 * `auction-engine.test.ts` proves that an expired clock closes a lot. This
 * proves the half that only exists in the database:
 *
 *   • the lot is handed over in the same transaction that closes it — to the
 *     instant winner if an admin chose one, to the last presser otherwise —
 *     whichever of the ticker, a late press and an admin's «Хаах» closes it
 *   • every read shows that winner the instant the clocks stop, before the
 *     ticker has written anything
 *   • nothing ever waits for a person: a lot with nobody to give it to is
 *     unsold, and one an older version left in review is handed over
 *   • a user who never pressed on the lot cannot be chosen, however the call
 *     arrives
 *
 * None of these can be checked against a mock: the first is about a lock, and
 * the rest are about rows in several tables agreeing.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const url = testDatabaseUrl();
process.env.DATABASE_URL = url;

/* Imported after DATABASE_URL is set — see the note in bids.integration.test.ts. */
let designateWinner: typeof import("./admin-write").designateWinner;
let closeAuction: typeof import("./admin-write").closeAuction;
let getLot: typeof import("./lots").getLot;
let getRoomState: typeof import("./lots").getRoomState;
let settleDueAuctions: typeof import("../ticker").settleDueAuctions;
let placeBid: typeof import("./bids").placeBid;
let db: typeof import("../db") | null = null;
let query: typeof import("../db").query;

const LOT = "900";

beforeAll(async () => {
  await applySchema(url);
  ({ designateWinner, closeAuction } = await import("./admin-write"));
  ({ getLot, getRoomState } = await import("./lots"));
  ({ settleDueAuctions } = await import("../ticker"));
  ({ placeBid } = await import("./bids"));
  db = await import("../db");
  ({ query } = db);
});

afterAll(async () => {
  // Vitest hangs on an open pool. Guarded because beforeAll may not have got
  // this far — see the same note in bids.integration.test.ts.
  await db?.getPool().end();
});

beforeEach(async () => {
  await resetDatabase(url);
});

/** An admin to act as. Roles are not checked here — `requireAdmin` is the gate. */
async function seedAdmin() {
  const admin = await seedUser(url, { phone: "99119999", paddle: "Т-001" });
  await query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
  return { id: admin.id, ip: null, userAgent: null };
}

/**
 * A lot in ROUND 6 with two pressers on it: Т-100 pressed twice, then Т-200
 * once — so Т-200 pressed last, and Т-100 pressed more. By default its bid
 * clock ran out a second ago and nothing has settled the row yet.
 *
 * Round 6 specifically, because that is the only round an expiring clock can
 * end a lot in: in rounds 1–5 the same expiry just moves the lot up a gear.
 *
 * Written straight into `bids` rather than through `placeBid`, because what is
 * under test is what happens AFTER pressing — routing through the press path
 * would only add its own clock rules to the setup.
 */
async function seedClosedLot({
  bidClockMsFromNow = -1_000,
}: { bidClockMsFromNow?: number } = {}): Promise<{
  last: number;
  second: number;
}> {
  const second = await seedUser(url, { phone: "99110001", paddle: "Т-100" });
  const last = await seedUser(url, { phone: "99110002", paddle: "Т-200" });

  await seedRunningLot(url, {
    lotId: LOT,
    currentPts: 3,
    round: 6,
    bidClockMsFromNow,
    leaderPaddle: last.paddle,
  });
  await query(
    "UPDATE auctions SET leader_user_id = $2, bid_count = 3 WHERE lot_id = $1",
    [LOT, last.id],
  );

  for (const [userId, paddle, count, key] of [
    [second.id, second.paddle, 1, "seed-1"],
    [second.id, second.paddle, 2, "seed-2"],
    [last.id, last.paddle, 1, "seed-3"],
  ] as const) {
    await query(
      `INSERT INTO bids (lot_id, user_id, paddle, points, cost_pts, round, idempotency_key)
       VALUES ($1, $2, $3, $4, 1, 6, $5)`,
      [LOT, userId, paddle, count, key],
    );
  }

  return { last: last.id, second: second.id };
}

/**
 * The same lot with no account behind its lead — what nothing produces any
 * more, and so the one lot that has nobody to go to.
 */
async function seedStuckLot(opts: { bidClockMsFromNow?: number } = {}) {
  const ids = await seedClosedLot(opts);
  await query("UPDATE auctions SET leader_user_id = NULL WHERE lot_id = $1", [
    LOT,
  ]);
  return ids;
}

/** The bid clock runs out, as far as the ticker's scan can tell. */
async function expireClock() {
  await query(
    "UPDATE auctions SET bid_clock_ends_at = now() - interval '1 second' WHERE lot_id = $1",
    [LOT],
  );
}

async function outcomeOf() {
  const [row] = await query<{
    outcome: string;
    leader_user_id: number | null;
    current_pts: number;
    awarded_by: number | null;
  }>(
    `SELECT outcome, leader_user_id, current_pts, awarded_by
       FROM auctions WHERE lot_id = $1`,
    [LOT],
  );
  return row!;
}

describe("when the clocks close a lot", () => {
  it("hands it to the last presser, not the one who pressed most", async () => {
    const { last } = await seedClosedLot();
    await settleDueAuctions();

    expect(await outcomeOf()).toEqual({
      outcome: "sold",
      leader_user_id: last,
      // The lot's total presses, kept for the room to show beside the result.
      current_pts: 3,
      // Nobody chose: the format did.
      awarded_by: null,
    });
    const [stamps] = await query<{
      settled_at: Date | null;
      awarded_at: Date | null;
    }>("SELECT settled_at, awarded_at FROM auctions WHERE lot_id = $1", [LOT]);
    expect(stamps!.settled_at).not.toBeNull();
    expect(stamps!.awarded_at).not.toBeNull();

    // The presses were the price: nothing more is owed.
    expect(await query("SELECT 1 FROM settlements")).toHaveLength(0);
  });

  it("tells the winner by text and in the bell, everyone else in the bell — and no admin", async () => {
    const admin = await seedAdmin();
    const { last, second } = await seedClosedLot();
    await settleDueAuctions();

    const sent = await query<{
      user_id: number;
      kind: string;
      channel: string;
    }>(
      "SELECT user_id, kind, channel FROM notifications ORDER BY user_id, channel::text",
    );
    expect(sent).toEqual(
      [
        { user_id: last, kind: "lot.won", channel: "inapp" },
        { user_id: last, kind: "lot.won", channel: "sms" },
        { user_id: second, kind: "lot.decided", channel: "inapp" },
      ].sort((a, b) => a.user_id - b.user_id),
    );
    expect(sent.some((n) => n.user_id === admin.id)).toBe(false);
  });

  it("names the lot in the winner's messages, and congratulates them", async () => {
    const { last } = await seedClosedLot();
    await settleDueAuctions();

    const sent = await query<{ channel: string; body: string; href: string }>(
      "SELECT channel, body, href FROM notifications WHERE user_id = $1 ORDER BY channel::text",
      [last],
    );
    expect(sent).toHaveLength(2);
    for (const n of sent) {
      expect(n.body).toMatch(/Баяр хүргэе/);
      expect(n.body).toMatch(/«.+» \(.+\) лотын ялагч/);
      expect(n.href).toMatch(/^\/auction\//);
    }
  });

  it("shows the winner before the ticker gets there", async () => {
    await seedClosedLot();

    // Stored as running still …
    expect((await outcomeOf()).outcome).toBe("running");
    // … and read as sold to the last presser, with nothing to wait for.
    expect((await getLot(LOT))!.status).toBe("sold");
    expect(await getRoomState(LOT, null)).toMatchObject({
      outcome: "sold",
      leader: "Т-200",
    });
  });

  it("decides an emergency close the same way", async () => {
    const actor = await seedAdmin();
    const { last } = await seedClosedLot({ bidClockMsFromNow: 60_000 });

    expect((await closeAuction(LOT, "Техникийн доголдол", actor)).ok).toBe(
      true,
    );
    expect(await outcomeOf()).toMatchObject({
      outcome: "sold",
      leader_user_id: last,
      awarded_by: null,
    });
  });

  it("leaves a lot nobody pressed unsold", async () => {
    await seedRunningLot(url, {
      lotId: LOT,
      round: 6,
      currentPts: 0,
      bidClockMsFromNow: -1_000,
    });
    await settleDueAuctions();

    expect((await outcomeOf()).outcome).toBe("unsold");
  });
});

describe("choosing an instant winner", () => {
  it("leaves the lot running, then hands it to them the moment it ends", async () => {
    const { second, last } = await seedClosedLot({ bidClockMsFromNow: 60_000 });
    const actor = await seedAdmin();

    expect(
      await designateWinner(LOT, second, "Урьдчилан сонгов", actor),
    ).toEqual({ ok: true, paddle: "Т-100" });

    // Nothing a presser sees has moved.
    expect((await outcomeOf()).outcome).toBe("running");

    // The clock runs out: theirs, not the last presser's.
    await expireClock();
    await settleDueAuctions();
    expect(await outcomeOf()).toEqual({
      outcome: "sold",
      leader_user_id: second,
      current_pts: 3,
      awarded_by: actor.id,
    });

    const sent = await query<{ user_id: number; kind: string }>(
      "SELECT user_id, kind FROM notifications ORDER BY user_id",
    );
    expect(sent).toEqual(
      [
        { user_id: second, kind: "lot.won" },
        { user_id: second, kind: "lot.won" },
        { user_id: last, kind: "lot.decided" },
      ].sort((a, b) => a.user_id - b.user_id),
    );

    const [audit] = await query<{ detail: Record<string, unknown> }>(
      "SELECT detail FROM audit_log WHERE action = 'auction.sold'",
    );
    expect(audit!.detail).toMatchObject({
      instant: true,
      winnerPaddle: "Т-100",
      lastPresser: "Т-200",
    });
  });

  it("is shown as the winner the instant the clock stops, before anything is written", async () => {
    const { second } = await seedClosedLot({ bidClockMsFromNow: 60_000 });
    const actor = await seedAdmin();
    await designateWinner(LOT, second, "Урьдчилан сонгов", actor);

    // While it runs, the room shows the last presser and nothing of the choice.
    expect(await getRoomState(LOT, null)).toMatchObject({
      outcome: "running",
      leader: "Т-200",
    });

    await expireClock();
    expect((await outcomeOf()).outcome).toBe("running");
    expect(await getRoomState(LOT, null)).toMatchObject({
      outcome: "sold",
      leader: "Т-100",
    });
  });

  it("hands it over when a late press is what closes it, too", async () => {
    const { second, last } = await seedClosedLot({ bidClockMsFromNow: 60_000 });
    const actor = await seedAdmin();
    await designateWinner(LOT, second, "Урьдчилан сонгов", actor);
    await expireClock();

    const late = await placeBid({
      lotId: LOT,
      userId: last,
      paddle: "Т-200",
      name: "Тест хэрэглэгч",
      idempotencyKey: "late",
      ip: null,
      userAgent: null,
    });
    expect(late.ok).toBe(false);
    expect(await outcomeOf()).toMatchObject({
      outcome: "sold",
      leader_user_id: second,
    });
  });

  it("honours the choice on an emergency close", async () => {
    const { second } = await seedClosedLot({ bidClockMsFromNow: 60_000 });
    const actor = await seedAdmin();
    await designateWinner(LOT, second, "Урьдчилан сонгов", actor);

    expect((await closeAuction(LOT, "Техникийн доголдол", actor)).ok).toBe(
      true,
    );
    expect(await outcomeOf()).toMatchObject({
      outcome: "sold",
      leader_user_id: second,
      awarded_by: actor.id,
    });
  });

  it("takes the choice back, and the last presser wins again", async () => {
    const { second, last } = await seedClosedLot({ bidClockMsFromNow: 60_000 });
    const actor = await seedAdmin();
    await designateWinner(LOT, second, "Урьдчилан сонгов", actor);
    expect(await designateWinner(LOT, null, null, actor)).toEqual({
      ok: true,
      paddle: null,
    });

    await expireClock();
    await settleDueAuctions();
    expect(await outcomeOf()).toMatchObject({
      outcome: "sold",
      leader_user_id: last,
      awarded_by: null,
    });
  });

  it("refuses somebody who never pressed, and a lot that has closed", async () => {
    const { last } = await seedClosedLot({ bidClockMsFromNow: 60_000 });
    const actor = await seedAdmin();
    const stranger = await seedUser(url, {
      phone: "99110009",
      paddle: "Т-900",
    });

    expect(await designateWinner(LOT, stranger.id, "Гараар", actor)).toEqual({
      ok: false,
      reason: "not-a-bidder",
    });

    await expireClock();
    expect(await designateWinner(LOT, null, null, actor)).toEqual({
      ok: false,
      reason: "closed",
    });
    // The lock closed it, so it was handed over as the ticker would have.
    expect(await outcomeOf()).toMatchObject({
      outcome: "sold",
      leader_user_id: last,
    });
  });
});

describe("nothing waits for a person", () => {
  it("leaves a lot with nobody to hand it to unsold, and tells its pressers", async () => {
    const admin = await seedAdmin();
    const { last, second } = await seedStuckLot();

    await settleDueAuctions();
    expect((await outcomeOf()).outcome).toBe("unsold");

    // No admin is asked to decide anything.
    const sent = await query<{ user_id: number; kind: string }>(
      "SELECT user_id, kind FROM notifications ORDER BY user_id",
    );
    expect(sent).toEqual(
      [
        { user_id: last, kind: "lot.decided" },
        { user_id: second, kind: "lot.decided" },
      ].sort((a, b) => a.user_id - b.user_id),
    );
    expect(sent.some((n) => n.user_id === admin.id)).toBe(false);
  });

  it("hands over a lot an older version left in review, to its last presser", async () => {
    const { last, second } = await seedClosedLot();
    await query(
      "UPDATE auctions SET outcome = 'review', settled_at = now() - interval '1 day' WHERE lot_id = $1",
      [LOT],
    );

    // Read as sold already …
    expect((await getLot(LOT))!.status).toBe("sold");

    // … and the ticker writes it and sends the messages.
    await settleDueAuctions();
    expect(await outcomeOf()).toMatchObject({
      outcome: "sold",
      leader_user_id: last,
      awarded_by: null,
    });
    const sent = await query<{ user_id: number; kind: string }>(
      "SELECT user_id, kind FROM notifications ORDER BY user_id",
    );
    expect(sent).toEqual(
      [
        { user_id: last, kind: "lot.won" },
        { user_id: last, kind: "lot.won" },
        { user_id: second, kind: "lot.decided" },
      ].sort((a, b) => a.user_id - b.user_id),
    );
  });

  it("hands over a lot left in review to the instant winner chosen for it", async () => {
    const { second } = await seedClosedLot();
    const actor = await seedAdmin();
    await query(
      `UPDATE auctions SET outcome = 'review', designated_user_id = $2,
                           designated_by = $3
        WHERE lot_id = $1`,
      [LOT, second, actor.id],
    );

    await settleDueAuctions();
    expect(await outcomeOf()).toMatchObject({
      outcome: "sold",
      leader_user_id: second,
      awarded_by: actor.id,
    });
  });
});
