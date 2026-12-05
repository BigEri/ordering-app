"use client";

import * as React from "react";

import { markKioskBillPaidByXpay, markKioskXpayFlow, clearKioskXpayFlow, markKioskXpayTipMissing } from "../lib/client/kioskBillClose";
import {
  clearKioskSplitPayContinue,
  markKioskSplitPayContinue,
  shouldResumeSplitAfterPay,
} from "../lib/client/kioskSplitPay";
import { requestTableBillSyncBurst } from "../lib/client/tableBillSync";
import { clearTableBillSession } from "../lib/client/tableBillSession";
import { shouldUseWebPrepaidRedirect } from "../lib/client/webPrepaidSession";
import { buildKioskWelcomeUrl } from "../lib/kiosk/nav";
import { postPosJsonData } from "../lib/pos/postPosJson";
import { formatSandboxEurFromTillMajor } from "../lib/xpay/sandboxEur";
import { useLanguage } from "./LanguageProvider";
import { useOrders } from "./OrdersProvider";

export type XpayKioskPayment = {
  paymentId: string;
  payUrl: string;
  qrDataUrl: string | null;
  amountCzk: number;
  tipAmountCzk?: number;
  status?: string;
  tillError?: string | null;
  tillSettled?: boolean;
  split?: boolean;
  demoSandbox?: boolean;
  nexiSandbox?: boolean;
  prepaid?: boolean;
  orderConfirmed?: boolean;
  prepaidStatus?: string | null;
  prepaidUiSnapshot?: {
    lines: Array<{ name: string; qty: number; unitPriceCzk: number }>;
    totalCzk: number;
  } | null;
};

function formatCzk(value: number) {
  return `${value} Kč`;
}

function waitMs(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function mergePayment(prev: XpayKioskPayment, data: XpayKioskPayment): XpayKioskPayment {
  return {
    ...prev,
    ...data,
    split: prev.split || data.split,
    prepaid: prev.prepaid || data.prepaid,
    amountCzk: prev.amountCzk > 0 ? prev.amountCzk : data.amountCzk,
    tipAmountCzk: (prev.tipAmountCzk ?? 0) > 0 ? prev.tipAmountCzk : data.tipAmountCzk,
    prepaidUiSnapshot: data.prepaidUiSnapshot ?? prev.prepaidUiSnapshot,
    orderConfirmed: Boolean(data.orderConfirmed ?? prev.orderConfirmed),
  };
}

type RemainingBill = {
  remaining: boolean | null;
  lines: Array<{ name: string; detail?: string; qty: number; unitPriceCzk: number; itemId?: number; orderId?: number }>;
  totalCzk: number;
};

async function fetchRemainingBill(tableFields: Record<string, unknown>): Promise<RemainingBill> {
  const r = await postPosJsonData<{
    open?: boolean;
    lines?: Array<{ name: string; detail?: string; qty: number; unitPriceCzk: number; itemId?: number; orderId?: number }>;
    totalCzk?: number;
  }>("/api/pos/table-open-bill", tableFields);
  if (!r.ok) return { remaining: null, lines: [], totalCzk: 0 };
  const lines = Array.isArray(r.data.lines) ? r.data.lines : [];
  const totalCzk = typeof r.data.totalCzk === "number" && Number.isFinite(r.data.totalCzk) ? r.data.totalCzk : 0;
  return { remaining: r.data.open === true && lines.length > 0, lines, totalCzk };
}

export function XpayQrDialog({
  payment,
  tableFields,
  onClose,
  onContinueSplit,
  onPrepaidFulfilled,
}: {
  payment: XpayKioskPayment;
  tableFields: Record<string, unknown>;
  onClose: () => void;
  onContinueSplit?: () => void;
  /** Prepaid: po zaplacení + sync do Dotykačky — nepřesměrovávat na welcome. */
  onPrepaidFulfilled?: (payment: XpayKioskPayment) => void;
}) {
  const { t } = useLanguage();
  const { clearOrders, syncTableBillFromDotykacka } = useOrders();
  const [current, setCurrent] = React.useState(payment);
  const [phase, setPhase] = React.useState<"qr" | "paid" | "failed">(payment.status === "paid" ? "paid" : "qr");
  const [tillError, setTillError] = React.useState<string | null>(payment.tillError ?? null);
  const closedRef = React.useRef(false);
  const tableFieldsRef = React.useRef(tableFields);
  tableFieldsRef.current = tableFields;
  const onContinueSplitRef = React.useRef(onContinueSplit);
  onContinueSplitRef.current = onContinueSplit;
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;
  const onPrepaidFulfilledRef = React.useRef(onPrepaidFulfilled);
  onPrepaidFulfilledRef.current = onPrepaidFulfilled;
  const isPrepaid = Boolean(payment.prepaid);
  const webPay = isPrepaid && shouldUseWebPrepaidRedirect();
  const clearOrdersRef = React.useRef(clearOrders);
  clearOrdersRef.current = clearOrders;
  const syncBillRef = React.useRef(syncTableBillFromDotykacka);
  syncBillRef.current = syncTableBillFromDotykacka;
  const splitRef = React.useRef(Boolean(payment.split));
  splitRef.current = Boolean(current.split);

  const currentRef = React.useRef(current);
  currentRef.current = current;

  const resumeSplit = React.useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    requestTableBillSyncBurst();
    if (onContinueSplitRef.current) onContinueSplitRef.current();
    else onCloseRef.current();
  }, []);

  const goWelcome = React.useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    clearKioskSplitPayContinue();
    clearTableBillSession();
    const snap = currentRef.current;
    markKioskBillPaidByXpay({
      amountCzk: snap.amountCzk,
      tipAmountCzk: snap.tipAmountCzk ?? 0,
    });
    clearOrdersRef.current();
    window.location.href = buildKioskWelcomeUrl();
  }, []);

  React.useEffect(() => {
    markKioskXpayFlow();
    return () => clearKioskXpayFlow();
  }, []);

  React.useEffect(() => {
    setCurrent(payment);
    setPhase(payment.status === "paid" ? "paid" : "qr");
  }, [payment]);

  React.useEffect(() => {
    if (phase !== "qr") return;
    let cancelled = false;
    const tick = async () => {
      const r = await postPosJsonData<XpayKioskPayment>("/api/pos/xpay/status", {
        ...tableFieldsRef.current,
        paymentId: current.paymentId,
      });
      if (cancelled || !r.ok) return;
      setCurrent((prev) => mergePayment(prev, r.data));
      if (r.data.tillError) setTillError(r.data.tillError);
      if (r.data.status === "paid") {
        setPhase("paid");
        return;
      }
      if (r.data.status === "failed" || r.data.status === "cancelled") {
        setPhase("failed");
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [phase, current.paymentId]);

  React.useEffect(() => {
    if (phase !== "paid") return;

    if (isPrepaid) {
      let cancelled = false;
      const run = async () => {
        for (let i = 0; i < 12 && !cancelled; i += 1) {
          const r = await postPosJsonData<XpayKioskPayment>("/api/pos/xpay/status", {
            ...tableFieldsRef.current,
            paymentId: current.paymentId,
          });
          if (cancelled) return;
          if (r.ok) {
            const merged = mergePayment(currentRef.current, r.data);
            setCurrent(merged);
            if (r.data.tillError) setTillError(r.data.tillError);
            if (r.data.orderConfirmed || r.data.prepaidStatus === "fulfilled") {
              setTillError(null);
              if (!closedRef.current) {
                closedRef.current = true;
                onPrepaidFulfilledRef.current?.(merged);
              }
              return;
            }
            if (r.data.tillError && i >= 6) setTillError(r.data.tillError);
          }
          await waitMs(800);
        }
      };
      void run();
      return () => {
        cancelled = true;
      };
    }

    markKioskBillPaidByXpay({
      amountCzk: current.amountCzk,
      tipAmountCzk: current.tipAmountCzk ?? 0,
    });
    const isSplit = splitRef.current;
    if (!isSplit) {
      clearOrdersRef.current();
      clearTableBillSession();
      let cancelled = false;
      let welcomeTimer = 0;
      const run = async () => {
        for (let i = 0; i < 6 && !cancelled; i += 1) {
          const r = await postPosJsonData<XpayKioskPayment>("/api/pos/xpay/status", {
            ...tableFieldsRef.current,
            paymentId: current.paymentId,
          });
          if (cancelled) return;
          if (r.ok) {
            setCurrent((prev) => mergePayment(prev, r.data));
            if (r.data.tillSettled) {
              setTillError(null);
              markKioskXpayTipMissing(false);
              break;
            }
            if (r.data.tillError?.includes("spropitné")) markKioskXpayTipMissing(true);
            if (r.data.tillError && i >= 4) setTillError(r.data.tillError);
          }
          await waitMs(700);
        }
        if (!cancelled) welcomeTimer = window.setTimeout(() => goWelcome(), 1200);
      };
      void run();
      return () => {
        cancelled = true;
        window.clearTimeout(welcomeTimer);
      };
    }

    let cancelled = false;
    markKioskSplitPayContinue();

    const run = async () => {
      for (let i = 0; i < 8 && !cancelled; i += 1) {
        const r = await postPosJsonData<XpayKioskPayment>("/api/pos/xpay/status", {
          ...tableFieldsRef.current,
          paymentId: current.paymentId,
        });
        if (cancelled) return;
        if (r.ok) {
          setCurrent((prev) => mergePayment({ ...prev, split: true }, r.data));
          if (r.data.tillError?.includes("spropitné")) markKioskXpayTipMissing(true);
          if (r.data.tillSettled) {
            setTillError(null);
            markKioskXpayTipMissing(false);
            break;
          }
          if (r.data.tillError && i >= 5) setTillError(r.data.tillError);
        }
        await waitMs(700);
      }
      if (cancelled) return;

      let remaining: boolean | null = null;
      for (let i = 0; i < 8 && !cancelled; i += 1) {
        const snap = await fetchRemainingBill(tableFieldsRef.current);
        if (cancelled) return;
        remaining = snap.remaining;
        if (snap.remaining === true) {
          syncBillRef.current({ lines: snap.lines, totalCzk: snap.totalCzk });
          break;
        }
        if (snap.remaining === false && i >= 3) break;
        await waitMs(700);
      }
      if (cancelled) return;

      if (shouldResumeSplitAfterPay({ split: true, remaining }) === "resume") {
        resumeSplit();
        return;
      }
      goWelcome();
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [phase, current.paymentId, goWelcome, resumeSplit, isPrepaid]);

  const dismiss = React.useCallback(() => {
    if (isPrepaid) {
      if (phase === "paid" && (current.orderConfirmed || current.prepaidStatus === "fulfilled")) {
        if (closedRef.current) return;
        closedRef.current = true;
        onPrepaidFulfilledRef.current?.(current);
        return;
      }
      if (closedRef.current) return;
      closedRef.current = true;
      onCloseRef.current();
      return;
    }
    if (phase === "paid" && current.split) {
      resumeSplit();
      return;
    }
    if (phase === "paid" && !current.split) {
      goWelcome();
      return;
    }
    if (closedRef.current) return;
    closedRef.current = true;
    onCloseRef.current();
  }, [phase, current, current.split, resumeSplit, goWelcome, isPrepaid]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("bill.xpay.title")}
      className="modalOverlay modalOverlay--55"
    >
      <div onClick={(e) => e.stopPropagation()} className="modalCard modalCard--md xpayQrCard">
        {phase === "paid" ? (
          <>
            <strong className="modalTitle">{t("paid.modal.title")}</strong>
            <p className="textMuted" style={{ margin: 0 }}>
              {(current.tipAmountCzk ?? 0) > 0
                ? t("paid.modal.bodyWithTip")
                    .replace("{{total}}", formatCzk(current.amountCzk))
                    .replace("{{tip}}", formatCzk(current.tipAmountCzk ?? 0))
                : t("paid.modal.bodyWithTotal").replace("{{total}}", formatCzk(current.amountCzk))}
            </p>
            {current.split ? (
              <p className="textMuted" style={{ margin: 0 }}>
                {t("bill.split.nextGuestBody")}
              </p>
            ) : null}
            {tillError ? (
              <p className="textMuted2" style={{ margin: 0, fontSize: 13 }}>
                {tillError.includes("spropitné")
                  ? t("bill.xpay.tipMissing")
                  : isPrepaid
                    ? t("bill.xpay.prepaidFulfillPending")
                    : t("bill.xpay.tillPending")}
              </p>
            ) : isPrepaid && !(current.orderConfirmed || current.prepaidStatus === "fulfilled") ? (
              <p className="textMuted2" style={{ margin: 0, fontSize: 13 }}>
                {t("bill.xpay.prepaidFulfillPending")}
              </p>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" className="chip" onClick={() => void dismiss()} style={{ cursor: "pointer" }}>
                {current.split ? t("bill.split.nextGuestContinue") : t("paid.modal.close")}
              </button>
            </div>
          </>
        ) : phase === "failed" ? (
          <>
            <strong className="modalTitle">{t("bill.xpay.failedTitle")}</strong>
            <p className="textMuted" style={{ margin: 0 }}>
              {t("bill.xpay.failedBody")}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" className="chip" onClick={() => void dismiss()} style={{ cursor: "pointer" }}>
                {t("bill.modal.close")}
              </button>
            </div>
          </>
        ) : (
          <>
            <header className="modalCard__header">
              <div className="modalCard__headerCol" style={{ gap: 2 }}>
                <strong className="modalTitle">{t("bill.xpay.title")}</strong>
                <span className="textMuted2">
                  {webPay ? t("bill.xpay.subtitleWeb") : t("bill.xpay.subtitle")}
                </span>
              </div>
              <button type="button" className="chip" onClick={() => void dismiss()} style={{ cursor: "pointer" }}>
                {t("bill.modal.close")}
              </button>
            </header>
            {webPay ? (
              <div style={{ display: "grid", gap: 12, justifyItems: "center", padding: "8px 0 4px" }}>
                <p className="xpayQrAmount" style={{ margin: 0 }}>
                  {formatCzk(current.amountCzk)}
                </p>
                <a
                  href={current.payUrl}
                  className="btnPrimary"
                  style={{ textDecoration: "none", display: "inline-flex", justifyContent: "center" }}
                >
                  {t("bill.xpay.openPay")}
                </a>
                <p className="textMuted" style={{ margin: 0, textAlign: "center", fontSize: 13 }}>
                  {t("bill.xpay.webWaitHint")}
                </p>
              </div>
            ) : (
              <>
                {current.qrDataUrl ? (
                  <img src={current.qrDataUrl} alt={t("bill.xpay.title")} className="xpayQrImg" width={280} height={280} />
                ) : (
                  <p className="textMuted">{t("bill.xpay.loading")}</p>
                )}
                <p className="xpayQrAmount">{formatCzk(current.amountCzk)}</p>
                {current.nexiSandbox ? (
                  <p className="textMuted2" style={{ margin: "0 0 8px", textAlign: "center" }}>
                    {t("bill.xpay.nexiSandboxAmount").replace(
                      "{{eur}}",
                      formatSandboxEurFromTillMajor(current.amountCzk),
                    )}
                  </p>
                ) : null}
                <p className="textMuted" style={{ margin: 0, textAlign: "center" }}>
                  {current.demoSandbox
                    ? t("bill.xpay.sandboxHint")
                    : current.nexiSandbox
                      ? t("bill.xpay.nexiSandboxHint")
                      : t("bill.xpay.hint")}
                </p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
