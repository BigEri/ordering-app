"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import {
  clearWebPrepaidPending,
  loadWebPrepaidPending,
  type WebPrepaidPendingSession,
} from "../../../../lib/client/webPrepaidSession";
import { buildKioskMenuUrl } from "../../../../lib/kiosk/welcomeEntry";
import { postPosJsonData } from "../../../../lib/pos/postPosJson";

type Phase = "working" | "ok" | "fulfill_pending" | "cancelled" | "failed";

function XpayResultInner() {
  const sp = useSearchParams();
  const status = (sp.get("status") ?? "").toLowerCase();
  const cancelled = status === "cancel" || status === "cancelled" || status === "fail";
  const paymentId = (sp.get("pid") ?? "").trim();
  const prepaidFlag = sp.get("prepaid") === "1";
  const [phase, setPhase] = useState<Phase>(cancelled ? "cancelled" : "working");
  const [pending, setPending] = useState<WebPrepaidPendingSession | null>(null);

  useEffect(() => {
    if (cancelled || !paymentId) return;
    void fetch("/api/integrations/xpay/result-return", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentId }),
      cache: "no-store",
    });
  }, [cancelled, paymentId]);

  useEffect(() => {
    const stored = loadWebPrepaidPending();
    if (stored && (!paymentId || stored.paymentId === paymentId)) {
      setPending(stored);
    }
  }, [paymentId]);

  useEffect(() => {
    if (cancelled) {
      clearWebPrepaidPending();
      setPhase("cancelled");
      return;
    }
    if (!paymentId) {
      setPhase("failed");
      return;
    }

    const isPrepaid = prepaidFlag || Boolean(pending?.paymentId);
    if (!isPrepaid) {
      setPhase("ok");
      return;
    }

    const fields = pending
      ? {
          deviceId: pending.deviceId,
          tableId: pending.tableId,
          tableLabel: pending.tableLabel,
          ...(pending.restaurantId ? { restaurantId: pending.restaurantId } : {}),
        }
      : null;

    if (!fields?.deviceId || !fields.tableId) {
      // Webhook fulfillment běží server-side; bez session jen potvrď platbu.
      setPhase("ok");
      return;
    }

    let cancelledPoll = false;
    const run = async () => {
      for (let i = 0; i < 20 && !cancelledPoll; i += 1) {
        const r = await postPosJsonData<{
          status?: string;
          orderConfirmed?: boolean;
          prepaidStatus?: string | null;
          tillError?: string | null;
          prepaid?: boolean;
          prepaidUiSnapshot?: WebPrepaidPendingSession["prepaidUiSnapshot"];
          amountCzk?: number;
          tipAmountCzk?: number;
        }>("/api/pos/xpay/status", {
          ...fields,
          paymentId,
        });
        if (cancelledPoll) return;
        if (r.ok) {
          if (r.data.status === "failed" || r.data.status === "cancelled") {
            clearWebPrepaidPending();
            setPhase("failed");
            return;
          }
          if (r.data.orderConfirmed || r.data.prepaidStatus === "fulfilled") {
            clearWebPrepaidPending();
            setPhase("ok");
            return;
          }
          if (r.data.status === "paid") {
            setPhase("fulfill_pending");
          }
        }
        await new Promise((resolve) => window.setTimeout(resolve, 800));
      }
      if (!cancelledPoll) setPhase((p) => (p === "working" ? "fulfill_pending" : p));
    };
    void run();
    return () => {
      cancelledPoll = true;
    };
  }, [cancelled, paymentId, prepaidFlag, pending]);

  const menuHref = buildKioskMenuUrl();
  const isPrepaid = prepaidFlag || Boolean(pending?.paymentId);

  return (
    <main style={{ maxWidth: 420, margin: "48px auto", padding: 24, textAlign: "center" }}>
      <h1 style={{ fontSize: 22, margin: "0 0 12px" }}>
        {phase === "cancelled"
          ? "Platba zrušena"
          : phase === "failed"
            ? "Platba neproběhla"
            : phase === "fulfill_pending"
              ? "Platba prošla"
              : phase === "ok"
                ? isPrepaid
                  ? "Objednávka odeslána"
                  : "Platba"
                : "Platba"}
      </h1>
      <p style={{ color: "var(--muted)", lineHeight: 1.5, margin: 0 }}>
        {phase === "cancelled"
          ? isPrepaid
            ? "Můžete se vrátit do menu a zkusit platbu znovu. Košík zůstává."
            : "Můžete se vrátit k tabletu u stolu a zkusit to znovu."
          : phase === "failed"
            ? "Zkuste to znovu z menu, nebo přivolejte obsluhu."
            : phase === "fulfill_pending"
              ? "Platba prošla. Objednávka se ještě odesílá do pokladny — chvíli strpení, pak se vraťte do menu."
              : phase === "ok" && isPrepaid
                ? "Děkujeme. Objednávka je v kuchyni. Můžete se vrátit do menu."
                : isPrepaid
                  ? "Dokončujeme platbu…"
                  : "Můžete se vrátit k tabletu u stolu. Výsledek platby se tam zobrazí sám."}
      </p>
      <p style={{ color: "var(--muted)", lineHeight: 1.5, margin: "16px 0 0" }}>
        {phase === "cancelled"
          ? isPrepaid
            ? "You can return to the menu and try again. Your cart is kept."
            : "You can return to the table tablet and try again."
          : phase === "failed"
            ? "Please try again from the menu, or call staff."
            : phase === "fulfill_pending"
              ? "Payment received. The order is still being sent to the till — please wait, then return to the menu."
              : phase === "ok" && isPrepaid
                ? "Thank you. Your order is with the kitchen. You can return to the menu."
                : isPrepaid
                  ? "Finishing payment…"
                  : "You can return to the table tablet. The payment result will appear there."}
      </p>
      {isPrepaid ? (
        <p style={{ marginTop: 24 }}>
          <a href={menuHref} className="btnPrimary" style={{ textDecoration: "none", display: "inline-flex" }}>
            Zpět do menu / Back to menu
          </a>
        </p>
      ) : null}
    </main>
  );
}

export default function XpayResultPage() {
  return (
    <Suspense
      fallback={
        <main style={{ maxWidth: 420, margin: "48px auto", padding: 24, textAlign: "center" }}>
          <p style={{ color: "var(--muted)", margin: 0 }}>…</p>
        </main>
      }
    >
      <XpayResultInner />
    </Suspense>
  );
}
