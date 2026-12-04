import { describe, expect, it } from "vitest";

import { aggregateLiveBoardLinesByName, formatLiveBoardQtyLine } from "./liveOrdersBoardFormat";

describe("formatLiveBoardQtyLine", () => {
  it("shows qty× for multiple items", () => {
    expect(formatLiveBoardQtyLine({ name: "Burger", qty: 2 })).toBe("2× Burger");
    expect(formatLiveBoardQtyLine({ name: "Cola", qty: 3, detail: "0,5 l" })).toBe("3× Cola (0,5 l)");
  });

  it("omits qty prefix for single item", () => {
    expect(formatLiveBoardQtyLine({ name: "Burger", qty: 1 })).toBe("Burger");
  });
});

describe("aggregateLiveBoardLinesByName", () => {
  it("merges identical till lines", () => {
    const out = aggregateLiveBoardLinesByName([
      { name: "Burger", qty: 1, unitPriceCzk: 150, source: "till" },
      { name: "Burger", qty: 1, unitPriceCzk: 150, source: "till" },
      { name: "Cola", qty: 2, unitPriceCzk: 45, source: "till" },
      { name: "Burger", qty: 1, unitPriceCzk: 150, source: "prepaid" },
    ]);
    expect(out).toEqual([
      { name: "Burger", qty: 2, unitPriceCzk: 150, source: "till" },
      { name: "Cola", qty: 2, unitPriceCzk: 45, source: "till" },
      { name: "Burger", qty: 1, unitPriceCzk: 150, source: "prepaid" },
    ]);
  });
});
