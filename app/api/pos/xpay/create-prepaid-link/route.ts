import { NextResponse } from "next/server";

import { assertKioskPosRequest } from "../../../../../lib/xpay/assertKiosk";
import { createCartXpayPayment } from "../../../../../lib/xpay/payments";
import type { PrepaidUiSnapshot } from "../../../../../lib/xpay/prepaidParse";

export const dynamic = "force-dynamic";

function parseUiSnapshot(raw: unknown): PrepaidUiSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const linesRaw = o.lines;
  const totalCzk = typeof o.totalCzk === "number" ? o.totalCzk : Number(o.totalCzk);
  if (!Array.isArray(linesRaw) || !Number.isFinite(totalCzk)) return null;
  const lines: PrepaidUiSnapshot["lines"] = [];
  for (const row of linesRaw) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const lr = row as Record<string, unknown>;
    const name = typeof lr.name === "string" ? lr.name.trim() : "";
    const qty = typeof lr.qty === "number" ? lr.qty : Number(lr.qty);
    const unitPriceCzk = typeof lr.unitPriceCzk === "number" ? lr.unitPriceCzk : Number(lr.unitPriceCzk);
    if (!name || !Number.isFinite(qty) || !Number.isFinite(unitPriceCzk)) continue;
    lines.push({ name, qty: Math.round(qty), unitPriceCzk: Math.round(unitPriceCzk) });
  }
  return lines.length > 0 ? { lines, totalCzk: Math.round(totalCzk) } : null;
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = (await req.json()) as unknown;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const trust = await assertKioskPosRequest(req, body, { allowPublicPrepaidRestaurant: true });
  if (!trust.ok) {
    return NextResponse.json({ ok: false, error: trust.error }, { status: trust.status });
  }

  const o = trust.sanitized;
  const tableId =
    typeof o.tableId === "string"
      ? o.tableId.trim()
      : o.tableId != null
        ? String(o.tableId).trim()
        : "";
  const tableLabel = typeof o.tableLabel === "string" ? o.tableLabel.trim() : "";
  const tipPct = typeof o.tipPct === "number" ? o.tipPct : Number(o.tipPct);
  const tipAmount = typeof o.tipAmount === "number" ? o.tipAmount : Number(o.tipAmount);
  const totalCzk = typeof o.totalCzk === "number" ? o.totalCzk : Number(o.totalCzk);
  const locale = typeof o.locale === "string" ? o.locale : null;
  const clientRequestId = typeof o.clientRequestId === "string" ? o.clientRequestId : null;

  const created = await createCartXpayPayment({
    restaurantId: trust.restaurantId,
    deviceId: trust.deviceId,
    tableId,
    tableLabel,
    lines: o.lines,
    totalCzk: Number.isFinite(totalCzk) ? totalCzk : undefined,
    tipPct: Number.isFinite(tipPct) ? tipPct : 0,
    tipAmountCzk: Number.isFinite(tipAmount) ? tipAmount : 0,
    locale,
    clientRequestId,
    uiSnapshot: parseUiSnapshot(o.uiSnapshot),
  });

  if (!created.ok) {
    if ("notConfigured" in created) {
      return NextResponse.json({ ok: false, notConfigured: true }, { status: 404 });
    }
    return NextResponse.json({ ok: false, error: created.error }, { status: created.status ?? 502 });
  }

  return NextResponse.json({ ok: true, ...created.payment });
}
