// One counted-card rule for a species read.
// A card counts only with a price tonight, at or above the floor, and a rarity label.
// The same reason names what was left out. Callers must not invent a second count.

export function printingSkipReason(price, label, floor = 2) {
  const n = Number(price);
  if (!(n > 0)) return "no price tonight";
  if (n < floor) return floor === 2 ? "under the $2 floor" : "under the price floor";
  if (!String(label || "").trim()) return "no rarity label";
  return "";
}

// rows: { price, label, kept }
// kept is true only after the same price check the read uses.
// loose is every row with a price tonight. count + left out must equal loose.
export function tallyPrintings(rows) {
  const leftOut = {};
  let count = 0;
  let loose = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!(Number(row && row.price) > 0)) continue;
    loose += 1;
    const reason = printingSkipReason(row.price, row.label);
    if (reason) {
      leftOut[reason] = (leftOut[reason] || 0) + 1;
      continue;
    }
    if (row.kept) count += 1;
    else leftOut["held back by the price check"] = (leftOut["held back by the price check"] || 0) + 1;
  }
  const explained = Object.values(leftOut).reduce((sum, n) => sum + n, 0);
  return { count, loose, leftOut, sums: count + explained === loose };
}
