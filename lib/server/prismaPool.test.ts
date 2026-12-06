import { describe, expect, it } from "vitest";

import { applyServerlessPoolParams } from "./prismaPool";

describe("applyServerlessPoolParams", () => {
  it("leaves local URLs unchanged", () => {
    const raw = "postgresql://u:p@localhost/db";
    expect(applyServerlessPoolParams(raw, false)).toBe(raw);
  });

  it("adds a small pool on Vercel", () => {
    expect(applyServerlessPoolParams("postgresql://u:p@ep.neon.tech/db", true)).toBe(
      "postgresql://u:p@ep.neon.tech/db?connection_limit=5&pool_timeout=20",
    );
  });

  it("raises an explicit limit of 1 so one Fluid instance can send an order", () => {
    expect(
      applyServerlessPoolParams("postgresql://u:p@ep.neon.tech/db?sslmode=require&connection_limit=1", true),
    ).toBe("postgresql://u:p@ep.neon.tech/db?sslmode=require&connection_limit=5&pool_timeout=20");
  });

  it("keeps a higher explicit limit", () => {
    expect(applyServerlessPoolParams("postgresql://u:p@ep.neon.tech/db?connection_limit=10", true)).toBe(
      "postgresql://u:p@ep.neon.tech/db?connection_limit=10&pool_timeout=20",
    );
  });
});
