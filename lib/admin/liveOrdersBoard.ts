/**
 * Admin live board: tablety + otevřené účty z pokladny + pending prepaid (XPay).
 */

import { getDotykackaAccessTokenForCloud } from "../dotykacka/accessToken";
import { getDotykackaConfig } from "../dotykacka/config";
import {
  fetchTableOpenBillFromDotykacka,
  type TableBillLine,
  type TableOpenBillSnapshot,
} from "../dotykacka/tableOpenBill";
import { getRestaurantMenuSource } from "../menu/restaurantMenuSource";
import { prisma } from "../server/prisma";
import { listDeviceRecordsForRestaurant } from "../server/deviceRegistry";
import { getStoryousConfig } from "../storyous/config";
import { loadStoryousDeskChecks } from "../storyous/deskChecks";
import { storyousDeskBillFromChecks } from "../storyous/openChecks";
import {
  parsePrepaidPosLines,
  parsePrepaidUiSnapshot,
  prepaidIsActive,
  type PrepaidOrderStatus,
} from "../xpay/prepaidParse";

export type LiveBoardLine = {
  name: string;
  detail?: string;
  qty: number;
  unitPriceCzk: number;
  /** till = na otevřeném účtu; prepaid = čeká na platbu / sync do pokladny */
  source: "till" | "prepaid";
};

export type LiveBoardPrepaidInfo = {
  paymentId: string;
  status: PrepaidOrderStatus;
  totalCzk: number;
  tipAmountCzk: number;
  createdAtIso: string;
};

export type LiveBoardTableRow = {
  deviceId: string;
  tableId: string;
  tableLabel: string;
  online: boolean;
  lastSeen: number;
  /** Otevřený účet v pokladně */
  tillOpen: boolean;
  tillTotalCzk: number;
  tillOrderIds: number[];
  tillCheckIds: string[];
  lines: LiveBoardLine[];
  /** Součet till + aktivní prepaid (bez tipu) — orientační */
  displayTotalCzk: number;
  prepaid: LiveBoardPrepaidInfo | null;
  billError: string | null;
};

export type LiveOrdersBoardSnapshot = {
  restaurantId: string;
  source: "dotykacka" | "storyous" | null;
  configured: boolean;
  polledAtIso: string;
  tables: LiveBoardTableRow[];
};

const PREPAID_BOARD_STATUSES = ["awaiting_payment", "paid_fulfilling", "fulfill_failed"] as const;

function emptyBill(): TableOpenBillSnapshot {
  return { open: false, lines: [], totalCzk: 0, orderIds: [] };
}

function prepaidLinesForBoard(linesJson: string, uiSnapshotJson: string | null): LiveBoardLine[] {
  const ui = parsePrepaidUiSnapshot(uiSnapshotJson);
  if (ui?.lines.length) {
    return ui.lines.map((l) => ({
      name: l.name,
      qty: l.qty,
      unitPriceCzk: l.unitPriceCzk,
      source: "prepaid" as const,
    }));
  }
  let parsed: ReturnType<typeof parsePrepaidPosLines> = null;
  try {
    parsed = parsePrepaidPosLines(JSON.parse(linesJson) as unknown);
  } catch {
    parsed = null;
  }
  if (!parsed) return [];
  return parsed.map((l) => ({
    name: (l.name && l.name.trim()) || l.menuItemId,
    qty: l.qty,
    unitPriceCzk: l.unitPriceCzk,
    source: "prepaid" as const,
  }));
}

function tillLinesForBoard(lines: TableBillLine[]): LiveBoardLine[] {
  return lines.map((l) => {
    const row: LiveBoardLine = {
      name: l.name,
      qty: l.qty,
      unitPriceCzk: l.unitPriceCzk,
      source: "till",
    };
    if (l.detail) row.detail = l.detail;
    return row;
  });
}

async function loadPrepaidByDevice(restaurantId: string): Promise<Map<string, {
  info: LiveBoardPrepaidInfo;
  lines: LiveBoardLine[];
}>> {
  const rows = await prisma.prepaidOrder.findMany({
    where: {
      restaurantId,
      status: { in: [...PREPAID_BOARD_STATUSES] },
    },
    orderBy: { createdAtIso: "desc" },
    take: 200,
  });
  const byDevice = new Map<string, { info: LiveBoardPrepaidInfo; lines: LiveBoardLine[] }>();
  for (const row of rows) {
    if (!prepaidIsActive(row.status)) continue;
    const deviceId = row.deviceId.trim();
    if (!deviceId || byDevice.has(deviceId)) continue;
    byDevice.set(deviceId, {
      info: {
        paymentId: row.paymentId,
        status: row.status as PrepaidOrderStatus,
        totalCzk: row.totalCzk,
        tipAmountCzk: row.tipAmountCzk,
        createdAtIso: row.createdAtIso,
      },
      lines: prepaidLinesForBoard(row.linesJson, row.uiSnapshotJson),
    });
  }
  return byDevice;
}

async function fetchTillBillForTable(
  source: "dotykacka" | "storyous",
  restaurantId: string,
  tableId: string,
): Promise<{ bill: TableOpenBillSnapshot; checkIds: string[]; configured: boolean; error: string | null }> {
  const tid = tableId.trim();
  if (!tid) {
    return { bill: emptyBill(), checkIds: [], configured: true, error: null };
  }

  if (source === "storyous") {
    const cfg = await getStoryousConfig(restaurantId);
    if (!cfg) {
      return { bill: emptyBill(), checkIds: [], configured: false, error: null };
    }
    const checks = await loadStoryousDeskChecks(cfg, tid);
    if (!checks.ok) {
      return { bill: emptyBill(), checkIds: [], configured: true, error: checks.error };
    }
    const desk = storyousDeskBillFromChecks(checks.checks);
    return {
      bill: {
        open: desk.open,
        lines: desk.lines,
        totalCzk: desk.totalCzk,
        orderIds: [],
      },
      checkIds: desk.checkIds,
      configured: true,
      error: null,
    };
  }

  const cfg = await getDotykackaConfig(restaurantId);
  if (!cfg) {
    return { bill: emptyBill(), checkIds: [], configured: false, error: null };
  }
  const tableNum = Number.parseInt(tid, 10);
  if (!Number.isFinite(tableNum)) {
    return { bill: emptyBill(), checkIds: [], configured: true, error: "Neplatné ID stolu" };
  }
  try {
    const accessToken = await getDotykackaAccessTokenForCloud(cfg);
    const fetched = await fetchTableOpenBillFromDotykacka(cfg, accessToken, tableNum);
    if (!fetched.ok) {
      return { bill: emptyBill(), checkIds: [], configured: true, error: fetched.error };
    }
    return {
      bill: fetched.bill,
      checkIds: [],
      configured: fetched.configured,
      error: null,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Dotykačka order/list selhalo";
    return { bill: emptyBill(), checkIds: [], configured: true, error: msg };
  }
}

/** Načte živý přehled stolů/tabletů pro administraci. */
export async function buildLiveOrdersBoard(restaurantId: string): Promise<LiveOrdersBoardSnapshot> {
  const rid = restaurantId.trim();
  const polledAtIso = new Date().toISOString();
  if (!rid) {
    return { restaurantId: "", source: null, configured: false, polledAtIso, tables: [] };
  }

  const [source, devices, prepaidByDevice] = await Promise.all([
    getRestaurantMenuSource(rid),
    listDeviceRecordsForRestaurant(rid),
    loadPrepaidByDevice(rid),
  ]);

  if (!source) {
    return {
      restaurantId: rid,
      source: null,
      configured: false,
      polledAtIso,
      tables: devices.map((d) => ({
        deviceId: d.deviceId,
        tableId: d.tableId,
        tableLabel: d.tableLabel,
        online: d.online,
        lastSeen: d.lastSeen,
        tillOpen: false,
        tillTotalCzk: 0,
        tillOrderIds: [],
        tillCheckIds: [],
        lines: prepaidByDevice.get(d.deviceId)?.lines ?? [],
        displayTotalCzk: prepaidByDevice.get(d.deviceId)?.info.totalCzk ?? 0,
        prepaid: prepaidByDevice.get(d.deviceId)?.info ?? null,
        billError: null,
      })),
    };
  }

  // Unique table IDs first so Dotykačka cache (8s) is shared across devices on same table.
  const uniqueTableIds = [...new Set(devices.map((d) => d.tableId.trim()).filter(Boolean))];
  const billByTable = new Map<
    string,
    { bill: TableOpenBillSnapshot; checkIds: string[]; configured: boolean; error: string | null }
  >();

  // Bound concurrency — many tablets, few unique tables typically.
  const CONCURRENCY = 4;
  for (let i = 0; i < uniqueTableIds.length; i += CONCURRENCY) {
    const chunk = uniqueTableIds.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async (tid) => {
        const result = await fetchTillBillForTable(source, rid, tid);
        return { tid, result };
      }),
    );
    for (const { tid, result } of results) {
      billByTable.set(tid, result);
    }
  }

  const tables: LiveBoardTableRow[] = devices.map((d) => {
    const tid = d.tableId.trim();
    const till = tid ? billByTable.get(tid) : undefined;
    const bill = till?.bill ?? emptyBill();
    const prepaid = prepaidByDevice.get(d.deviceId) ?? null;
    const lines: LiveBoardLine[] = [
      ...tillLinesForBoard(bill.lines),
      ...(prepaid?.lines ?? []),
    ];
    const displayTotalCzk = bill.totalCzk + (prepaid?.info.totalCzk ?? 0);

    return {
      deviceId: d.deviceId,
      tableId: d.tableId,
      tableLabel: d.tableLabel,
      online: d.online,
      lastSeen: d.lastSeen,
      tillOpen: bill.open,
      tillTotalCzk: bill.totalCzk,
      tillOrderIds: bill.orderIds,
      tillCheckIds: till?.checkIds ?? [],
      lines,
      displayTotalCzk,
      prepaid: prepaid?.info ?? null,
      billError: till?.error ?? null,
    };
  });

  // Prefer tables with activity first, then label.
  tables.sort((a, b) => {
    const aAct = a.lines.length > 0 || a.tillOpen || a.prepaid ? 1 : 0;
    const bAct = b.lines.length > 0 || b.tillOpen || b.prepaid ? 1 : 0;
    if (aAct !== bAct) return bAct - aAct;
    return a.tableLabel.localeCompare(b.tableLabel, "cs");
  });

  let configured = false;
  if (uniqueTableIds.length > 0) {
    configured = [...billByTable.values()].some((v) => v.configured);
  } else if (source === "dotykacka") {
    configured = Boolean(await getDotykackaConfig(rid));
  } else {
    configured = Boolean(await getStoryousConfig(rid));
  }

  return {
    restaurantId: rid,
    source,
    configured,
    polledAtIso,
    tables,
  };
}
