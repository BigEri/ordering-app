import { describe, expect, it } from "vitest";

import { xpayLinkExpirationIso } from "./parse";
import { PREPAID_ABANDON_TIMEOUT_MS, PREPAID_XPAY_LINK_EXPIRATION_HOURS } from "./prepaidParse";

describe("prepaid XPay link expiration", () => {
  it("uses whole-hour Nexi TTL, not the 5-minute abandon window", () => {
    const from = Date.parse("2026-12-04T12:00:00.000Z");
    expect(PREPAID_XPAY_LINK_EXPIRATION_HOURS).toBeGreaterThanOrEqual(1);
    expect(PREPAID_XPAY_LINK_EXPIRATION_HOURS).toBe(Math.floor(PREPAID_XPAY_LINK_EXPIRATION_HOURS));
    expect(xpayLinkExpirationIso(from, PREPAID_XPAY_LINK_EXPIRATION_HOURS)).toBe("2026-12-04T13:00:00.000Z");
    // Abandon remains short; must not be used as fractional Nexi hours (floors to 0 → already expired).
    expect(PREPAID_ABANDON_TIMEOUT_MS).toBe(5 * 60 * 1000);
    expect(Math.floor(PREPAID_ABANDON_TIMEOUT_MS / (60 * 60 * 1000))).toBe(0);
  });
});
