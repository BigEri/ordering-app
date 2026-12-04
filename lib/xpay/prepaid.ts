import { nowIso } from "../server/db";
import { prisma } from "../server/prisma";
import { recordIntegrationAuditEvent } from "../server/integrationAudit";
import { getDotykackaConfig } from "../dotykacka/config";
import { syncOrderConfirmedToDotykacka, syncXpayPaidToDotykacka } from "../dotykacka/syncOrder";
import { markRestaurantXpayError, markRestaurantXpayOk } from "../server/restaurantXpay";
import { cancelXpayPayByLink, type XpayCredentials } from "./client";
import {
  parsePrepaidPosLines,
  PREPAID_ABANDON_TIMEOUT_MS,
  type PrepaidOrderStatus,
  type PrepaidPosLine,
} from "./prepaidParse";

export {
  PREPAID_ABANDON_TIMEOUT_MS,
  PREPAID_LINK_REUSE_WINDOW_MS,
  PREPAID_XPAY_LINK_EXPIRATION_HOURS,
  parsePrepaidPosLines,
  parsePrepaidUiSnapshot,
  prepaidIsActive,
  sumPrepaidLinesCzk,
  type PrepaidOrderStatus,
  type PrepaidPosLine,
  type PrepaidUiSnapshot,
} from "./prepaidParse";

export async function cancelPrepaidOrdersForPayments(paymentIds: string[], status: "cancelled" | "expired"): Promise<void> {
  if (paymentIds.length === 0) return;
  const ts = nowIso();
  await prisma.prepaidOrder.updateMany({
    where: {
      paymentId: { in: paymentIds },
      status: { in: ["awaiting_payment", "paid_fulfilling", "fulfill_failed"] },
    },
    data: { status, updatedAtIso: ts, fulfillError: status === "expired" ? "Vypršel čas na platbu." : null },
  });
}

/** Zruší pending XPay + prepaid starší než timeout (volá se při create/status). */
export async function expireStalePrepaidPayments(creds: XpayCredentials | null): Promise<void> {
  const cutoff = new Date(Date.now() - PREPAID_ABANDON_TIMEOUT_MS).toISOString();
  const stale = await prisma.prepaidOrder.findMany({
    where: {
      status: "awaiting_payment",
      createdAtIso: { lt: cutoff },
      payment: { status: "pending" },
    },
    select: { paymentId: true, payment: { select: { linkId: true } } },
    take: 40,
  });
  if (stale.length === 0) return;
  const ts = nowIso();
  for (const row of stale) {
    if (creds && row.payment.linkId) {
      try {
        await cancelXpayPayByLink(creds, row.payment.linkId);
      } catch {
        /* expirace nesmí blokovat */
      }
    }
    await prisma.xpayPayment.updateMany({
      where: { id: row.paymentId, status: "pending" },
      data: { status: "cancelled", cancelledAtIso: ts, updatedAtIso: ts },
    });
  }
  await cancelPrepaidOrdersForPayments(
    stale.map((s) => s.paymentId),
    "expired",
  );
}

/**
 * Po zaplacení: nejdřív syncOrderConfirmedToDotykacka, pak syncXpayPaidToDotykacka.
 * Idempotentní — opakovaný webhook / poll je no-op po fulfilled.
 */
export async function fulfillPrepaidOrder(paymentId: string): Promise<{
  ok: boolean;
  status: PrepaidOrderStatus | null;
  error?: string;
}> {
  const prepaid = await prisma.prepaidOrder.findUnique({ where: { paymentId } });
  if (!prepaid) return { ok: true, status: null };
  if (prepaid.status === "fulfilled" && prepaid.fulfilledAtIso) {
    return { ok: true, status: "fulfilled" };
  }
  if (prepaid.status === "cancelled" || prepaid.status === "expired") {
    return { ok: false, status: prepaid.status as PrepaidOrderStatus, error: "Platba už není aktivní." };
  }

  const payment = await prisma.xpayPayment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status !== "paid") {
    return { ok: false, status: prepaid.status as PrepaidOrderStatus, error: "Platba ještě není zaplacená." };
  }

  // Lock: awaiting_payment / fulfill_failed → paid_fulfilling.
  // Zaseklé paid_fulfilling (>45 s) lze převzít (crash mid-fulfill); čerstvý lock = double webhook no-op.
  const lockTs = nowIso();
  const staleLockCutoff = new Date(Date.now() - 45_000).toISOString();
  const locked = await prisma.prepaidOrder.updateMany({
    where: {
      paymentId,
      OR: [
        { status: { in: ["awaiting_payment", "fulfill_failed"] } },
        { status: "paid_fulfilling", updatedAtIso: { lt: staleLockCutoff } },
      ],
    },
    data: { status: "paid_fulfilling", updatedAtIso: lockTs, fulfillError: null },
  });
  if (locked.count === 0) {
    const again = await prisma.prepaidOrder.findUnique({ where: { paymentId } });
    if (again?.status === "fulfilled") return { ok: true, status: "fulfilled" };
    if (again?.status === "paid_fulfilling") {
      return { ok: false, status: "paid_fulfilling", error: again.fulfillError ?? "Objednávka se odesílá…" };
    }
    return {
      ok: false,
      status: (again?.status as PrepaidOrderStatus) ?? null,
      error: again?.fulfillError ?? "Nelze dokončit objednávku.",
    };
  }

  let lines: PrepaidPosLine[] = [];
  try {
    lines = parsePrepaidPosLines(JSON.parse(prepaid.linesJson) as unknown) ?? [];
  } catch {
    lines = [];
  }
  if (lines.length === 0) {
    const ts = nowIso();
    await prisma.prepaidOrder.update({
      where: { paymentId },
      data: {
        status: "fulfill_failed",
        fulfillError: "Chybí položky prepaid objednávky.",
        updatedAtIso: ts,
      },
    });
    return { ok: false, status: "fulfill_failed", error: "Chybí položky prepaid objednávky." };
  }

  const cfg = await getDotykackaConfig(prepaid.restaurantId);
  if (!cfg) {
    const ts = nowIso();
    const err = "Dotykačka není napojená.";
    await prisma.prepaidOrder.update({
      where: { paymentId },
      data: { status: "fulfill_failed", fulfillError: err, updatedAtIso: ts },
    });
    await prisma.xpayPayment.update({
      where: { id: paymentId },
      data: { tillError: err, updatedAtIso: ts },
    });
    return { ok: false, status: "fulfill_failed", error: err };
  }

  const tableIdNum = Number.parseInt(prepaid.tableId, 10);
  const orderPayload = {
    tableId: prepaid.tableId,
    tableLabel: prepaid.tableLabel,
    deviceId: prepaid.deviceId,
    restaurantId: prepaid.restaurantId,
    lines,
    totalCzk: prepaid.totalCzk,
    clientRequestId: prepaid.clientRequestId ?? `prepaid:${paymentId}`,
  };

  const ordered = await syncOrderConfirmedToDotykacka(orderPayload, cfg);
  if (!ordered.ok) {
    const ts = nowIso();
    const err = ordered.error.slice(0, 2000);
    await prisma.prepaidOrder.update({
      where: { paymentId },
      data: { status: "fulfill_failed", fulfillError: err, updatedAtIso: ts },
    });
    await prisma.xpayPayment.update({
      where: { id: paymentId },
      data: { tillError: err, updatedAtIso: ts },
    });
    await markRestaurantXpayError(prepaid.restaurantId, err);
    await recordIntegrationAuditEvent({
      type: "pos_order_failed",
      restaurantId: prepaid.restaurantId,
      actorUserId: null,
      deviceId: prepaid.deviceId,
      details: { paymentId, prepaid: true, error: err },
    });
    return { ok: false, status: "fulfill_failed", error: err };
  }

  await recordIntegrationAuditEvent({
    type: "pos_order_sent",
    restaurantId: prepaid.restaurantId,
    actorUserId: null,
    deviceId: prepaid.deviceId,
    details: { paymentId, prepaid: true, tableId: prepaid.tableId },
  });

  if (!payment.tillSettledAtIso) {
    const paid = await syncXpayPaidToDotykacka({
      cfg,
      tableId: tableIdNum,
      tipAmountCzk: prepaid.tipAmountCzk,
      splitItems: null,
    });
    const tsPay = nowIso();
    if (!paid.ok) {
      const err = paid.error.slice(0, 2000);
      await prisma.prepaidOrder.update({
        where: { paymentId },
        data: { status: "fulfill_failed", fulfillError: err, updatedAtIso: tsPay },
      });
      await prisma.xpayPayment.update({
        where: { id: paymentId },
        data: { tillError: err, updatedAtIso: tsPay },
      });
      await markRestaurantXpayError(prepaid.restaurantId, err);
      return { ok: false, status: "fulfill_failed", error: err };
    }
    await prisma.xpayPayment.update({
      where: { id: paymentId },
      data: { tillSettledAtIso: tsPay, tillError: null, updatedAtIso: tsPay },
    });
    await recordIntegrationAuditEvent({
      type: "xpay_till_settled",
      restaurantId: prepaid.restaurantId,
      actorUserId: null,
      deviceId: prepaid.deviceId,
      details: { paymentId, prepaid: true, tableId: prepaid.tableId, amountHalere: payment.amountHalere },
    });
  }

  const doneTs = nowIso();
  await prisma.prepaidOrder.update({
    where: { paymentId },
    data: {
      status: "fulfilled",
      fulfilledAtIso: doneTs,
      fulfillError: null,
      updatedAtIso: doneTs,
    },
  });
  await markRestaurantXpayOk(prepaid.restaurantId);
  await recordIntegrationAuditEvent({
    type: "prepaid_order_fulfilled",
    restaurantId: prepaid.restaurantId,
    actorUserId: null,
    deviceId: prepaid.deviceId,
    details: { paymentId, tableId: prepaid.tableId, totalCzk: prepaid.totalCzk },
  });
  return { ok: true, status: "fulfilled" };
}
