import { POINT_MNT } from "./auction";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT POINTS COST
 *
 * One table, read by the wallet's cards (to show the price) and by the server
 * (to charge it) — so the figure on the button is the figure on the invoice.
 * Free of server-only imports for that reason.
 *
 * ── Volume discounts ─────────────────────────────────────────────────────────
 *
 * Points used to be sold at face value only. The owner chose tiers on
 * 2026-12-05: a bigger top-up costs less per point. The tier goes by the
 * number of points bought, the same for a package and for an amount typed in.
 * Change the percentages here; nothing else holds them.
 *
 * A cash payment recorded at the admin desk is still credited at face value
 * (admin-write.ts) — these tiers are what the online top-up charges.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Highest threshold first: the first one met wins. */
export const DISCOUNT_TIERS: readonly { minPoints: number; pct: number }[] = [
  { minPoints: 400, pct: 15 },
  { minPoints: 150, pct: 10 },
  { minPoints: 60, pct: 5 },
];

/** The smallest and largest top-up a bidder can type in. */
export const MIN_TOPUP_POINTS = 5;
export const MAX_TOPUP_POINTS = 10_000;

/** Percentage off for this many points; 0 below the first tier. */
export function discountPct(points: number): number {
  return DISCOUNT_TIERS.find((tier) => points >= tier.minPoints)?.pct ?? 0;
}

/** What these points cost with no discount. */
export function faceMnt(points: number): number {
  return points * POINT_MNT;
}

/** What these points cost — the amount the invoice is raised for. */
export function priceMnt(points: number): number {
  return Math.round((faceMnt(points) * (100 - discountPct(points))) / 100);
}

/** A whole number of points inside the allowed range. */
export function isTopupPoints(points: number): boolean {
  return (
    Number.isInteger(points) &&
    points >= MIN_TOPUP_POINTS &&
    points <= MAX_TOPUP_POINTS
  );
}

export interface Package {
  /** Points credited. */
  points: number;
  /** Marketing label, e.g. "Түгээмэл". */
  tag?: string;
}

/** The ready-made cards. Their prices come from `priceMnt`, like any amount. */
export const PACKAGES: readonly Package[] = [
  { points: 25 },
  { points: 60, tag: "Түгээмэл" },
  { points: 150 },
  { points: 400 },
];
