import { createHash } from "node:crypto";
import { Client } from "pg";
import { hash } from "@node-rs/argon2";
import type { Locator, Page } from "@playwright/test";

/**
 * Fixtures for the end-to-end suite.
 *
 * They talk to the database directly rather than driving the UI to set things
 * up. Registering a bidder through the sign-up form takes four page loads and
 * an SMS code; doing it in SQL takes one statement, and the sign-up flow has
 * its own test where it is the subject rather than the scaffolding.
 */

const url =
  process.env.TEST_DATABASE_URL ??
  "postgres://urlug:urlug@localhost:5432/urlug_test";

/** ⚠ Guard, not paranoia: `reset()` truncates every table. */
function assertTestDatabase(): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(
      `Refusing to run e2e against "${name}" — the database name must end in _test.`,
    );
  }
}

async function withClient<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  assertTestDatabase();
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function reset(): Promise<void> {
  await withClient((c) =>
    c.query(`
      TRUNCATE users, sessions, otp_codes, lots, auctions, bids,
               lot_participants, ledger_entries, balances, audit_log,
               rate_limits, contact_messages, topups, consents,
               watchlist, notifications, settlements
      RESTART IDENTITY CASCADE
    `),
  );
}

export interface TestBidder {
  phone: string;
  password: string;
  paddle: string;
}

const TEST_PASSWORD = "test-password-123";

/* Must match src/lib/password.ts, or nothing hashed here verifies at sign-in. */
const ARGON = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

/**
 * The password hash every test bidder shares, computed once per run.
 *
 * This used to be a literal, with a comment explaining that hashing is slow and
 * the value had been computed once and pasted in. It had not been: the string
 * verified against nothing, so every signIn in this suite was guaranteed to
 * fail. Nobody noticed, because the suite had never been run.
 *
 * Computing it removes both failure modes at once — a value that is derived
 * cannot be mistyped, and it cannot drift out of step with ARGON above. The
 * cost the comment was worried about is real but it is paid once for the whole
 * run, not once per fixture, because the promise is memoised.
 */
let hashOnce: Promise<string> | null = null;
function testPasswordHash(): Promise<string> {
  hashOnce ??= hash(TEST_PASSWORD, ARGON);
  return hashOnce;
}

/** A verified bidder who can sign in and bid. */

export async function makeBidder(
  phone: string,
  paddle: string,
  balancePts = 500,
  role: "bidder" | "admin" = "bidder",
): Promise<TestBidder> {
  await withClient(async (c) => {
    const res = await c.query<{ id: number }>(
      `INSERT INTO users (name, phone, password_hash, paddle, phone_verified_at,
                          date_of_birth, role)
       VALUES ('Тест биддер', $1, $2, $3, now(), '1995-06-15', $4::user_role)
       RETURNING id`,
      [phone, await testPasswordHash(), paddle, role],
    );
    await c.query("INSERT INTO balances (user_id, pts) VALUES ($1, $2)", [
      res.rows[0]!.id,
      balancePts,
    ]);
  });

  return { phone, password: TEST_PASSWORD, paddle };
}

/**
 * An admin.
 *
 * Made here rather than by promoting through the UI, because promoting needs an
 * admin and the first one has nobody to promote them — the same reason
 * db/make-admin.ts exists.
 */
export async function makeAdmin(
  phone: string,
  paddle: string,
): Promise<TestBidder> {
  return makeBidder(phone, paddle, 0, "admin");
}

/** A lot that is open and taking presses right now, nobody having pressed. */
export async function makeLiveLot(
  lotId: string,
  pressCostPts = 1,
): Promise<void> {
  await withClient(async (c) => {
    const opensAt = new Date(Date.now() - 30_000);
    await c.query(
      `INSERT INTO lots (id, code, title, maker, year, category, note, provenance,
                         condition, dimensions, estimate_low_pts, estimate_high_pts,
                         opening_pts, press_cost_pts, starts_at)
       VALUES ($1, $2, 'Хүрэл цоморлиг', 'Тодорхойгүй', 'XVIII зуун', 'antique',
               'Тест лот.', '', '', '', 1200, 2400, 0, $3, $4)`,
      [lotId, `ЛОТ ${lotId}`, pressCostPts, opensAt],
    );
    await c.query(
      `INSERT INTO auctions (lot_id, opens_at, round, current_pts,
                             bid_clock_ends_at, round_ends_at, outcome)
       VALUES ($1, $2, 1, 0, now() + interval '5 minutes',
               now() + interval '1 hour', 'running')`,
      [lotId, opensAt],
    );
  });
}

/**
 * Puts a live lot into its final round with the bid clock about to run out.
 *
 * Round 6 because it is the only round where a clock reaching zero ends the
 * lot rather than moving it up a gear (auction-engine.ts).
 */
export async function finalRoundEndingIn(
  lotId: string,
  ms: number,
): Promise<void> {
  await withClient((c) =>
    c.query(
      `UPDATE auctions
          SET round = 6,
              bid_clock_ends_at = now() + make_interval(secs => $2::float / 1000)
        WHERE lot_id = $1`,
      [lotId, ms],
    ),
  );
}

/** Signs in through the real form, so the session cookie is a real one. */
export async function signIn(page: Page, bidder: TestBidder): Promise<void> {
  await page.goto("/login");
  await page.getByLabel(/Утасны дугаар/).fill(bidder.phone);
  await page.getByLabel(/^Нууц үг$/).fill(bidder.password);
  await page.getByRole("button", { name: /Нэвтрэх/ }).click();
  await page.waitForURL(/\/lots/);
}

/**
 * Unread in-app notifications for a bidder.
 *
 * Written straight in rather than produced by outbidding somebody: the bell is
 * being tested, not the thing that rings it, and `enqueue` has its own coverage
 * at the repository level.
 *
 * A top-up by default, since that is the only kind the bell shows (BELL_KINDS
 * in src/lib/repo/notifications.ts).
 */
export async function makeNotifications(
  phone: string,
  bodies: string[],
  kind = "points.topup",
): Promise<void> {
  await withClient(async (c) => {
    const user = await c.query<{ id: number }>(
      "SELECT id FROM users WHERE phone = $1",
      [phone],
    );
    const id = user.rows[0]?.id;
    if (!id) throw new Error(`No such test bidder: ${phone}`);

    for (const [i, body] of bodies.entries()) {
      await c.query(
        `INSERT INTO notifications (user_id, channel, kind, body, href,
                                    status, dedupe_key)
         VALUES ($1, 'inapp', $2, $3, '/wallet', 'sent', $4)`,
        [id, kind, body, `test-${phone}-${kind}-${i}`],
      );
    }
  });
}

/** How many of a bidder's notifications are still unread. */
export async function unreadFor(phone: string): Promise<number> {
  return withClient(async (c) => {
    const res = await c.query<{ count: string }>(
      `SELECT count(*) FROM notifications n
         JOIN users u ON u.id = n.user_id
        WHERE u.phone = $1 AND n.read_at IS NULL`,
      [phone],
    );
    return Number(res.rows[0]?.count ?? 0);
  });
}

/**
 * Replaces the reset code just issued to a number with a known one.
 *
 * The real code exists only as a hash, and goes out in a message the test
 * cannot read. It is written in `after()`, once the response has gone, so the
 * row can land a moment after the page has moved on — hence the wait.
 */
export async function setResetCode(phone: string, code: string): Promise<void> {
  const codeHash = createHash("sha256").update(code).digest("hex");
  await withClient(async (c) => {
    for (let i = 0; i < 50; i++) {
      const res = await c.query(
        `UPDATE otp_codes SET code_hash = $2
          WHERE phone = $1 AND purpose = 'reset' AND consumed_at IS NULL`,
        [phone, codeHash],
      );
      if (res.rowCount) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`No reset code was issued to ${phone}.`);
  });
}

/**
 * Picks a date — `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` — in a DateSelect, the
 * Он / Сар / Өдөр (/ Цаг / Минут) selects that stand in for a date input.
 * `scope` is whatever holds them: the labelled group, or the admin's label.
 */
export async function chooseDate(scope: Locator, value: string): Promise<void> {
  const [, y, m, d, hh, mm] =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value) ?? [];
  if (!y || !m || !d) throw new Error(`Not a date: ${value}`);
  await scope.getByRole("combobox", { name: "Он" }).selectOption(y);
  await scope.getByRole("combobox", { name: "Сар" }).selectOption(m);
  await scope.getByRole("combobox", { name: "Өдөр" }).selectOption(d);
  if (hh && mm) {
    await scope.getByRole("combobox", { name: "Цаг" }).selectOption(hh);
    await scope.getByRole("combobox", { name: "Минут" }).selectOption(mm);
  }
}

/** The password hash on record, for proving a change actually landed. */
export async function passwordHashFor(phone: string): Promise<string> {
  return withClient(async (c) => {
    const res = await c.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE phone = $1",
      [phone],
    );
    return res.rows[0]?.password_hash ?? "";
  });
}

/** A photograph on a lot's gallery, with the credit a licensed one carries. */
export async function addLotImage(
  lotId: string,
  url: string,
  credit: string | null = null,
): Promise<void> {
  await withClient((c) =>
    c.query(
      `INSERT INTO lot_images (lot_id, url, alt, sort_order, credit)
       VALUES ($1, $2, 'Урд тал',
               (SELECT COUNT(*) FROM lot_images WHERE lot_id = $1), $3)`,
      [lotId, url, credit],
    ),
  );
}

/** A bidder's balance, read from the database rather than the DOM. */
/** Sets a lot's first-press fee for each round, [round 1, …, round 6]. */
export async function setEntryFees(
  lotId: string,
  fees: [number, number, number, number, number, number],
): Promise<void> {
  await withClient((c) =>
    c.query("UPDATE lots SET entry_fees_pts = $2 WHERE id = $1", [lotId, fees]),
  );
}

/** A lot's stored schedule, and the first clocks written from it (ms from the open). */
export async function scheduleOf(lotId: string): Promise<{
  minutes: number[];
  clockSecs: number[];
  roundEndsMs: number;
  bidClockEndsMs: number;
}> {
  return withClient(async (c) => {
    const res = await c.query<{
      round_minutes: number[];
      round_clock_secs: number[];
      round_ms: string;
      clock_ms: string;
    }>(
      `SELECT l.round_minutes, l.round_clock_secs,
              EXTRACT(EPOCH FROM (a.round_ends_at - a.opens_at)) * 1000 AS round_ms,
              EXTRACT(EPOCH FROM (a.bid_clock_ends_at - a.opens_at)) * 1000 AS clock_ms
         FROM lots l JOIN auctions a ON a.lot_id = l.id
        WHERE l.id = $1`,
      [lotId],
    );
    const row = res.rows[0]!;
    return {
      minutes: row.round_minutes,
      clockSecs: row.round_clock_secs,
      roundEndsMs: Math.round(Number(row.round_ms)),
      bidClockEndsMs: Math.round(Number(row.clock_ms)),
    };
  });
}

export async function balanceFor(phone: string): Promise<number> {
  return withClient(async (c) => {
    const res = await c.query<{ pts: number }>(
      `SELECT b.pts FROM balances b JOIN users u ON u.id = b.user_id
        WHERE u.phone = $1`,
      [phone],
    );
    return res.rows[0]?.pts ?? 0;
  });
}

/** A lot's total presses, read from the database rather than the DOM. */
export async function currentPts(lotId: string): Promise<number> {
  return withClient(async (c) => {
    const res = await c.query<{ current_pts: number }>(
      "SELECT current_pts FROM auctions WHERE lot_id = $1",
      [lotId],
    );
    return res.rows[0]?.current_pts ?? 0;
  });
}

/** One presser's running counts on a lot — 1, 2, 3 … — in the order they landed. */
export async function bidsOf(lotId: string, phone: string): Promise<number[]> {
  return withClient(async (c) => {
    const res = await c.query<{ points: number }>(
      `SELECT b.points FROM bids b JOIN users u ON u.id = b.user_id
        WHERE b.lot_id = $1 AND u.phone = $2 ORDER BY b.id`,
      [lotId, phone],
    );
    return res.rows.map((r) => r.points);
  });
}
