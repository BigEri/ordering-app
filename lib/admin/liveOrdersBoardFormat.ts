/** Formátování řádků živého přehledu (UI + testy). */

export function formatLiveBoardQtyLine(line: {
  name: string;
  detail?: string;
  qty: number;
}): string {
  const qty = line.qty > 1 ? `${line.qty}× ` : "";
  const detail = line.detail ? ` (${line.detail})` : "";
  return `${qty}${line.name}${detail}`;
}

type HoldLine = {
  name: string;
  detail?: string;
  qty: number;
  unitPriceCzk: number;
  source: "till" | "prepaid";
};

/**
 * Prázdná odpověď pokladny nemá smazat položky. Držíme poslední potvrzený účet,
 * dokud Dotykačka nepošle seznam (včetně prázdného po zaplacení).
 */
export function retainTillLinesUntilConfirmed<T extends {
  billConfirmed: boolean;
  tillOpen: boolean;
  tillTotalCzk: number;
  lines: HoldLine[];
  displayTotalCzk: number;
  prepaid: { totalCzk: number } | null;
  billError: string | null;
}>(previous: T | undefined, next: T): T {
  if (next.billConfirmed || !previous) return next;
  const prevTill = previous.lines.filter((line) => line.source === "till");
  if (prevTill.length === 0 && !previous.tillOpen) return next;
  const prepaidLines = next.lines.filter((line) => line.source === "prepaid");
  const prepaidTotal = next.prepaid?.totalCzk ?? 0;
  return {
    ...next,
    tillOpen: previous.tillOpen,
    tillTotalCzk: previous.tillTotalCzk,
    lines: [...prevTill, ...prepaidLines],
    displayTotalCzk: previous.tillTotalCzk + prepaidTotal,
    billError: null,
  };
}

/** Seskupí stejné názvy (till) do součých qty — pro kompaktní zobrazení. */
export function aggregateLiveBoardLinesByName(
  lines: Array<{ name: string; detail?: string; qty: number; unitPriceCzk: number; source: "till" | "prepaid" }>,
): Array<{ name: string; detail?: string; qty: number; unitPriceCzk: number; source: "till" | "prepaid" }> {
  const map = new Map<string, { name: string; detail?: string; qty: number; unitPriceCzk: number; source: "till" | "prepaid" }>();
  for (const line of lines) {
    const key = `${line.source}|${line.name.toLowerCase()}|${(line.detail ?? "").toLowerCase()}|${line.unitPriceCzk}`;
    const prev = map.get(key);
    if (prev) {
      prev.qty += line.qty;
      continue;
    }
    map.set(key, { ...line });
  }
  return [...map.values()];
}
