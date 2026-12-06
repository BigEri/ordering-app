import { describe, expect, it } from "vitest";

import {
  aggregateLiveBoardLinesByName,
  formatLiveBoardQtyLine,
  retainTillLinesUntilConfirmed,
} from "./liveOrdersBoardFormat";

describe("formatLiveBoardQtyLine", () => {
  it("shows qty× for multiple items", () => {
    expect(formatLiveBoardQtyLine({ name: "Burger", qty: 2 })).toBe("2× Burger");
    expect(formatLiveBoardQtyLine({ name: "Cola", qty: 3, detail: "0,5 l" })).toBe("3× Cola (0,5 l)");
  });

  it("omits qty prefix for single item", () => {
    expect(formatLiveBoardQtyLine({ name: "Burger", qty: 1 })).toBe("Burger");
  });
});

describe("retainTillLinesUntilConfirmed", () => {
  const previous = {
    billConfirmed: true,
    tillOpen: true,
    tillTotalCzk: 120,
    lines: [{ name: "Pivo", qty: 2, unitPriceCzk: 60, source: "till" as const }],
    displayTotalCzk: 120,
    prepaid: null,
    billError: null,
  };

  it("keeps the last items when the till reply is blank", () => {
    const next = {
      ...previous,
      billConfirmed: false,
      tillOpen: false,
      tillTotalCzk: 0,
      lines: [],
      displayTotalCzk: 0,
      billError: "prázdná odpověď",
    };
    expect(retainTillLinesUntilConfirmed(previous, next)).toMatchObject({
      tillOpen: true,
      tillTotalCzk: 120,
      lines: previous.lines,
      displayTotalCzk: 120,
      billError: null,
    });
  });

  it("clears the items once the till confirms the bill is closed", () => {
    const next = {
      ...previous,
      billConfirmed: true,
      tillOpen: false,
      tillTotalCzk: 0,
      lines: [],
      displayTotalCzk: 0,
    };
    expect(retainTillLinesUntilConfirmed(previous, next).lines).toEqual([]);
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
