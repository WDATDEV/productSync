// SanMar price is on the CSV row (PIECE_PRICE). No runsize table.

export function extractPiecePrice(row) {
  const raw = row?.PIECE_PRICE ?? row?.PRICE ?? "";
  const n = Number(String(raw).replace(/[^0-9.]/g, ""));
  if (Number.isNaN(n)) return undefined;
  return n.toFixed(2);
}

export function parseQtyValue(raw) {
  if (raw == null || raw === "") return null;
  const n = Number(String(raw).replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.floor(n));
}

// Dedicated PI/DIP overlay wins, then EPDD QTY, then other qty-like columns.
export function extractQty(row) {
  if (row?._inventoryQty != null) return row._inventoryQty;

  const direct = parseQtyValue(row?.QTY ?? row?.AVAILABLE ?? row?.ON_HAND ?? row?.TOTAL_QTY);
  if (direct != null) return direct;

  const keys = Object.keys(row || {}).filter(
    (k) => /qty|avail|on_?hand|stock/i.test(k) && !/price|cost|key|sku|status/i.test(k),
  );
  let sum = 0;
  let found = false;
  for (const key of keys) {
    const n = parseQtyValue(row[key]);
    if (n == null) continue;
    sum += n;
    found = true;
  }
  return found ? sum : 0;
}

export function extractQtyFromInventoryRow(row) {
  const overlay = { ...row };
  delete overlay._inventoryQty;
  return extractQty(overlay);
}
