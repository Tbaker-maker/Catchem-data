// Per-item substance layers: the same five-layer breakdown the reads carry
// (plain, meaning, teach, recall, watch, plus a story shape) stamped onto
// every qualifying published item row, so any item a user opens can show
// the breakdown, not only items that have a read that day (Tyler, Dec 9
// and Dec 10, 2026: a per-item breakdown for every item, built once
// data-side and recycled across product pages, Collection and Reads).
//
// Two routes, both composed only from the item's own published data:
//   Price route (singles only in v1; the shared single-product composer
//   copy says "this card"): the item's own TCGCSV price history in the
//   bucket row, shaped by the same shapeOf the reads use.
//   Listings route (any kind, sealed included): the item's eBay listings
//   count from the listing index, in the level form the reads use.
// The numbers segment also carries, where the item has them, the listings
// count ("listings available", dated) and the eBay sold median under the
// same gates the reads use (MIN_SOLD comps, last sale within
// STALE_SOLD_DAYS); a passing sold entry is also stamped as item.sold,
// which the public bundle leaves null today.
//
// Composition goes through read-substance's composeLayers, so the copy
// gates are the reads' own: no advice, no banned lines, no em/en dashes,
// the meaning must pass the anti-tautology strip test. An item that cannot
// support the layers honestly ships byte-identical, and a row that stops
// qualifying loses its previously stamped layers (idempotent,
// self-cleaning, the held-price scrub pattern).

import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { money } from "./public-bundle.mjs";
import { monthDay } from "./takes.mjs";
import { MIN_SOLD, STALE_SOLD_DAYS } from "./ppp-derive.mjs";
import { chartStats, composeLayers, shapeOf } from "./read-substance.mjs";
import { loadListingIndex } from "./read-thin-data.mjs";
import { loadMarketDepth } from "./grading-reads.mjs";

export const LAYER_FIELDS = ["plain", "meaning", "teach", "recall", "watch", "shape", "numbers"];
const PRICE_SHAPES = new Set(["Climb", "Collapse", "Comeback", "Long Flat"]);
const DAY = 86400000;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const int = (n) => Number(n).toLocaleString("en-US");
const md = (iso) => monthDay(String(iso || "").slice(0, 10));
const daySpan = (a, b) => {
  const ms = Date.parse(`${String(b).slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(a).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / DAY) : null;
};

function shortSet(set) {
  return String(set || "").replace(/^(SWSH|SV|SM|ME|XY|BW)\d*[A-Za-z.]*\s*[:-]\s*/, "").trim();
}

// The depth entry's sold block when it passes the reads' own gates
// (median > 0, at least MIN_SOLD comps, last sale within STALE_SOLD_DAYS
// of the item's asOf). Returns the stamped form, or null.
// Exported so the Feed catalogue stamps cards under the identical gate
// and shape as the item pages.
export function soldOf(depth, asOf) {
  const s = depth?.sold;
  if (!s || !(num(s.median) > 0) || !(num(s.n) >= MIN_SOLD)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s.last || ""))) return null;
  const age = daySpan(s.last, asOf);
  if (age == null || age < 0 || age > STALE_SOLD_DAYS) return null;
  const out = {};
  for (const k of ["n", "median", "p25", "p75", "first", "last"]) if (s[k] != null) out[k] = s[k];
  return out;
}

// Build the F shape the read composers read, from a bucket row's own hist.
// Mirrors factsOf's chart-only path in read-substance.mjs exactly: now is
// the published price; low/high/peak/trough/second/first/points/spanDays
// come from chartStats over the hist points.
export function itemFactsOf(item, { depth = null, listings = null } = {}) {
  void depth;
  void listings;
  const chart = chartStats({ chart: { points: Array.isArray(item?.hist) ? item.hist : [] } });
  const price = num(item?.price);
  const priceLine = price > 0
    ? `${item.name}: ${money(price)}, TCGplayer market, ${md(item.asOf)}.`
    : String(item?.name || "");
  const single = chart
    ? {
        now: price,
        low: { v: chart.low[1], d: chart.low[0] },
        high: { v: chart.peak[1], d: chart.peak[0] },
        prevHigh: chart.second ? { v: chart.second[1], d: chart.second[0] } : null,
        first: { v: chart.first[1], d: chart.first[0] },
        yearAgo: null,
        peak: { v: chart.peak[1], d: chart.peak[0] },
        trough: chart.trough ? { v: chart.trough[1], d: chart.trough[0] } : null,
        topOfYear: chart.last[1] >= chart.peak[1],
        spot: null,
        points: chart.n,
        spanDays: chart.spanDays,
        tilesPct: null,
        tilesDays: null,
        tilesDir: "",
        tilesFrom: null,
      }
    : {
        now: price, low: null, high: null, prevHigh: null, first: null, yearAgo: null,
        peak: null, trough: null, topOfYear: false, spot: null, points: null, spanDays: null,
        tilesPct: null, tilesDays: null, tilesDir: "", tilesFrom: null,
      };
  return {
    kind: "deep",
    sub: "",
    id: String(item?.id || ""),
    name: String(item?.name || ""),
    short: String(item?.name || ""),
    set: shortSet(item?.set || ""),
    asOf: String(item?.asOf || ""),
    single,
    receipt: null,
    lines: [priceLine],
    headline: priceLine,
    grading: null,
    sold: null,
    supply: null,
    movers: [],
    row: { chart: { points: Array.isArray(item?.hist) ? item.hist : [] } },
    chart,
  };
}

// Price route, singles only: enough own history to stamp a shape, and the
// history's last point agrees with the published price.
function priceLayers(item, { depth, listings }) {
  const price = num(item?.price);
  if (!(price > 0)) return null;
  const F = itemFactsOf(item, { depth, listings });
  const chart = F.chart;
  if (!chart || chart.n < 10 || !(chart.spanDays >= 30)) return null;
  if (Math.abs(chart.last[1] - price) / price > 0.01) return null;
  // A zero-range history (a held or filled price series) has no price
  // story: every point is the same price, so climb and fall copy would
  // describe moves that never happened. It can still take the listings
  // route below.
  if (!(chart.peak[1] > chart.low[1])) return null;
  const shape = shapeOf(null, F);
  if (!PRICE_SHAPES.has(shape)) return null;
  const composed = composeLayers(F, shape);
  if (!composed) return null;
  let numbers = composed.numbers || F.lines[0];
  if (listings && num(listings.n) != null && md(listings.date)) {
    numbers += ` Listings available on eBay: ${int(listings.n)} on ${md(listings.date)}.`;
  }
  const sold = soldOf(depth, item.asOf);
  if (sold) numbers += ` Sold: median ${money(sold.median)} across ${int(sold.n)} eBay sold comps, last ${md(sold.last)}.`;
  const out = { ...composed, shape, numbers };
  if (sold) out.sold = sold;
  return out;
}

// Listings route, any kind: a current listings count in level form.
function listingsLayers(item, { listings }) {
  if (!listings || !(num(listings.n) >= 5) || !md(listings.date)) return null;
  const age = daySpan(listings.date, item?.asOf);
  if (age == null || age < 0 || age > 31) return null;
  const F = {
    kind: "listings",
    sub: "",
    id: String(item?.id || ""),
    name: String(item?.name || ""),
    short: String(item?.name || ""),
    set: shortSet(item?.set || ""),
    asOf: String(item?.asOf || ""),
    single: {
      now: num(item?.price), low: null, high: null, prevHigh: null, first: null, yearAgo: null,
      peak: null, trough: null, topOfYear: false, spot: null, points: null, spanDays: null,
      tilesPct: null, tilesDays: null, tilesDir: "", tilesFrom: null,
    },
    receipt: { n: num(listings.n), date: String(listings.date).slice(0, 10) },
    lines: [],
    headline: "",
    grading: null,
    sold: null,
    supply: null,
    movers: [],
    row: null,
  };
  const shape = shapeOf(null, F);
  if (shape !== "Quiet") return null;
  const composed = composeLayers(F, shape);
  if (!composed) return null;
  return { ...composed, shape };
}

// The layers for one item, or null when neither route qualifies.
export function itemLayers(item, { depth = null, listings = null } = {}) {
  if (!item || typeof item !== "object" || !item.id) return null;
  if (item.kind === "single") {
    const priced = priceLayers(item, { depth, listings });
    if (priced) return priced;
  }
  return listingsLayers(item, { listings });
}

// Apply layers to a row in place: stamp the fields, or strip a previous
// stamp (layers and the sold it carried) when the item no longer
// qualifies. Returns true when the row changed.
export function applyLayers(item, layers) {
  const before = JSON.stringify(item);
  const had = typeof item.plain === "string" && item.plain;
  if (layers) {
    for (const f of LAYER_FIELDS) item[f] = layers[f];
    if (layers.sold) item.sold = layers.sold;
    else if (had && item.sold != null) item.sold = null;
  } else if (had) {
    for (const f of LAYER_FIELDS) delete item[f];
    item.sold = null;
  }
  return JSON.stringify(item) !== before;
}

// Nightly stamp: compute the layers once per item from the bucket rows,
// then apply the same map to the bucket files and the item copies embedded
// in the set files, writing only files that changed (in the bundle's own
// compact format, so untouched files stay byte-identical).
export async function stampItemFiles(root) {
  const pubDir = join(root, "research/assets/public");
  const [listingIndex, depth] = await Promise.all([loadListingIndex(root), loadMarketDepth(root)]);
  const layersById = new Map();
  let items = 0;
  let layered = 0;
  let filesWritten = 0;

  const bucketDir = join(pubDir, "buckets");
  const bucketFiles = (await readdir(bucketDir).catch(() => [])).filter((f) => f.endsWith(".json")).sort();
  for (const f of bucketFiles) {
    const path = join(bucketDir, f);
    const rows = JSON.parse(await readFile(path, "utf8"));
    if (!Array.isArray(rows)) continue;
    let changed = false;
    for (const item of rows) {
      if (!item || typeof item !== "object" || !item.id) continue;
      items += 1;
      const layers = itemLayers(item, { depth: depth.byId.get(item.id) || null, listings: listingIndex.get(item.id) || null });
      layersById.set(item.id, layers);
      if (layers) layered += 1;
      if (applyLayers(item, layers)) changed = true;
    }
    if (changed) {
      await writeFile(path, JSON.stringify(rows));
      filesWritten += 1;
    }
  }

  const setsDir = join(pubDir, "sets");
  const setFiles = (await readdir(setsDir).catch(() => [])).filter((f) => f.endsWith(".json")).sort();
  for (const f of setFiles) {
    const path = join(setsDir, f);
    const doc = JSON.parse(await readFile(path, "utf8"));
    const embedded = Array.isArray(doc) ? doc : doc?.items;
    if (!Array.isArray(embedded)) continue;
    let changed = false;
    for (const item of embedded) {
      if (!item || typeof item !== "object" || !item.id || !layersById.has(item.id)) continue;
      if (applyLayers(item, layersById.get(item.id))) changed = true;
    }
    if (changed) {
      await writeFile(path, JSON.stringify(doc));
      filesWritten += 1;
    }
  }

  return { items, layered, filesWritten, listingItems: listingIndex.size, depthItems: depth.byId.size };
}
