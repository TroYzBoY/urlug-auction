import "server-only";
import type { PoolClient } from "pg";
import { record } from "../audit";
import { enqueue } from "./notifications";
import { t } from "../copy";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * HANDING A LOT TO ITS WINNER
 *
 * The moment the clocks close a lot, it goes to one of two people:
 *
 *   the instant winner — an admin chose them while the lot ran
 *                        (`designateWinner` in admin-write.ts)
 *   the last presser   — otherwise; that is the format (auction.ts)
 *
 * The engine already names them the moment it closes the lot (`winnerOf` in
 * auction-engine.ts), so every reader shows the result at once. What is left
 * for here is the record and the messages, written in the same transaction
 * that persisted the close (`closeBidding`). Nobody decides anything by hand
 * afterwards, and a lot nobody pressed is simply unsold.
 *
 * The handover itself is `grantLot`: the sale and the messages. There is no
 * settlement — the winner owes nothing more; the presses were the price. Who
 * made the call lives in `awarded_by` (the admin who chose an instant winner,
 * NULL for the last presser) and the audit log.
 *
 * Every function here expects the caller to hold the auction row lock.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * Tells everyone who pressed on a lot, except the winner, that it has been
 * decided.
 *
 * In-app rather than SMS. The winner gets a text because they have something to
 * collect on a deadline; everybody else gets a line in the bell, because "you
 * did not win" is worth knowing and is not worth a message charge per presser
 * per lot.
 */
export async function announceDecision(
  client: PoolClient,
  lotId: string,
  code: string,
  exceptUserId: number | null,
  body: string,
): Promise<void> {
  const bidders = await client.query<{ user_id: number }>(
    "SELECT DISTINCT user_id FROM bids WHERE lot_id = $1",
    [lotId],
  );
  for (const bidder of bidders.rows) {
    if (bidder.user_id === exceptUserId) continue;
    await enqueue(client, {
      userId: bidder.user_id,
      channel: "inapp",
      kind: "lot.decided",
      body: `${t.brand.name}: ${code} — ${body}`,
      href: `/auction/${lotId}`,
      dedupeKey: `decided:${lotId}`,
    });
  }
}

export interface Granted {
  /** How many times the winner pressed. */
  presses: number;
  /** The round of their last press. */
  lastRound: number;
  paddle: string;
  name: string;
}

/**
 * Marks the lot sold to `winnerUserId` and tells everyone who pressed. Null if
 * the winner never pressed on it.
 *
 * `current_pts` — the lot's total presses — is left as it is: it is what the
 * room shows beside the result. The audit row is the caller's: what it should
 * say — the last press, or which admin chose — is theirs to write.
 */
export async function grantLot(
  client: PoolClient,
  lotId: string,
  code: string,
  winnerUserId: number,
  awardedBy: number | null,
): Promise<Granted | null> {
  /*
   * From `bids`, which is append-only, so the winner is somebody with a press
   * on THIS lot that nobody — this function included — can have edited into
   * existence.
   */
  const res = await client.query<{
    presses: number;
    last_round: number;
    paddle: string;
    name: string;
  }>(
    `SELECT count(*)::int AS presses, max(b.round) AS last_round,
            u.paddle, u.name
       FROM bids b JOIN users u ON u.id = b.user_id
      WHERE b.lot_id = $1 AND b.user_id = $2
      GROUP BY u.paddle, u.name`,
    [lotId, winnerUserId],
  );
  const winner = res.rows[0];
  if (!winner) return null;

  await client.query(
    `UPDATE auctions
        SET outcome        = 'sold',
            leader_user_id = $2,
            leader_paddle  = $3,
            hammer_round   = COALESCE(hammer_round, round),
            settled_at     = COALESCE(settled_at, now()),
            awarded_at     = now(),
            awarded_by     = $4,
            version        = version + 1,
            updated_at     = now()
      WHERE lot_id = $1`,
    [lotId, winnerUserId, winner.paddle, awardedBy],
  );

  /*
   * The winner hears twice: by text, and in the bell, which is where they will
   * look the next time they open the site. Both name the lot — the code alone
   * ("003") tells a winner nothing about which piece is theirs.
   */
  const lot = await client.query<{ title: string }>(
    "SELECT title FROM lots WHERE id = $1",
    [lotId],
  );
  const name = wonLotName(lot.rows[0]?.title ?? "", code);
  await enqueue(client, {
    userId: winnerUserId,
    channel: "sms",
    kind: "lot.won",
    body: `${t.brand.name}: ${t.notify.wonSms(name)}`,
    href: `/auction/${lotId}`,
    dedupeKey: `won:${lotId}`,
  });
  await enqueue(client, {
    userId: winnerUserId,
    channel: "inapp",
    kind: "lot.won",
    body: t.notify.wonBell(name),
    href: `/auction/${lotId}`,
    dedupeKey: `won-bell:${lotId}`,
  });

  await announceDecision(
    client,
    lotId,
    code,
    winnerUserId,
    "лотын ялагч тодорлоо. Энэ удаад та биш байна.",
  );

  return {
    presses: winner.presses,
    lastRound: winner.last_round,
    paddle: winner.paddle,
    name: winner.name,
  };
}

/**
 * What happens the moment the clocks close a lot that somebody pressed: it goes
 * to the instant winner if an admin chose one, and to the last presser
 * otherwise. True when it sold the lot.
 *
 * Call it straight after persisting that close, inside the same transaction —
 * whichever of the ticker, the press path and an admin's «Хаах» closes the lot
 * first.
 *
 * If neither can be given it — the account behind the lead is gone, which
 * nothing produces any more — the lot goes unsold on the spot. There is no
 * queue for a person to decide it from, so nothing is ever left waiting.
 */
export async function closeBidding(
  client: PoolClient,
  lotId: string,
): Promise<boolean> {
  const res = await client.query<{
    code: string;
    designated_user_id: number | null;
    designated_by: number | null;
    leader_user_id: number | null;
    leader_paddle: string | null;
    current_pts: number;
  }>(
    `SELECT l.code, a.designated_user_id, a.designated_by, a.leader_user_id,
            a.leader_paddle, a.current_pts
       FROM auctions a JOIN lots l ON l.id = a.lot_id
      WHERE a.lot_id = $1`,
    [lotId],
  );
  const lot = res.rows[0];
  if (!lot) return false;

  const instant = lot.designated_user_id !== null;
  const winnerUserId = lot.designated_user_id ?? lot.leader_user_id;

  if (winnerUserId !== null) {
    const granted = await grantLot(
      client,
      lotId,
      lot.code,
      winnerUserId,
      instant ? lot.designated_by : null,
    );
    if (granted) {
      await record(client, {
        actorUserId: instant ? lot.designated_by : null,
        action: "auction.sold",
        targetType: "lot",
        targetId: lotId,
        detail: {
          instant,
          winnerUserId,
          winnerPaddle: granted.paddle,
          winnerPresses: granted.presses,
          lastPresser: lot.leader_paddle,
          totalPresses: lot.current_pts,
        },
      });
      return true;
    }
  }

  await client.query(
    `UPDATE auctions
        SET outcome        = 'unsold',
            settled_at     = COALESCE(settled_at, now()),
            awarded_at     = now(),
            version        = version + 1,
            updated_at     = now()
      WHERE lot_id = $1`,
    [lotId],
  );
  await announceDecision(client, lotId, lot.code, null, "лот худалдагдсангүй.");
  await record(client, {
    actorUserId: null,
    action: "auction.unsold",
    targetType: "lot",
    targetId: lotId,
    detail: {
      reason: "no-winner-account",
      lastPresser: lot.leader_paddle,
      totalPresses: lot.current_pts,
    },
  });
  return false;
}

/**
 * «Title» (code), with a long title cut so the text stays one or two SMS
 * parts — a Cyrillic part holds 70 characters.
 */
export function wonLotName(title: string, code: string): string {
  const clean = title.trim();
  if (!clean) return code;
  const short = clean.length > 32 ? `${clean.slice(0, 31).trimEnd()}…` : clean;
  return `«${short}» (${code})`;
}
