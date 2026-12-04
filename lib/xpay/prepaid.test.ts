import { describe, expect, it } from "vitest";

import {
  parsePrepaidPosLines,
  parsePrepaidUiSnapshot,
  PREPAID_ABANDON_TIMEOUT_MS,
  PREPAID_XPAY_LINK_EXPIRATION_HOURS,
  sumPrepaidLinesCzk,
} from "./prepaidParse";

describe("parsePrepaidPosLines", () => {
  it("accepts valid cart lines", () => {
    const lines = parsePrepaidPosLines([
      { menuItemId: "p:soup", qty: 2, unitPriceCzk: 56, name: "Polévka" },
      {
        menuItemId: "p:beer",
        qty: 1,
        unitPriceCzk: 45,
        dotykackaCustomizations: [{ productCustomizationId: 1, productId: 9, qty: 1 }],
      },
    ]);
    expect(lines).toHaveLength(2);
    expect(sumPrepaidLinesCzk(lines!)).toBe(2 * 56 + 45);
    expect(lines![1]!.dotykackaCustomizations?.[0]?.productId).toBe(9);
  });

  it("rejects missing menuItemId or empty array", () => {
    expect(parsePrepaidPosLines([])).toBeNull();
    expect(parsePrepaidPosLines([{ qty: 1, unitPriceCzk: 10 }])).toBeNull();
    expect(parsePrepaidPosLines([{ menuItemId: "x", qty: 0, unitPriceCzk: 10 }])).toBeNull();
  });
});

describe("parsePrepaidUiSnapshot", () => {
  it("round-trips JSON snapshot", () => {
    const snap = parsePrepaidUiSnapshot(
      JSON.stringify({
        lines: [{ name: "Polévka", qty: 1, unitPriceCzk: 56 }],
        totalCzk: 56,
      }),
    );
    expect(snap).toEqual({
      lines: [{ name: "Polévka", qty: 1, unitPriceCzk: 56 }],
      totalCzk: 56,
    });
  });

  it("returns null for garbage", () => {
    expect(parsePrepaidUiSnapshot(null)).toBeNull();
    expect(parsePrepaidUiSnapshot("{")).toBeNull();
  });
});

describe("prepaid timeouts", () => {
  it("keeps short Tableflow abandon and whole-hour Nexi link TTL", () => {
    expect(PREPAID_ABANDON_TIMEOUT_MS).toBe(5 * 60 * 1000);
    expect(PREPAID_XPAY_LINK_EXPIRATION_HOURS).toBeGreaterThanOrEqual(1);
  });
});
