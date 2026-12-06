import { describe, expect, it } from "vitest";

import {
  pickTargetOpenOrdersForMerge,
  posActionConfirmed,
  decideFollowUpTableBill,
  shouldCreateOrderWhenListUnreadable,
  shouldRelistOrdersAfterCreateFailure,
  shouldTryNextOpenOrder,
} from "./syncOrderMerge";

describe("pickTargetOpenOrdersForMerge", () => {
  const session = "ordering-app-1-2-dev-table-5";

  it("returns empty for no orders", () => {
    expect(pickTargetOpenOrdersForMerge([], session)).toEqual([]);
  });

  it("puts session external-id first, then others", () => {
    const orders = [
      { orderId: 10, externalId: "other" },
      { orderId: 20, externalId: session },
    ];
    expect(pickTargetOpenOrdersForMerge(orders, session)).toEqual([
      { orderId: 20, externalId: session },
      { orderId: 10, externalId: "other" },
    ]);
  });

  it("tries sole open order when session id missing", () => {
    const orders = [{ orderId: 99, externalId: "staff-manual" }];
    expect(pickTargetOpenOrdersForMerge(orders, session)).toEqual(orders);
  });

  it("prioritizes orders without external-id before other external ids", () => {
    const orders = [
      { orderId: 1, externalId: "a" },
      { orderId: 2 },
      { orderId: 3, externalId: "b" },
    ];
    expect(pickTargetOpenOrdersForMerge(orders, session)).toEqual([
      { orderId: 2 },
      { orderId: 1, externalId: "a" },
      { orderId: 3, externalId: "b" },
    ]);
  });

  it("returns all open orders when all have external-id", () => {
    const orders = [
      { orderId: 1, externalId: "a" },
      { orderId: 2, externalId: "b" },
    ];
    expect(pickTargetOpenOrdersForMerge(orders, session)).toEqual(orders);
  });
});

describe("posActionConfirmed", () => {
  it("accepts code 0 and an order body", () => {
    expect(posActionConfirmed({ code: 0, order: { id: 1 } })).toBe(true);
    expect(posActionConfirmed({ order: { id: 4, paid: true } })).toBe(true);
  });

  it("rejects an empty till response", () => {
    expect(posActionConfirmed(null)).toBe(false);
    expect(posActionConfirmed({})).toBe(false);
    expect(posActionConfirmed({ code: 2001 })).toBe(false);
  });
});

describe("shouldCreateOrderWhenListUnreadable", () => {
  it("continues to create when the till returns an empty list body", () => {
    expect(shouldCreateOrderWhenListUnreadable("Dotykačka order/list: prázdná nebo neplatná odpověď.")).toBe(true);
    expect(shouldCreateOrderWhenListUnreadable("Dotykačka order/list: v odpovědi chybí seznam účtů (orders).")).toBe(
      true,
    );
  });

  it("stops on a real till error", () => {
    expect(shouldCreateOrderWhenListUnreadable("Dotykačka order/list selhal (code 1008).")).toBe(false);
    expect(shouldCreateOrderWhenListUnreadable("Dotykačka pos-actions 404: ")).toBe(false);
  });
});

describe("shouldRelistOrdersAfterCreateFailure", () => {
  it("relists on lock and not-empty", () => {
    expect(shouldRelistOrdersAfterCreateFailure(2001)).toBe(true);
    expect(shouldRelistOrdersAfterCreateFailure(2009)).toBe(true);
    expect(shouldRelistOrdersAfterCreateFailure(undefined)).toBe(true);
  });

  it("skips relist on hard product errors", () => {
    expect(shouldRelistOrdersAfterCreateFailure(1002)).toBe(false);
  });
});

describe("decideFollowUpTableBill", () => {
  it("opens the first bill when this table has no known order", () => {
    expect(decideFollowUpTableBill({ knownOrderId: null, added: false, posActionCode: undefined })).toBe("create");
  });

  it("keeps a follow-up order on the known bill", () => {
    expect(decideFollowUpTableBill({ knownOrderId: 44, added: true, posActionCode: 0 })).toBe("added");
  });

  it("does not open a second bill when the known one is only locked", () => {
    expect(decideFollowUpTableBill({ knownOrderId: 44, added: false, posActionCode: 2001 })).toBe("keep");
  });

  it("opens a new bill only after the previous one is gone", () => {
    expect(decideFollowUpTableBill({ knownOrderId: 44, added: false, posActionCode: 2002 })).toBe("create");
  });
});

describe("shouldTryNextOpenOrder", () => {
  it("tries next on lock and not found", () => {
    expect(shouldTryNextOpenOrder(2001)).toBe(true);
    expect(shouldTryNextOpenOrder(2002)).toBe(true);
    expect(shouldTryNextOpenOrder(2009)).toBe(false);
  });
});
