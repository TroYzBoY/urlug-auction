import "server-only";
import { query, queryOne } from "../db";
import type { EngineState } from "../auction-engine";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * ADMIN READS
 *
 * ⚠ Nothing here checks authorisation. Every function assumes the caller has
 * already established that the viewer is an admin — see `requireAdmin` in
 * `src/lib/session.ts`, which every admin page and action calls first.
 *
 * That split is deliberate and worth stating: a repository that sometimes
 * checks permissions and sometimes does not is worse than one that never does,
 * because the reader cannot tell which kind they are looking at.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export interface AdminStats {
  lots: number;
  liveLots: number;
  users: number;
  bids: number;
  /** Points ever issued, as a positive number. */
  pointsIssued: number;
  /** Points currently sitting in bidder balances. */
  pointsHeld: number;
  /**
   * Points given away rather than sold.
   *
   * Worth its own figure beside `pointsIssued`: these are bidding power with no
   * tugrik behind them, so the gap between the two is the house's exposure if
   * every free point were spent at once.
   */
  pointsGifted: number;
  /** ₮ received through settled top-ups. */
  topupMnt: number;
}

export async function stats(): Promise<AdminStats> {
  const row = await queryOne<{
    lots: number;
    live_lots: number;
    users: number;
    bids: number;
    points_issued: number;
    points_gifted: number;
    points_held: number;
    topup_mnt: number;
  }>(
    `
    SELECT
      (SELECT count(*) FROM lots)::int AS lots,
      (SELECT count(*) FROM auctions WHERE outcome = 'running')::int AS live_lots,
      (SELECT count(*) FROM users WHERE status = 'active')::int AS users,
      (SELECT count(*) FROM bids)::int AS bids,
      (SELECT COALESCE(SUM(delta_pts), 0) FROM ledger_entries WHERE delta_pts > 0)::int AS points_issued,
      (SELECT COALESCE(SUM(delta_pts), 0) FROM ledger_entries WHERE kind = 'bonus')::int AS points_gifted,
      (SELECT COALESCE(SUM(pts), 0) FROM balances)::int AS points_held,
      (SELECT COALESCE(SUM(amount_mnt), 0) FROM topups WHERE status = 'paid')::bigint AS topup_mnt
    `,
  );

  return {
    lots: row?.lots ?? 0,
    liveLots: row?.live_lots ?? 0,
    users: row?.users ?? 0,
    bids: row?.bids ?? 0,
    pointsIssued: row?.points_issued ?? 0,
    pointsGifted: row?.points_gifted ?? 0,
    pointsHeld: row?.points_held ?? 0,
    topupMnt: row?.topup_mnt ?? 0,
  };
}

export interface AdminLotRow {
  lotId: string;
  code: string;
  title: string;
  outcome: EngineState["outcome"];
  opensAt: string;
  currentPts: number;
  bidCount: number;
  leaderPaddle: string | null;
  round: number;
  /** Who named the winner of a sold lot; null for lots the clock sold. */
  awardedByPaddle: string | null;
  /** The winner an admin chose while it runs, handed the lot when it ends. */
  designatedUserId: number | null;
  designatedPaddle: string | null;
}

interface AdminLotDbRow {
  lot_id: string;
  code: string;
  title: string;
  outcome: AdminLotRow["outcome"];
  opens_at: Date;
  current_pts: number;
  bid_count: number;
  leader_paddle: string | null;
  round: number;
  awarded_by_paddle: string | null;
  designated_user_id: number | null;
  designated_paddle: string | null;
}

const ADMIN_LOT_SELECT = `
  SELECT a.lot_id, l.code, l.title, a.outcome, a.opens_at, a.current_pts,
         a.bid_count, a.leader_paddle, a.round,
         awarder.paddle AS awarded_by_paddle,
         a.designated_user_id, designee.paddle AS designated_paddle
    FROM auctions a
    JOIN lots l ON l.id = a.lot_id
    LEFT JOIN users awarder ON awarder.id = a.awarded_by
    LEFT JOIN users designee ON designee.id = a.designated_user_id
`;

function toAdminLot(r: AdminLotDbRow): AdminLotRow {
  return {
    lotId: r.lot_id,
    code: r.code,
    title: r.title,
    outcome: r.outcome,
    opensAt: r.opens_at.toISOString(),
    currentPts: r.current_pts,
    bidCount: r.bid_count,
    leaderPaddle: r.leader_paddle,
    round: r.round,
    awardedByPaddle: r.awarded_by_paddle,
    designatedUserId: r.designated_user_id,
    designatedPaddle: r.designated_paddle,
  };
}

export async function lots(limit = 200): Promise<AdminLotRow[]> {
  const rows = await query<AdminLotDbRow>(
    `${ADMIN_LOT_SELECT} ORDER BY a.opens_at DESC LIMIT $1`,
    [limit],
  );
  return rows.map(toAdminLot);
}

/** One lot, for its page on the dashboard. Null if there is no such lot. */
export async function lot(lotId: string): Promise<AdminLotRow | null> {
  const row = await queryOne<AdminLotDbRow>(
    `${ADMIN_LOT_SELECT} WHERE a.lot_id = $1`,
    [lotId],
  );
  return row ? toAdminLot(row) : null;
}

/* ── A lot's pressers ─────────────────────────────────────────────────────── */

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * WHO MAY BE GIVEN THIS LOT
 *
 * One row per bidder who pressed on a lot, carrying how much. This is the list
 * the instant-winner picker is built from, so it decides what an admin is able
 * to choose — which is why it is grouped from `bids` rather than assembled from
 * `lot_participants`: somebody who entered a lot and never pressed is not a
 * candidate to win it, and should not be one click away from being handed it
 * by mistake.
 *
 * `status` travels with each candidate so a suspended account is visible in the
 * list rather than discovered after it has been handed a lot.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export interface LotBidder {
  userId: number;
  name: string;
  paddle: string;
  /** Every point their presses on this lot cost them. */
  spentPts: number;
  /** The round of their last press. */
  lastRound: number;
  /** How many times they pressed. */
  bidCount: number;
  status: "active" | "suspended" | "closed";
  /** Their wallet balance now — what they hold to press with. */
  balancePts: number;
}

/** Every presser on each of these lots, last presser first, in one query. */
async function candidatesFor(
  lotIds: string[],
): Promise<Map<string, LotBidder[]>> {
  const candidates = await query<{
    lot_id: string;
    user_id: number;
    name: string;
    paddle: string;
    status: LotBidder["status"];
    bid_count: number;
    spent_pts: number;
    last_round: number;
    balance_pts: number;
  }>(
    /*
     * The last presser first — who takes the lot if nobody presses again, and
     * so the ordinary answer — then everyone else by how recently they pressed.
     */
    `SELECT b.lot_id, b.user_id, u.name, u.paddle, u.status,
            count(*)::int AS bid_count,
            COALESCE(sum(b.cost_pts), 0)::int AS spent_pts,
            max(b.round) AS last_round,
            COALESCE((SELECT pts FROM balances WHERE user_id = b.user_id), 0)
              AS balance_pts
       FROM bids b JOIN users u ON u.id = b.user_id
      WHERE b.lot_id = ANY($1::text[])
      GROUP BY b.lot_id, b.user_id, u.name, u.paddle, u.status
      ORDER BY b.lot_id, max(b.id) DESC`,
    [lotIds],
  );

  const byLot = new Map<string, LotBidder[]>();
  for (const c of candidates) {
    const list = byLot.get(c.lot_id) ?? [];
    list.push({
      userId: c.user_id,
      name: c.name,
      paddle: c.paddle,
      spentPts: c.spent_pts,
      lastRound: c.last_round,
      bidCount: c.bid_count,
      status: c.status,
      balancePts: c.balance_pts,
    });
    byLot.set(c.lot_id, list);
  }
  return byLot;
}

/** The pressers on one lot, last presser first. */
export async function lotCandidates(lotId: string): Promise<LotBidder[]> {
  return (await candidatesFor([lotId])).get(lotId) ?? [];
}

export interface AdminUserRow {
  id: number;
  name: string;
  paddle: string;
  phone: string;
  status: "active" | "suspended" | "closed";
  role: "bidder" | "admin";
  verified: boolean;
  balancePts: number;
  bidCount: number;
  createdAt: string;
}

/**
 * The newest accounts, or — given a search — the accounts it matches: part of
 * the paddle, the name or family name (any case), or of the phone number. The
 * phone is searched but still never shown (see the table on /admin).
 */
export async function users(limit = 200, search = ""): Promise<AdminUserRow[]> {
  const term = search.trim();
  /* % and _ are wildcards to LIKE; a search for "Т_1" means the characters. */
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  /* A phone search only when what was typed is a number: "Т-616" is a paddle,
     and its digits would also match every phone with 616 in it. */
  const digits = /^[\d\s+\-().]+$/.test(term) ? term.replace(/\D/g, "") : "";
  const rows = await query<{
    id: number;
    name: string;
    paddle: string;
    phone: string;
    status: AdminUserRow["status"];
    role: AdminUserRow["role"];
    phone_verified_at: Date | null;
    balance_pts: number | null;
    bid_count: number;
    created_at: Date;
  }>(
    `SELECT u.id, u.name, u.paddle, u.phone, u.status, u.role, u.phone_verified_at,
            b.pts AS balance_pts,
            (SELECT count(*) FROM bids WHERE user_id = u.id)::int AS bid_count,
            u.created_at
       FROM users u LEFT JOIN balances b ON b.user_id = u.id
      WHERE $2 = ''
         OR u.paddle ILIKE $3
         OR u.name ILIKE $3
         OR u.family_name ILIKE $3
         OR ($4 <> '' AND u.phone LIKE '%' || $4 || '%')
      ORDER BY u.id DESC LIMIT $1`,
    [limit, term, like, digits],
  );

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    paddle: r.paddle,
    phone: r.phone,
    status: r.status,
    role: r.role,
    verified: r.phone_verified_at !== null,
    balancePts: r.balance_pts ?? 0,
    bidCount: r.bid_count,
    createdAt: r.created_at.toISOString(),
  }));
}

/* ── The contact inbox ───────────────────────────────────────────────────── */

/**
 * Messages sent through /contact.
 *
 * ⚠ Unhandled first, then newest — not simply newest.
 *
 * The point of an inbox is the queue, and a plain reverse-chronological list
 * buries the oldest unanswered message under every new one. That is exactly
 * backwards: the message somebody has been waiting longest on is the one that
 * most needs answering.
 *
 * `contact` is shown in full, unlike the bidder table's deliberately hidden
 * phone numbers. It is the whole purpose of the row — a message you cannot
 * reply to is not a contact form.
 */
export interface ContactRow {
  id: number;
  name: string;
  /** However they asked to be reached — a phone number or an email. */
  contact: string;
  topic: string;
  message: string;
  createdAt: string;
  handledAt: string | null;
}

export async function contactMessages(limit = 100): Promise<ContactRow[]> {
  const rows = await query<{
    id: number;
    name: string;
    contact: string;
    topic: string;
    message: string;
    created_at: Date;
    handled_at: Date | null;
  }>(
    `SELECT id, name, contact, topic, message, created_at, handled_at
       FROM contact_messages
      ORDER BY handled_at IS NOT NULL, created_at DESC
      LIMIT $1`,
    [limit],
  );

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    contact: r.contact,
    topic: r.topic,
    message: r.message,
    createdAt: r.created_at.toISOString(),
    handledAt: r.handled_at?.toISOString() ?? null,
  }));
}

/** How many are still waiting — the number worth putting on the panel heading. */
export async function unhandledContactCount(): Promise<number> {
  const row = await queryOne<{ n: number }>(
    "SELECT count(*)::int AS n FROM contact_messages WHERE handled_at IS NULL",
  );
  return row?.n ?? 0;
}
