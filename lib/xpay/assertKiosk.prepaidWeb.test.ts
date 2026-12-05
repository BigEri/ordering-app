import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../server/deviceSecret", () => ({
  DEVICE_SECRET_HEADER: "x-device-secret",
  verifyDeviceSecret: vi.fn(() => true),
}));

vi.mock("../server/kioskDeviceBindings", () => ({
  getKioskDeviceBinding: vi.fn(async () => null),
}));

vi.mock("../server/rateLimit", () => ({
  checkRateLimit: vi.fn(() => ({ ok: true })),
}));

vi.mock("../pos/resolvePosTrustFromPayload", () => ({
  resolvePosTrustFromPayload: vi.fn(async () => ({
    ok: false as const,
    status: 403,
    error: "Unknown or unpaired device for this installation",
  })),
}));

vi.mock("../pos/forwardPos", () => ({
  sanitizePosPayloadForServer: vi.fn((body: unknown) => body),
}));

vi.mock("../server/publicMenuRestaurantResolve", () => ({
  resolvePublicMenuRestaurantIdFromRequestUrl: vi.fn(async () => "public-rid"),
}));

vi.mock("../server/restaurantXpay", () => ({
  isRequirePrepaidOrderEnabled: vi.fn(async () => true),
}));

import { assertKioskPosRequest } from "./assertKiosk";
import { resolvePosTrustFromPayload } from "../pos/resolvePosTrustFromPayload";
import { isRequirePrepaidOrderEnabled } from "../server/restaurantXpay";

describe("assertKioskPosRequest public prepaid fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolvePosTrustFromPayload).mockResolvedValue({
      ok: false,
      status: 403,
      error: "Unknown or unpaired device for this installation",
    });
    vi.mocked(isRequirePrepaidOrderEnabled).mockResolvedValue(true);
  });

  it("rejects unpaired device without allowPublicPrepaidRestaurant", async () => {
    const req = new Request("https://app.tableflow.cz/api/pos/xpay/status", { method: "POST" });
    const r = await assertKioskPosRequest(req, { deviceId: "browser-1", tableId: "5" });
    expect(r.ok).toBe(false);
  });

  it("allows unpaired device when public prepaid is enabled", async () => {
    const req = new Request("https://app.tableflow.cz/api/pos/xpay/create-prepaid-link", { method: "POST" });
    const r = await assertKioskPosRequest(
      req,
      { deviceId: "browser-1", tableId: "5", restaurantId: "public-rid" },
      { allowPublicPrepaidRestaurant: true },
    );
    expect(r).toEqual({
      ok: true,
      restaurantId: "public-rid",
      deviceId: "browser-1",
      sanitized: { deviceId: "browser-1", tableId: "5", restaurantId: "public-rid" },
    });
  });

  it("rejects client restaurantId mismatch on public prepaid path", async () => {
    const req = new Request("https://app.tableflow.cz/api/pos/xpay/create-prepaid-link", { method: "POST" });
    const r = await assertKioskPosRequest(
      req,
      { deviceId: "browser-1", tableId: "5", restaurantId: "evil" },
      { allowPublicPrepaidRestaurant: true },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });
});
