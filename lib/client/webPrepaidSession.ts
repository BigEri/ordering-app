/** SessionStorage key — návrat z Nexi HPP na webu (ne kiosk QR). */
export const WEB_PREPAID_SESSION_KEY = "tf.webPrepaid.pending";

export type WebPrepaidPendingSession = {
  paymentId: string;
  payUrl: string;
  amountCzk: number;
  tipAmountCzk?: number;
  deviceId: string;
  tableId: string;
  tableLabel?: string;
  restaurantId?: string | null;
  clientRequestId?: string | null;
  prepaidUiSnapshot?: {
    lines: Array<{ name: string; qty: number; unitPriceCzk: number }>;
    totalCzk: number;
  } | null;
  savedAtMs: number;
};

const MAX_AGE_MS = 30 * 60 * 1000;

export function saveWebPrepaidPending(session: Omit<WebPrepaidPendingSession, "savedAtMs">): void {
  if (typeof window === "undefined") return;
  try {
    const payload: WebPrepaidPendingSession = { ...session, savedAtMs: Date.now() };
    window.sessionStorage.setItem(WEB_PREPAID_SESSION_KEY, JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

export function loadWebPrepaidPending(): WebPrepaidPendingSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(WEB_PREPAID_SESSION_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw) as WebPrepaidPendingSession;
    if (!j || typeof j.paymentId !== "string" || !j.paymentId.trim()) return null;
    if (typeof j.savedAtMs !== "number" || Date.now() - j.savedAtMs > MAX_AGE_MS) {
      clearWebPrepaidPending();
      return null;
    }
    return j;
  } catch {
    return null;
  }
}

export function clearWebPrepaidPending(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(WEB_PREPAID_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

/** Web (prohlížeč / telefon): platba přes redirect na Nexi, ne QR na tabletu. */
export function shouldUseWebPrepaidRedirect(): boolean {
  if (typeof navigator === "undefined") return true;
  return !/TableOrderingKiosk/i.test(navigator.userAgent);
}
