/**
 * Tableflow abandon: zruší pending prepaid + Nexi link po ~5 min (špička).
 * Nesmí se plést s Nexi `expirationDate`.
 *
 * Magento „Timeout Pay-By-Link“ je jen nastavení CMS pluginu při generování z Magenta —
 * nepřepisuje `expirationDate` z našeho API. Přesto držíme stejné TTL jako pay-later (24 h),
 * které na produkci u Nexi funguje.
 */
export const PREPAID_ABANDON_TIMEOUT_MS = 5 * 60 * 1000;

/** Nexi Pay-by-Link TTL (celé hodiny) — stejné jako klasická platba stolu. */
export const PREPAID_XPAY_LINK_EXPIRATION_HOURS = 24;

/** Idempotence double-tap: znovu použít stejný pending link jen pár sekund (ne celý abandon). */
export const PREPAID_LINK_REUSE_WINDOW_MS = 30 * 1000;

export type PrepaidOrderStatus =
  | "awaiting_payment"
  | "paid_fulfilling"
  | "fulfilled"
  | "fulfill_failed"
  | "expired"
  | "cancelled";

export type PrepaidPosLine = {
  name?: string;
  qty: number;
  unitPriceCzk: number;
  menuItemId: string;
  dotykackaCustomizations?: Array<{
    productCustomizationId: number;
    productId: number;
    qty: number;
  }>;
};

export type PrepaidUiSnapshot = {
  lines: Array<{ name: string; qty: number; unitPriceCzk: number }>;
  totalCzk: number;
};

export function parsePrepaidPosLines(raw: unknown): PrepaidPosLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: PrepaidPosLine[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const o = row as Record<string, unknown>;
    const menuItemId = typeof o.menuItemId === "string" ? o.menuItemId.trim() : "";
    const qty = typeof o.qty === "number" ? o.qty : Number(o.qty);
    const unitPriceCzk = typeof o.unitPriceCzk === "number" ? o.unitPriceCzk : Number(o.unitPriceCzk);
    if (!menuItemId || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPriceCzk) || unitPriceCzk < 0) {
      return null;
    }
    const name = typeof o.name === "string" ? o.name.trim() : undefined;
    const customsRaw = o.dotykackaCustomizations;
    let dotykackaCustomizations: PrepaidPosLine["dotykackaCustomizations"];
    if (Array.isArray(customsRaw) && customsRaw.length > 0) {
      const mapped = customsRaw
        .map((c) => {
          if (!c || typeof c !== "object" || Array.isArray(c)) return null;
          const cr = c as Record<string, unknown>;
          const productCustomizationId = Number(cr.productCustomizationId);
          const productId = Number(cr.productId);
          const cq = typeof cr.qty === "number" && cr.qty > 0 ? cr.qty : 1;
          if (!Number.isFinite(productCustomizationId) || !Number.isFinite(productId)) return null;
          return { productCustomizationId, productId, qty: cq };
        })
        .filter((x): x is NonNullable<typeof x> => x != null);
      if (mapped.length > 0) dotykackaCustomizations = mapped;
    }
    out.push({
      menuItemId,
      qty: Math.round(qty),
      unitPriceCzk: Math.round(unitPriceCzk),
      ...(name ? { name } : {}),
      ...(dotykackaCustomizations ? { dotykackaCustomizations } : {}),
    });
  }
  return out.length > 0 ? out : null;
}

export function sumPrepaidLinesCzk(lines: PrepaidPosLine[]): number {
  return lines.reduce((sum, line) => sum + line.qty * line.unitPriceCzk, 0);
}

export function parsePrepaidUiSnapshot(raw: string | null | undefined): PrepaidUiSnapshot | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const o = parsed as Record<string, unknown>;
    const linesRaw = o.lines;
    const totalCzk = typeof o.totalCzk === "number" ? o.totalCzk : Number(o.totalCzk);
    if (!Array.isArray(linesRaw) || !Number.isFinite(totalCzk)) return null;
    const lines: PrepaidUiSnapshot["lines"] = [];
    for (const row of linesRaw) {
      if (!row || typeof row !== "object" || Array.isArray(row)) continue;
      const lr = row as Record<string, unknown>;
      const name = typeof lr.name === "string" ? lr.name : "";
      const qty = typeof lr.qty === "number" ? lr.qty : Number(lr.qty);
      const unitPriceCzk = typeof lr.unitPriceCzk === "number" ? lr.unitPriceCzk : Number(lr.unitPriceCzk);
      if (!name || !Number.isFinite(qty) || !Number.isFinite(unitPriceCzk)) continue;
      lines.push({ name, qty: Math.round(qty), unitPriceCzk: Math.round(unitPriceCzk) });
    }
    if (lines.length === 0) return null;
    return { lines, totalCzk: Math.round(totalCzk) };
  } catch {
    return null;
  }
}

export function prepaidIsActive(status: string): boolean {
  return status !== "fulfilled" && status !== "expired" && status !== "cancelled";
}
