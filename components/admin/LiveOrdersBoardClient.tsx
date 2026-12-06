"use client";

import * as React from "react";

import {
  aggregateLiveBoardLinesByName,
  formatLiveBoardQtyLine,
  retainTillLinesUntilConfirmed,
} from "../../lib/admin/liveOrdersBoardFormat";
import { localeTag } from "../../lib/i18n/messages";
import { useAdminLanguage } from "./AdminLanguageProvider";

export type LiveOrdersBoardClientProps = {
  restaurantId: string;
  restaurantName?: string | null;
  embedded?: boolean;
};

type LiveBoardLine = {
  name: string;
  detail?: string;
  qty: number;
  unitPriceCzk: number;
  source: "till" | "prepaid";
};

type LiveBoardPrepaidInfo = {
  paymentId: string;
  status: string;
  totalCzk: number;
  tipAmountCzk: number;
  createdAtIso: string;
};

type LiveBoardTableRow = {
  deviceId: string;
  tableId: string;
  tableLabel: string;
  online: boolean;
  lastSeen: number;
  tillOpen: boolean;
  tillTotalCzk: number;
  lines: LiveBoardLine[];
  displayTotalCzk: number;
  prepaid: LiveBoardPrepaidInfo | null;
  billError: string | null;
  billConfirmed?: boolean;
};

type BoardPayload =
  | {
      ok: true;
      restaurantId: string;
      source: "dotykacka" | "storyous" | null;
      configured: boolean;
      polledAtIso: string;
      tables: LiveBoardTableRow[];
    }
  | { ok: false; error?: string };

const POLL_MS = 8_000;

function formatCzk(n: number, locale: string): string {
  return `${Math.round(n).toLocaleString(localeTag(locale))} Kč`;
}

function prepaidStatusKey(status: string): string {
  switch (status) {
    case "awaiting_payment":
      return "admin.liveOrders.prepaid.awaiting";
    case "paid_fulfilling":
      return "admin.liveOrders.prepaid.fulfilling";
    case "fulfill_failed":
      return "admin.liveOrders.prepaid.fulfillFailed";
    default:
      return "admin.liveOrders.prepaid.other";
  }
}

export function LiveOrdersBoardClient({
  restaurantId,
  restaurantName = null,
  embedded = false,
}: LiveOrdersBoardClientProps) {
  const { t, locale } = useAdminLanguage();
  const rid = restaurantId.trim();

  const [tables, setTables] = React.useState<LiveBoardTableRow[] | null>(null);
  const [configured, setConfigured] = React.useState(true);
  const [source, setSource] = React.useState<"dotykacka" | "storyous" | null>(null);
  const [polledAtIso, setPolledAtIso] = React.useState<string | null>(null);
  const [loadErr, setLoadErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const confirmedRowsRef = React.useRef(
    new Map<string, LiveBoardTableRow & { billConfirmed: boolean }>(),
  );

  const load = React.useCallback(async () => {
    if (!rid) return;
    try {
      const r = await fetch(`/api/admin/live-orders?restaurantId=${encodeURIComponent(rid)}`, {
        cache: "no-store",
      });
      const j = (await r.json()) as BoardPayload;
      if (!r.ok || !j.ok) {
        setLoadErr(!j.ok && j.error ? j.error : t("admin.liveOrders.loadErr"));
        return;
      }
      setLoadErr(null);
      const kept = j.tables.map((row) => {
        const next = { ...row, billConfirmed: row.billConfirmed !== false };
        const merged = retainTillLinesUntilConfirmed(confirmedRowsRef.current.get(row.deviceId), next);
        if (merged.billConfirmed) confirmedRowsRef.current.set(row.deviceId, merged);
        return merged;
      });
      setTables(kept);
      setConfigured(j.configured);
      setSource(j.source);
      setPolledAtIso(j.polledAtIso);
    } catch {
      setLoadErr(t("admin.liveOrders.networkErr"));
    } finally {
      setLoading(false);
    }
  }, [rid, t]);

  React.useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(id);
  }, [load]);

  const activeCount = tables?.filter((row) => row.lines.length > 0 || row.tillOpen || row.prepaid).length ?? 0;

  const body = (
    <>
      {!embedded ? (
        <header style={{ marginBottom: 20 }}>
          <p className="textMuted" style={{ margin: "0 0 6px", fontSize: 13, letterSpacing: "0.04em", textTransform: "uppercase" }}>
            {t("admin.liveOrders.eyebrow")}
          </p>
          <h1 style={{ margin: 0, fontSize: 28 }}>{t("admin.liveOrders.title")}</h1>
          {restaurantName ? (
            <p className="textMuted" style={{ margin: "8px 0 0" }}>
              {restaurantName}
            </p>
          ) : null}
        </header>
      ) : (
        <div style={{ marginBottom: 16 }}>
          <h2 style={{ margin: "0 0 6px", fontSize: 22 }}>{t("admin.liveOrders.title")}</h2>
          <p className="textMuted" style={{ margin: 0, maxWidth: 52 * 16, lineHeight: 1.5 }}>
            {t("admin.liveOrders.hint")}
          </p>
        </div>
      )}

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 12,
          alignItems: "center",
          marginBottom: 16,
        }}
      >
        <button
          type="button"
          onClick={() => void load()}
          style={{
            padding: "8px 14px",
            borderRadius: 10,
            border: "1px solid var(--border)",
            background: "var(--panel)",
            color: "var(--text)",
            fontWeight: 600,
            fontSize: 14,
            cursor: "pointer",
          }}
        >
          {t("admin.liveOrders.refresh")}
        </button>
        <span className="textMuted2" style={{ fontSize: 13 }}>
          {t("admin.liveOrders.pollHint")}
        </span>
        {polledAtIso ? (
          <span className="textMuted2" style={{ fontSize: 13 }}>
            {t("admin.liveOrders.lastUpdate", {
              time: new Date(polledAtIso).toLocaleTimeString(localeTag(locale)),
            })}
          </span>
        ) : null}
        {tables ? (
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            {t("admin.liveOrders.activeCount", { count: activeCount, total: tables.length })}
          </span>
        ) : null}
      </div>

      {source ? (
        <p className="textMuted2" style={{ margin: "0 0 12px", fontSize: 13 }}>
          {source === "storyous" ? t("admin.liveOrders.sourceStoryous") : t("admin.liveOrders.sourceDotykacka")}
        </p>
      ) : null}

      {!configured && tables && tables.length > 0 ? (
        <p role="status" style={{ color: "#fde68a", marginBottom: 12, fontSize: 14 }}>
          {t("admin.liveOrders.notConfigured")}
        </p>
      ) : null}

      {loadErr ? (
        <p role="alert" style={{ color: "#fecaca", marginBottom: 12 }}>
          {loadErr}
        </p>
      ) : null}

      {loading && tables === null ? (
        <p className="textMuted">{t("admin.liveOrders.loading")}</p>
      ) : null}

      {!loading && tables && tables.length === 0 ? (
        <p className="textMuted" style={{ maxWidth: 52 * 16, lineHeight: 1.5 }}>
          {t("admin.liveOrders.empty")}
        </p>
      ) : null}

      {tables && tables.length > 0 ? (
        <div style={{ overflowX: "auto" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 15,
              border: "1px solid var(--border)",
              borderRadius: 12,
            }}
          >
            <thead>
              <tr style={{ background: "var(--panel)" }}>
                <th style={{ textAlign: "left", padding: "12px 14px", width: "18%" }}>{t("admin.liveOrders.col.table")}</th>
                <th style={{ textAlign: "left", padding: "12px 14px" }}>{t("admin.liveOrders.col.items")}</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: "16%" }}>{t("admin.liveOrders.col.status")}</th>
                <th style={{ textAlign: "right", padding: "12px 14px", width: "12%" }}>{t("admin.liveOrders.col.total")}</th>
                <th style={{ textAlign: "left", padding: "12px 14px", width: "10%" }}>{t("admin.liveOrders.col.device")}</th>
              </tr>
            </thead>
            <tbody>
              {tables.map((row) => {
                const label = row.tableLabel.trim() || (row.tableId ? t("admin.liveOrders.tableFallback", { id: row.tableId }) : t("admin.liveOrders.noTable"));
                const aggregated = aggregateLiveBoardLinesByName(row.lines);
                const tillLines = aggregated.filter((l) => l.source === "till");
                const prepaidLines = aggregated.filter((l) => l.source === "prepaid");
                const hasActivity = row.lines.length > 0 || row.tillOpen || Boolean(row.prepaid);

                return (
                  <tr
                    key={row.deviceId}
                    style={{
                      borderTop: "1px solid var(--border)",
                      background: hasActivity ? "rgba(34, 197, 94, 0.06)" : undefined,
                      verticalAlign: "top",
                    }}
                  >
                    <td style={{ padding: "14px" }}>
                      <div style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.2 }}>{label}</div>
                      {row.tableId ? (
                        <div className="textMuted2" style={{ marginTop: 4, fontSize: 12, fontFamily: "ui-monospace, monospace" }}>
                          ID {row.tableId}
                        </div>
                      ) : null}
                      <div style={{ marginTop: 6, fontSize: 12 }}>
                        {row.online ? (
                          <span style={{ color: "var(--success)" }}>{t("admin.liveOrders.online")}</span>
                        ) : (
                          <span className="textMuted">{t("admin.liveOrders.offline")}</span>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: "14px" }}>
                      {!hasActivity ? (
                        <span className="textMuted">{t("admin.liveOrders.noItems")}</span>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                          {tillLines.length > 0 ? (
                            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.45 }}>
                              {tillLines.map((line, i) => (
                                <li key={`t-${row.deviceId}-${i}`}>
                                  <strong>{formatLiveBoardQtyLine(line)}</strong>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          {prepaidLines.length > 0 ? (
                            <div>
                              <div style={{ fontSize: 12, fontWeight: 600, color: "#fbbf24", marginBottom: 4 }}>
                                {t("admin.liveOrders.prepaid.group")}
                              </div>
                              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.45 }}>
                                {prepaidLines.map((line, i) => (
                                  <li key={`p-${row.deviceId}-${i}`}>{formatLiveBoardQtyLine(line)}</li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                          {row.billError ? (
                            <div style={{ color: "#fecaca", fontSize: 12 }}>{t("admin.liveOrders.billErr")}</div>
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "14px", fontSize: 13 }}>
                      {row.tillOpen ? (
                        <div style={{ color: "var(--success)", fontWeight: 600 }}>{t("admin.liveOrders.status.open")}</div>
                      ) : row.prepaid ? (
                        <div style={{ color: "#fbbf24", fontWeight: 600 }}>{t(prepaidStatusKey(row.prepaid.status))}</div>
                      ) : (
                        <span className="textMuted">{t("admin.liveOrders.status.empty")}</span>
                      )}
                      {row.tillOpen && row.prepaid ? (
                        <div style={{ marginTop: 6, color: "#fbbf24", fontSize: 12 }}>{t(prepaidStatusKey(row.prepaid.status))}</div>
                      ) : null}
                    </td>
                    <td style={{ padding: "14px", textAlign: "right", fontWeight: hasActivity ? 700 : 400, fontVariantNumeric: "tabular-nums" }}>
                      {hasActivity ? formatCzk(row.displayTotalCzk, locale) : "—"}
                    </td>
                    <td style={{ padding: "14px", fontFamily: "ui-monospace, monospace", fontSize: 11, wordBreak: "break-all" }}>
                      {row.deviceId}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );

  if (embedded) return <div>{body}</div>;
  return <main className="adminPage">{body}</main>;
}
