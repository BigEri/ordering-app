import { describe, expect, it } from "vitest";

import { xpayLinkExpirationIso } from "./parse";
import {
  PREPAID_ABANDON_TIMEOUT_MS,
  PREPAID_LINK_REUSE_WINDOW_MS,
  PREPAID_XPAY_LINK_EXPIRATION_HOURS,
} from "./prepaidParse";

describe("prepaid XPay link expiration", () => {
  it("uses the same whole-hour Nexi TTL as table pay-later", () => {
    const from = Date.parse("2026-12-04T12:00:00.000Z");
    expect(PREPAID_XPAY_LINK_EXPIRATION_HOURS).toBe(24);
    expect(xpayLinkExpirationIso(from, PREPAID_XPAY_LINK_EXPIRATION_HOURS)).toBe("2026-12-05T12:00:00Z");
    expect(PREPAID_ABANDON_TIMEOUT_MS).toBe(5 * 60 * 1000);
    expect(PREPAID_LINK_REUSE_WINDOW_MS).toBeLessThan(PREPAID_ABANDON_TIMEOUT_MS);
  });
});
