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

function normPrinting(p) {
  return String(p || "").trim().toLowerCase();
}

// Sealed products are stored as Normal or with no printing. A missing fill
// printing may match those, never a named card variant such as Holofoil.
export function isGenericSealedPrinting(p) {
  const s = normPrinting(p);
  return !s || s === "normal";
}

// Fail closed: the fill row must match the product's printing. A fill row
// with no printing is accepted only for a generic sealed printing.
export function fillMatchesPrinting(fill, productPrinting) {
  if (!fill) return false;
  const fillP = normPrinting(fill.printing);
  const ours = normPrinting(productPrinting);
  if (fillP && ours) return fillP === ours;
  if (fillP && !ours) return false;
  if (!fillP && ours) return isGenericSealedPrinting(ours);
  return true;
}

export function validFillGuard(cfg) {
  const minRatio = Number(cfg?.minRatio);
  const maxRatio = Number(cfg?.maxRatio);
  const minDays = Number(cfg?.minDays);
  if (!(minRatio > 0) || !(maxRatio > 0) || maxRatio < minRatio || !(minDays > 0)) return null;
  return { minRatio, maxRatio, minDays };
}

// Median of fill/own prices on shared days must sit inside the private band.
// Too few overlap days, a missing band, or a median outside the band drops fill.
export function fillOverlapOk(own, fill, guard) {
  const g = validFillGuard(guard);
  if (!g) return false;
  const have = new Map();
  for (const p of own || []) {
    if (Array.isArray(p) && /^\d{4}-\d{2}-\d{2}$/.test(p[0]) && Number(p[1]) > 0) have.set(p[0], Number(p[1]));
  }
  const ratios = [];
  for (const p of fill?.points || []) {
    if (!Array.isArray(p) || !have.has(p[0]) || !(Number(p[1]) > 0)) continue;
    ratios.push(Number(p[1]) / have.get(p[0]));
  }
  if (ratios.length < g.minDays) return false;
  const sorted = ratios.slice().sort((a, b) => a - b);
  const mid = (sorted.length - 1) / 2;
  const lo = Math.floor(mid);
  const hi = Math.ceil(mid);
  const median = sorted[lo] + (sorted[hi] - sorted[lo]) * (mid - lo);
  return median >= g.minRatio && median <= g.maxRatio;
}

export async function loadFillGuard(root, explicit) {
  const direct = validFillGuard(explicit);
  if (direct) return direct;
  const paths = [
    process.env.FILL_GUARD_FILE,
    root ? join(root, "..", "catchem-data-private", "config", "fill-guard.json") : "",
  ].filter(Boolean);
  for (const path of paths) {
    try {
      const g = validFillGuard(JSON.parse(readFileSync(path, "utf8")));
      if (g) return g;
    } catch { /* try the next path */ }
  }
  const token = process.env.PRIVATE_DATA_TOKEN || "";
  if (token) {
    try {
      const res = await fetch("https://api.github.com/repos/Tbaker-maker/catchem-data-private/contents/config/fill-guard.json", {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw", "User-Agent": "catchem-fill-guard" },
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) {
        const g = validFillGuard(await res.json());
        if (g) return g;
      }
    } catch { /* missing guard drops fill */ }
  }
  return null;
}

// pid -> every enabled fill row (printing kept). loadFillMap still returns the
// first row per pid for chart callers.
export function loadFillRows(root, opts = {}) {
  const map = new Map();
  for (const src of enabledFills(root)) {
    if (opts.keys && !opts.keys.includes(src.key)) continue;
    let doc;
    try { doc = readDoc(join(root, src.rawFile)); } catch { continue; }
    for (const item of doc.items || []) {
      const pid = Number(item.pid);
      if (!pid) continue;
      const row = { key: src.key, printing: String(item.printing || ""), points: item.points || [] };
      if (!map.has(pid)) map.set(pid, []);
      map.get(pid).push(row);
    }
  }
  return map;
}

export function selectFill(rows, productPrinting) {
  const hits = (Array.isArray(rows) ? rows : []).filter((row) => fillMatchesPrinting(row, productPrinting));
  return hits.length === 1 ? hits[0] : null;
}

// Fill days the Data tile may count. Drops the whole series when the
// printing does not match or the overlap guard fails. Never guesses.
export function usableFill(own, fill, productPrinting, guard) {
  if (!fillMatchesPrinting(fill, productPrinting)) return { points: [], reason: "printing", key: "" };
  if (!fillOverlapOk(own, fill, guard)) return { points: [], reason: "overlap", key: "" };
  const points = fillDaysNotOnFile(own, fill);
  return { points, reason: null, key: points.length ? String(fill.key || "") : "" };
}

