// Dated TCGplayer market prices already on file for one product, beyond the
// 30-day spark and the singles-only hist-long file. Two folders feed it:
//   data/history/tcgcsv-daily/<date>.json   every product, from 2026-09-26
//   data/history/tcgplayer-market/<id>.json sealed products, from 2026-09-25
// A product is matched only by its TCGplayer product id (the number in
// "tcgcsv-<id>"). A product with several printings is matched only on the
// printing its own bucket row names, or when the product has one printing.
// Nothing is filled, guessed or interpolated. Approved fill (config/fill-sources.json)
// is applied in stamp-signal-chips.mjs for the Data tile only. PPT days are never read here.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const META = new Set(["mapping.json", "unmatched.json", "coverage.json", "manifest.json"]);

export function pidOf(sku) {
  const m = String(sku || "").match(/^tcgcsv-(\d+)$/);
  return m ? Number(m[1]) : 0;
}

async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}

// sku -> printing named by the product's own bucket row ("" when none).
export async function bucketPrintings(root, skus) {
  const out = new Map();
  const dir = join(root, "research/assets/public/buckets");
  let names = [];
  try { names = await readdir(dir); } catch { return out; }
  for (const name of names.filter((n) => /^\d{2}\.json$/.test(n)).sort()) {
    if (out.size >= skus.size) break;
    const rows = await readJson(join(dir, name));
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!row || !skus.has(row.id) || out.has(row.id)) continue;
      if (Number(row.pid) !== pidOf(row.id)) continue;
      out.set(row.id, String(row.printing || ""));
    }
  }
  return out;
}

// pid -> [[date, market]] for sealed products with their own market file.
export async function sealedMarketDays(root, pids) {
  const out = new Map();
  const dir = join(root, "data/history/tcgplayer-market");
  let names = [];
  try { names = await readdir(dir); } catch { return out; }
  for (const name of names) {
    if (!name.endsWith(".json") || META.has(name)) continue;
    const doc = await readJson(join(dir, name));
    const pid = Number(doc?.tcgplayerProductId);
    if (!doc?.id || !pid || !pids.has(pid)) continue;
    const rows = out.get(pid) || new Map();
    for (const p of doc.points || []) {
      if (ISO.test(String(p?.date || "")) && Number(p.market) > 0) rows.set(p.date, Number(p.market));
    }
    out.set(pid, rows);
  }
  return out;
}

// sku -> sorted [[date, market]] from the daily archive and the sealed market
// files. The daily archive wins on a shared date.
export async function priceDaysOnFile(root, skus) {
  const wanted = new Set([...skus].filter((s) => pidOf(s)));
  const out = new Map();
  if (!wanted.size) return out;
  const bySku = new Map();
  for (const sku of wanted) {
    const pid = pidOf(sku);
    if (!bySku.has(pid)) bySku.set(pid, []);
    bySku.get(pid).push(sku);
  }
  const printings = await bucketPrintings(root, wanted);
  const sealed = await sealedMarketDays(root, new Set(bySku.keys()));
  // pid -> printing -> date -> market, from the daily archive
  const archive = new Map();
  let names = [];
  try { names = await readdir(join(root, "data/history/tcgcsv-daily")); } catch { names = []; }
  for (const name of names.filter((n) => DAY_FILE.test(n)).sort()) {
    const doc = await readJson(join(root, "data/history/tcgcsv-daily", name));
    const date = String(doc?.date || name.slice(0, 10));
    if (!ISO.test(date) || !Array.isArray(doc?.prices)) continue;
    for (const row of doc.prices) {
      const pid = Number(row?.id);
      if (!bySku.has(pid) || !(Number(row.market) > 0)) continue;
      if (!archive.has(pid)) archive.set(pid, new Map());
      const printing = String(row.printing || "");
      const rows = archive.get(pid);
      if (!rows.has(printing)) rows.set(printing, new Map());
      rows.get(printing).set(date, Number(row.market));
    }
  }
  for (const sku of wanted) {
    const pid = pidOf(sku);
    const seen = archive.get(pid) || new Map();
    const named = printings.get(sku) || "";
    // Own printing when the bucket row names one, else the only printing seen.
    const printing = named || (seen.size === 1 ? [...seen.keys()][0] : null);
    const merged = new Map(sealed.get(pid) || []);
    if (printing !== null && seen.has(printing)) for (const [d, v] of seen.get(printing)) merged.set(d, v);
    const rows = [...merged.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (rows.length) out.set(sku, rows);
  }
  return out;
}
