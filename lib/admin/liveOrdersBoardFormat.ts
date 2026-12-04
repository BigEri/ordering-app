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
