import { describe, expect, it } from "vitest";

import { xpayLinkExpirationIso } from "./parse";
import { PREPAID_ABANDON_TIMEOUT_MS } from "./prepaidParse";

describe("prepaid XPay link expiration", () => {
  it("uses ~5 minute window for pay-by-link", () => {
    const from = Date.parse("2026-12-04T12:00:00.000Z");
    const hours = PREPAID_ABANDON_TIMEOUT_MS / (60 * 60 * 1000);
    expect(xpayLinkExpirationIso(from, hours)).toBe("2026-12-04T12:05:00.000Z");
  });
});
