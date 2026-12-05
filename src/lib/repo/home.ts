import "server-only";
import { query } from "../db";

/**
 * What the catalogue's cards read that no other page does: where each live
 * lot stands right now, and how many people are in it.
 */

export interface LivePrice {
  id: string;
  currentPts: number;
  bidCount: number;
  round: number;
  /** Epoch ms. */
  bidClockEndsAt: number;
  /** Everyone who has pressed on this lot so far — one row each in
      lot_participants, however many times they pressed. */
  participants: number;
}

/**
 * Every running lot's standing price, clock and head count. The count is a
 * scan of lot_participants' primary key, which leads with lot_id, so it stays
 * an index lookup per running lot.
 */
export async function livePrices(): Promise<LivePrice[]> {
  const rows = await query<{
    lot_id: string;
    current_pts: number;
    bid_count: number;
    round: number;
    bid_clock_ends_at: Date;
    participants: number;
  }>(
    `SELECT a.lot_id, a.current_pts, a.bid_count, a.round, a.bid_clock_ends_at,
            (SELECT count(*) FROM lot_participants p
              WHERE p.lot_id = a.lot_id)::int AS participants
       FROM auctions a
      WHERE a.outcome = 'running'`,
  );
  return rows.map((r) => ({
    id: r.lot_id,
    currentPts: r.current_pts,
    bidCount: r.bid_count,
    round: r.round,
    bidClockEndsAt: new Date(r.bid_clock_ends_at).getTime(),
    participants: r.participants,
  }));
}
