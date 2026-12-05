import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearWebPrepaidPending,
  loadWebPrepaidPending,
  saveWebPrepaidPending,
  shouldUseWebPrepaidRedirect,
  WEB_PREPAID_SESSION_KEY,
} from "./webPrepaidSession";

function stubSessionStorage() {
  const store = new Map<string, string>();
  const sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  vi.stubGlobal("window", { sessionStorage });
  return sessionStorage;
}

describe("webPrepaidSession", () => {
  beforeEach(() => {
    stubSessionStorage();
  });

  afterEach(() => {
    clearWebPrepaidPending();
    vi.unstubAllGlobals();
  });

  it("round-trips pending prepaid session", () => {
    saveWebPrepaidPending({
      paymentId: "pay1",
      payUrl: "https://pay.example/x",
      amountCzk: 120,
      tipAmountCzk: 10,
      deviceId: "d1",
      tableId: "5",
      tableLabel: "Stůl 5",
      restaurantId: "r1",
    });
    const loaded = loadWebPrepaidPending();
    expect(loaded?.paymentId).toBe("pay1");
    expect(loaded?.tableId).toBe("5");
    expect(loaded?.amountCzk).toBe(120);
  });

  it("expires stale sessions", () => {
    window.sessionStorage.setItem(
      WEB_PREPAID_SESSION_KEY,
      JSON.stringify({
        paymentId: "old",
        payUrl: "https://pay.example/x",
        amountCzk: 1,
        deviceId: "d1",
        tableId: "1",
        savedAtMs: Date.now() - 60 * 60 * 1000,
      }),
    );
    expect(loadWebPrepaidPending()).toBeNull();
  });

  it("detects kiosk UA as non-redirect", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla TableOrderingKiosk/1.0" });
    expect(shouldUseWebPrepaidRedirect()).toBe(false);
  });

  it("uses redirect for normal browser UA", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 Chrome" });
    expect(shouldUseWebPrepaidRedirect()).toBe(true);
  });
});
