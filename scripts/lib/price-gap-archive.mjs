// Fill only the listed missing tcgcsv days from the free daily archive.
// A nightly row already on that day is kept byte for byte. A new row is tagged
// tcgcsv-archive and dated. A date outside the list is refused. Nothing here
// invents a market price.

import { pickMarket, listPrintings } from "./tcgcsv-catalog.mjs";
import { applyArchiveDay, ARCHIVE_SOURCE, decideArchiveStop } from "./premium-history.mjs";

export { ARCHIVE_SOURCE };

export const GAP_DATES = [
  "2026-09-28",
  "2026-09-30",
  "2026-10-01",
  "2026-10-02",
  "2026-10-04",
  "2026-11-01",
  "2026-11-02",
  "2026-11-03",
  "2026-11-04",
  "2026-11-05",
];

const GAP_SET = new Set(GAP_DATES);

export function archiveUrl(date) {
  return `https://tcgcsv.com/archive/tcgplayer/prices-${date}.ppmd.7z`;
}

export function shouldFetchArchive(status) {
  return !decideArchiveStop(status);
}

const money = (n) => Math.round(Number(n) * 100) / 100;

// Public history: a nightly market already stored for this id and day stays.
// An archive row does not replace it. A day with only an archive price keeps
// that price. The set index still leaves the five catalog gap days null.
export function priceForPublicDay(existing, market, source) {
  const have = Number(existing);
  if (source === ARCHIVE_SOURCE && have > 0) return have;
  const v = Number(market);
  if (!(v > 0)) return have > 0 ? have : null;
  return money(v);
}

export function rowsFromPriceResults(results, allowIds) {
  const byProduct = new Map();
  for (const row of results || []) {
    const id = Number(row?.productId);
    if (!Number.isFinite(id)) continue;
    if (allowIds && !allowIds.has(id)) continue;
    if (!byProduct.has(id)) byProduct.set(id, []);
    byProduct.get(id).push(row);
  }
  const incoming = [];
  for (const [id, rows] of byProduct) {
    const picked = pickMarket(rows);
    if (!picked || !(Number(picked.marketPrice) > 0)) continue;
    const point = { id, market: money(picked.marketPrice) };
    if (picked.subTypeName) point.printing = String(picked.subTypeName);
    const low = Number(picked.lowPrice);
    if (low > 0) point.low = money(low);
    const listed = Number(picked.midPrice);
    if (listed > 0) point.listedMedian = listed > 0 ? money(listed) : undefined;
    const printings = listPrintings(rows);
    if (printings.length > 1) point.printings = printings.map(({ name, price }) => ({ name, price }));
    incoming.push(point);
  }
  incoming.sort((a, b) => a.id - b.id);
  return incoming;
}

export function fillGapPrices(existingPrices, incoming, date) {
  const existing = Array.isArray(existingPrices) ? existingPrices : [];
  if (!GAP_SET.has(date)) {
    return { ok: false, reason: "date is not a listed gap", prices: existing, added: [] };
  }
  const before = existing.map((row) => JSON.stringify(row));
  const merged = applyArchiveDay(existing, (incoming || []).map((row) => ({ ...row, date })));
  const extras = new Map((incoming || []).map((row) => [String(row.id), row]));
  const added = [];
  for (const point of merged.added) {
    if (point.source !== ARCHIVE_SOURCE) {
      return { ok: false, reason: "added row missing archive source", prices: existing, added: [] };
    }
    if (!GAP_SET.has(date)) {
      return { ok: false, reason: "date is not a listed gap", prices: existing, added: [] };
    }
    const src = extras.get(String(point.id)) || {};
    const next = { id: point.id, market: point.market };
    if (point.printing) next.printing = point.printing;
    if (Number(src.low) > 0) next.low = Number(src.low);
    if (Array.isArray(src.printings) && src.printings.length > 1) next.printings = src.printings;
    next.source = ARCHIVE_SOURCE;
    next.date = date;
    added.push(next);
  }
  for (let i = 0; i < before.length; i += 1) {
    if (JSON.stringify(existing[i]) !== before[i]) {
      return { ok: false, reason: "existing row changed", prices: existing, added: [] };
    }
  }
  return { ok: true, prices: [...existing, ...added], added };
}

export function gapDayDocument(date, prices) {
  return {
    date,
    source: ARCHIVE_SOURCE,
    feed: archiveUrl(date),
    note: "Prices for this day come from the tcgcsv daily archive. Each row is one TCGplayer market price from that archive. A product with no single market price is not in this file. No price was invented.",
    counts: { priced: (prices || []).length },
    prices: prices || [],
  };
}
