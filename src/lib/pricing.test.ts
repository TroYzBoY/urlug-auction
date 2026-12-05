import { describe, expect, it } from "vitest";
import { POINT_MNT } from "./auction";
import {
  MAX_TOPUP_POINTS,
  MIN_TOPUP_POINTS,
  PACKAGES,
  discountPct,
  faceMnt,
  isTopupPoints,
  priceMnt,
} from "./pricing";

/**
 * What a top-up costs. The wallet shows these figures and the server charges
 * them, so a mistake here is a wrong invoice.
 */
describe("top-up pricing", () => {
  it("charges face value below the first tier", () => {
    expect(discountPct(59)).toBe(0);
    expect(priceMnt(25)).toBe(25 * POINT_MNT);
  });

  it("takes a bigger percentage off at each tier's threshold", () => {
    expect(discountPct(60)).toBe(5);
    expect(discountPct(149)).toBe(5);
    expect(discountPct(150)).toBe(10);
    expect(discountPct(399)).toBe(10);
    expect(discountPct(400)).toBe(15);
    expect(discountPct(MAX_TOPUP_POINTS)).toBe(15);
  });

  it("prices a typed amount by the same tiers as a package", () => {
    expect(priceMnt(75)).toBe(71_250);
    expect(priceMnt(60)).toBe(57_000);
    expect(priceMnt(400)).toBe(340_000);
  });

  it("always charges whole tögrög, never more than face value", () => {
    for (let points = MIN_TOPUP_POINTS; points <= 1_000; points++) {
      const price = priceMnt(points);
      expect(Number.isInteger(price)).toBe(true);
      expect(price).toBeLessThanOrEqual(faceMnt(points));
      expect(price).toBeGreaterThan(0);
    }
  });

  it("accepts only whole points inside the range", () => {
    expect(isTopupPoints(MIN_TOPUP_POINTS)).toBe(true);
    expect(isTopupPoints(MAX_TOPUP_POINTS)).toBe(true);
    expect(isTopupPoints(MIN_TOPUP_POINTS - 1)).toBe(false);
    expect(isTopupPoints(MAX_TOPUP_POINTS + 1)).toBe(false);
    expect(isTopupPoints(12.5)).toBe(false);
    expect(isTopupPoints(Number.NaN)).toBe(false);
  });

  it("offers only packages a bidder could also type", () => {
    for (const pkg of PACKAGES) expect(isTopupPoints(pkg.points)).toBe(true);
  });
});
