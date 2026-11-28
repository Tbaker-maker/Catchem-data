// Earlier history from approved fill sources (config/fill-sources.json).
// Our own data always wins a shared date. Chart lines still use fill only
// for dates before the product's first own day (withFill). The Data tile
// also counts later fill dates we do not already have (fillDaysNotOnFile).
// Movers, reads and range chips stay on our own days.
// Turning a source off is one flag: "chartFill": false on its entry.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

function readDoc(file) {
  const buf = readFileSync(file);
  return JSON.parse((file.endsWith(".gz") ? gunzipSync(buf) : buf).toString("utf8"));
}

export function enabledFills(root) {
  try {
    const cfg = JSON.parse(readFileSync(join(root, "config/fill-sources.json"), "utf8"));
    return (cfg.allowed || []).filter((s) => s.chartFill === true && s.robotsBlocked !== true && s.rawFile);
  } catch { return []; }
}

// Map<pid, { key, points: [[date, price]] }> from every enabled source. First source wins per product.
// opts.keys: only these source keys (e.g. ["pokeviz"] for sealed-only studies).
export function loadFillMap(root, opts = {}) {
  const map = new Map();
  for (const src of enabledFills(root)) {
    if (opts.keys && !opts.keys.includes(src.key)) continue;
    let doc;
    try { doc = readDoc(join(root, src.rawFile)); } catch { continue; }
    for (const item of doc.items || []) {
      const pid = Number(item.pid);
      if (!pid || map.has(pid)) continue;
      map.set(pid, { key: src.key, points: item.points || [] });
    }
  }
  return map;
}

// own: sorted [[date, price]]. Returns { points, fillTo } where fillTo is our first own day
// when any fill point was added, else null.
export function withFill(own, fill) {
  const mine = (own || []).filter((p) => Array.isArray(p));
  if (!fill || !mine.length) return { points: mine, fillTo: null, fillKey: null };
  const first = mine[0][0];
  const early = (fill.points || [])
    .filter((p) => Array.isArray(p) && /^\d{4}-\d{2}-\d{2}$/.test(p[0]) && Number(p[1]) > 0 && p[0] < first)
    .map((p) => [p[0], Math.round(Number(p[1]) * 100) / 100])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (!early.length) return { points: mine, fillTo: null, fillKey: null };
  return { points: [...early, ...mine], fillTo: first, fillKey: fill.key };
}

// Fill dates that are not already in our own series. Our own price always
// wins a shared date. Used by the Data tile so days on file includes every
// real dated price, including approved PokeViz days.
export function fillDaysNotOnFile(own, fill) {
  const have = new Set();
  for (const p of own || []) {
    if (Array.isArray(p) && /^\d{4}-\d{2}-\d{2}$/.test(p[0])) have.add(p[0]);
  }
  const extra = [];
  for (const p of fill?.points || []) {
    if (!Array.isArray(p) || !/^\d{4}-\d{2}-\d{2}$/.test(p[0]) || !(Number(p[1]) > 0)) continue;
    if (have.has(p[0])) continue;
    extra.push([p[0], Math.round(Number(p[1]) * 100) / 100]);
  }
  return extra.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
