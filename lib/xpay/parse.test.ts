import { describe, expect, it } from "vitest";

import {
  buildXpayOrderId,
  classifyXpayOperation,
  czkToHalere,
  extractXpayLinkId,
  extractXpayOrderId,
  extractXpayPayUrl,
  extractXpaySecurityToken,
  formatXpayHttpError,
  halereToCzk,
  xpayLanguageFromLocale,
  xpayLinkExpirationIso,
} from "./parse";

describe("extractXpayOrderId", () => {
  it("reads top-level orderId", () => {
    expect(extractXpayOrderId({ orderId: "tfabc" })).toBe("tfabc");
  });

  it("reads nested order.orderId", () => {
    expect(extractXpayOrderId({ order: { orderId: "nested-1" } })).toBe("nested-1");
  });

  it("reads Nexi notification operation.orderId", () => {
    expect(extractXpayOrderId({ operation: { orderId: "tfnotify", operationResult: "AUTHORIZED" } })).toBe("tfnotify");
  });

  it("reads orderId inside operations[] from GET /orders/{id}", () => {
    expect(extractXpayOrderId({ operations: [{ orderId: "tfget", operationResult: "AUTHORIZED" }] })).toBe("tfget");
  });
});

describe("extractXpayPayUrl / linkId", () => {
  it("reads paymentLink.link and linkId from Nexi pay-by-link payload", () => {
    const payload = {
      paymentLink: { link: "https://xpaysandbox.nexigroup.com/pay/abc", linkId: "lnk-9" },
      securityToken: "tok-1",
    };
    expect(extractXpayPayUrl(payload)).toBe("https://xpaysandbox.nexigroup.com/pay/abc");
    expect(extractXpayLinkId(payload)).toBe("lnk-9");
    expect(extractXpaySecurityToken(payload)).toBe("tok-1");
  });

  it("reads paymentLinks[] from list-style payloads", () => {
    expect(
      extractXpayPayUrl({
        paymentLinks: [{ link: "https://xpaysandbox.nexigroup.com/pay/arr", linkId: "lnk-arr" }],
      }),
    ).toBe("https://xpaysandbox.nexigroup.com/pay/arr");
    expect(
      extractXpayLinkId({
        paymentLinks: [{ link: "https://xpaysandbox.nexigroup.com/pay/arr", linkId: "lnk-arr" }],
      }),
    ).toBe("lnk-arr");
  });
});

describe("classifyXpayOperation", () => {
  it("treats AUTHORIZED / EXECUTED as paid", () => {
    expect(classifyXpayOperation({ operationResult: "AUTHORIZED" })).toBe("paid");
    expect(classifyXpayOperation({ orderStatus: "EXECUTED" })).toBe("paid");
  });

  it("does not close the bill while the guest is still in the phone flow", () => {
    expect(
      classifyXpayOperation({
        orderStatus: { lastOperationType: "AUTHORIZATION", authorizedAmount: "0", capturedAmount: "0" },
        operations: [],
        paymentLinks: [{ status: "VALID" }],
      }),
    ).toBe("pending");
    expect(classifyXpayOperation({ status: "OK", orderStatus: { lastOperationType: "AUTHORIZATION" } })).toBe("pending");
    expect(
      classifyXpayOperation({
        operations: [{ operationResult: "PENDING", operationType: "AUTHORIZATION" }],
        orderStatus: { lastOperationType: "AUTHORIZATION" },
      }),
    ).toBe("pending");
    expect(classifyXpayOperation({ orderStatus: { lastOperationType: "CAPTURE" } })).toBe("pending");
  });

  it("treats DECLINED as failed", () => {
    expect(classifyXpayOperation({ operationResult: "DECLINED" })).toBe("failed");
  });

  it("reads AUTHORIZED inside operations[] (Nexi GET order)", () => {
    expect(
      classifyXpayOperation({
        operations: [{ operationResult: "AUTHORIZED", operationType: "CAPTURE" }],
        orderStatus: { lastOperationType: "CAPTURE" },
      }),
    ).toBe("paid");
  });

  it("reads Nexi webhook operation.operationResult", () => {
    expect(classifyXpayOperation({ operation: { orderId: "tf1", operationResult: "AUTHORIZED" } })).toBe("paid");
  });

  it("defaults to pending", () => {
    expect(classifyXpayOperation({ status: "CREATED" })).toBe("pending");
  });
});

describe("amounts and order id", () => {
  it("converts CZK to halere and back", () => {
    expect(czkToHalere(159)).toBe(15900);
    expect(halereToCzk(15900)).toBe(159);
  });

  it("builds XPay orderId within 27 alphanumeric chars", () => {
    const id = buildXpayOrderId();
    expect(id.startsWith("tf")).toBe(true);
    expect(id.length).toBeLessThanOrEqual(27);
    expect(id).toMatch(/^tf[0-9a-f]+$/);
  });
});

describe("xpayLanguageFromLocale", () => {
  it("maps kiosk locales", () => {
    expect(xpayLanguageFromLocale("cs")).toBe("CES");
    expect(xpayLanguageFromLocale("en")).toBe("ENG");
    expect(xpayLanguageFromLocale("ko")).toBe("KOR");
    expect(xpayLanguageFromLocale(null)).toBe("CES");
  });
});

describe("formatXpayHttpError", () => {
  it("explains CZK not supported on the Nexi demo terminal", () => {
    expect(
      formatXpayHttpError(400, "", {
        errors: [{ code: "400", description: "Currency from request is not supported by terminal" }],
      }),
    ).toMatch(/nepřijímá CZK/);
  });
});

describe("xpayLinkExpirationIso", () => {
  it("returns Nexi-safe ISO timestamp without milliseconds", () => {
    const from = Date.parse("2026-09-18T12:00:00.000Z");
    expect(xpayLinkExpirationIso(from, 24)).toBe("2026-09-19T12:00:00Z");
    expect(xpayLinkExpirationIso(from)).toBe("2026-09-19T12:00:00Z");
    expect(xpayLinkExpirationIso(from, 0.083)).toBe("2026-09-18T13:00:00Z"); // ceil to ≥1h
  });
});
