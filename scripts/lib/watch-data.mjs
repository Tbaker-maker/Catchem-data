// Reads committed price history for the watch alert dry run and ledger. Local files only.
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { watchKeys } from "./watch-alerts.mjs";

export async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}

export async function sha256File(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

export async function dailyDays(root) {
  let names = [];
  try { names = await readdir(join(root, "data/history/tcgcsv-daily")); } catch { names = []; }
  return names.filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).map((n) => n.slice(0, 10)).sort();
}

// A daily doc cut to the watched ids, so a night costs a few hundred rows and not 30000.
export async function loadDaily(root, day, idSet = null) {
  const doc = await readJson(join(root, "data/history/tcgcsv-daily", `${day}.json`));
  if (!doc) return null;
  if (!idSet) return doc;
  return { ...doc, prices: (doc.prices || []).filter((row) => idSet.has(`tcgcsv-${row?.id}`)) };
}

export async function loadSinglesSeries(root, days, idSet) {
  const series = new Map();
  for (const day of days) {
    const doc = await loadDaily(root, day, idSet);
    for (const row of doc?.prices || []) {
      const market = Number(row?.market);
      if (!(market > 0)) continue;
      const key = `tcgcsv-${row.id}`;
      if (!series.has(key)) series.set(key, []);
      series.get(key).push([day, market]);
    }
  }
  return series;
}

export function sealedSeries(doc) {
  const series = new Map();
  for (const product of doc?.products || []) {
    const points = (product?.priceHistory || [])
      .filter((p) => Number(p?.price) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(p?.date || "")))
      .map((p) => [p.date, Number(p.price)]);
    if (points.length) series.set(String(product.id), points);
  }
  return series;
}

export function mergedLookup(...maps) {
  return (id) => {
    for (const key of watchKeys(id)) for (const map of maps) if (map.has(key)) return map.get(key);
    return [];
  };
}

export async function loadHeldIds(root) {
  const hold = await readJson(join(root, "research/assets/public/price-hold.json"));
  const sealed = await readJson(join(root, "data/sealed-prices.json"));
  const ids = new Set(Object.keys(hold?.ids || {}));
  for (const product of sealed?.products || []) if (product?.publishBlock) ids.add(product.id);
  return { ids, holdFile: Boolean(hold), holdCount: Object.keys(hold?.ids || {}).length };
}

export function sealedListings(doc) {
  const out = {};
  for (const product of doc?.products || []) {
    const count = Number(product?.listingCount);
    if (Number.isFinite(count) && count >= 0) out[product.id] = { count: Math.round(count), asOf: String(product.lastSeen || product.priceDate || "") };
  }
  return out;
}
