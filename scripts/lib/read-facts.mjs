// Per-read facts for /feed/r/* pages. Pure functions: every figure comes from
// a file we already publish, each with its own date. Missing input = no field.
import { setAgeKey } from "./year-patterns.mjs";
import { patternPasses } from "./proven-signal.mjs";
import { stageOf } from "./sealed-rating.mjs";
import { oneNightMove } from "./history-reads.mjs";

const DAY = 86400000;
const iso = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s || "")) ? String(s).slice(0, 10) : "");
export const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const pct = (a, b) => (a > 0 && b > 0 ? r1(((b - a) / a) * 100) : null);

// "19761:13.98,19838:13.98" (days since epoch) -> [["2024-02-07",13.98], ...]
export function unpackLong(text) {
  const out = [];
  for (const part of String(text || "").split(",")) {
    const [d, p] = part.split(":");
    const day = Number(d), price = Number(p);
    if (Number.isFinite(day) && day > 0 && price > 0) out.push([new Date(day * DAY).toISOString().slice(0, 10), price]);
  }
  return out;
}

// Long archive first, nightly days on top. Sorted, one price per day.
export function mergeHistory(longPts, nightly) {
  const map = new Map();
  for (const [d, p] of longPts || []) if (iso(d) && p > 0) map.set(iso(d), Number(p));
  for (const [d, p] of nightly || []) if (iso(d) && p > 0) map.set(iso(d), Number(p));
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

// Last known price on or before day (change-only archive keeps the last price).
export function priceOn(hist, day, maxGap = 8) {
  let hit = null;
  for (const pt of hist) { if (pt[0] <= day) hit = pt; else break; }
  if (!hit || daysBetween(hit[0], day) > maxGap) return null;
  return hit;
}

export function changeOver(hist, days, asOf) {
  if (!hist.length || !asOf || !(days > 0)) return null;
  const endDay = asOf;
  const startDay = addDays(asOf, -days);
  const end = priceOn(hist, endDay, 0);
  const start = priceOn(hist, startDay, 0);
  if (!end || !start || end[0] !== endDay || start[0] !== startDay) return null;
  if (daysBetween(start[0], end[0]) !== days) return null;
  if (days === 7 && oneNightMove(hist, start[0], end[0])) return null;
  const p = pct(start[1], end[1]);
  return p == null ? null : { pct: p, from: start[0], to: end[0], p0: start[1], p1: end[1] };
}

export function highLow(hist, asOf) {
  if (hist.length < 2) return null;
  const cents = (n) => Math.round(Number(n) * 100);
  // First day the price hit the high. A later day at the same price is carried, not a new high.
  let firstHigh = hist[0], lastHigh = hist[0], lo = hist[0];
  for (const pt of hist) {
    const c = cents(pt[1]);
    if (c > cents(firstHigh[1])) { firstHigh = pt; lastHigh = pt; }
    else if (c === cents(firstHigh[1])) lastHigh = pt;
    if (c < cents(lo[1])) lo = pt;
  }
  const now = hist[hist.length - 1];
  return {
    from: hist[0][0],
    high: { price: firstHigh[1], date: firstHigh[0] },
    low: { price: lo[1], date: lo[0] },
    daysSinceHigh: asOf ? Math.max(0, daysBetween(lastHigh[0], asOf)) : null,
    fromHighPct: pct(firstHigh[1], now[1]),
    now: { price: now[1], date: now[0] },
  };
}

export function median(xs) {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// Band = items sharing a key. Median 30-day change, counts up and down.
export function band(changes, minN = 5) {
  const xs = changes.filter((c) => c && Number.isFinite(c.pct));
  if (xs.length < minN) return null;
  const from = xs.map((c) => c.from).sort()[0];
  const to = xs.map((c) => c.to).sort().at(-1);
  return { n: xs.length, median: r1(median(xs.map((c) => c.pct))), up: xs.filter((c) => c.pct > 0).length, down: xs.filter((c) => c.pct < 0).length, from, to };
}

export function indexChange(series, days = 30) {
  const pts = (series || []).filter((p) => p && Number(p.v) > 0 && iso(p.d)).map((p) => [iso(p.d), Number(p.v)]);
  if (pts.length < 2) return null;
  const asOf = pts.at(-1)[0];
  const end = pts.at(-1);
  let start = null;
  const want = addDays(asOf, -days);
  for (const p of pts) if (p[0] <= want) start = p;
  if (!start) start = pts[0];
  const p = pct(start[1], end[1]);
  return p == null ? null : { pct: p, from: start[0], to: end[0] };
}

// Listings counted on asOf, or the newest day on file when asOf is blank.
// The comparison is the oldest earlier count within 7 days of that day.
// A day after asOf is left out, so a read and a card for the same day
// share one count. A read built a day earlier keeps that earlier day.
export function listingsFact(byDay, asOf) {
  const end = iso(asOf);
  const days = Object.keys(byDay || {}).filter((d) => iso(d) && Number.isInteger(byDay[d]) && byDay[d] >= 0 && (!end || d <= end)).sort();
  if (!days.length) return null;
  const last = days.at(-1);
  const out = { n: byDay[last], date: last };
  const back = days.filter((d) => d < last && daysBetween(d, last) <= 7);
  const prev = back[0];
  if (prev && byDay[prev] > 0) {
    out.prev = byDay[prev];
    out.prevDate = prev;
    out.pct = pct(byDay[prev], byDay[last]);
    out.span = daysBetween(prev, last);
  }
  return out;
}

// Lift first. A bare "right 25%" is not the line. Built fresh from the rates, never copied from an older string.
export function patternLine({ rate, base, n, horizon }) {
  const r = Number(rate), b = Number(base), count = Number(n), days = Number(horizon);
  if (!(r > 0) || !(b > 0) || !(count > 0) || !(days > 0)) return "";
  const lift = Math.round((r / b) * 10) / 10;
  const liftText = Number.isInteger(lift) ? String(lift) : lift.toFixed(1);
  const cases = count.toLocaleString("en-US");
  const rateText = Number.isInteger(r) ? String(r) : String(r);
  const baseText = Number.isInteger(b) ? String(b) : String(b);
  return `${liftText}x more likely than usual to rise and finish above the usual move within ${days} days. ${rateText}% of ${cases} past cases vs ${baseText}% for all items.`;
}
export function matchPattern(patterns, itemKeys) {
  const have = new Set(itemKeys || []);
  const hits = (patterns || []).filter((p) => {
    if (!p || !Array.isArray(p.keys) || !p.keys.length || !p.keys.every((k) => have.has(k))) return false;
    if (!(Number(p.testRate) > 0) || !(Number(p.baseRate) > 0) || !(Number(p.testN) > 0)) return false;
    return patternPasses({ rate: r1(p.testRate * 100), base: r1(p.baseRate * 100), n: p.testN });
  });
  if (!hits.length) return null;
  hits.sort((a, b) => b.keys.length - a.keys.length || (b.testRate - b.baseRate) - (a.testRate - a.baseRate));
  const p = hits[0];
  const rate = r1(p.testRate * 100), base = r1(p.baseRate * 100);
  return { id: p.id, rate, base, n: p.testN, horizon: p.horizon, keys: p.keys, pass: true, line: patternLine({ rate, base, n: p.testN, horizon: p.horizon }) };
}

// Same keys run-year-patterns.mjs gives an item (set_age, rotation_stage).
export function itemKeys({ release, rotation, subtype, asOf }) {
  const keys = [];
  const age = setAgeKey(release, asOf);
  if (age) keys.push(`set_age=${age}`);
  const stage = stageOf({ release: release || null, subtype: subtype || null, rot: rotation || null });
  if (stage?.key) keys.push(`rotation_stage=${stage.key}`);
  return keys;
}

export function similar(row, peers, n = 4) {
  const price = Number(row?.price);
  if (!(price > 0)) return [];
  // Singles use their card scan. Sealed products have no scan and no number: they use their own product photo.
  const sealed = row.kind === "sealed";
  const photo = (p) => (sealed ? (Number(p.pid) > 0 ? `https://tcgplayer-cdn.tcgplayer.com/product/${Number(p.pid)}_in_400x400.jpg` : "") : String(p.scan || "").startsWith("/img/") ? p.scan : "");
  return (peers || [])
    .filter((p) => p && p.id !== row.id && p.kind === row.kind && Number(p.price) > 0 && photo(p))
    .map((p) => ({ p, d: Math.abs(Math.log(Number(p.price) / price)) }))
    .sort((a, b) => a.d - b.d || (a.p.id < b.p.id ? -1 : 1))
    .slice(0, n)
    .map(({ p }) => ({ id: p.id, name: p.name, number: sealed ? "" : p.num || "", price: Number(p.price), image: photo(p), href: p.kind === "sealed" ? `/p/${p.id}` : `/c/${p.id}` }));
}

// A sealed history price is the TCGplayer market after the ask was cleared.
// Only a stored ebayMedianAsk is a median ask. A missing ask is not the market.
export function sealedAskFromHistory(history) {
  const pts = (history || []).filter((p) => p && Number(p.ebayMedianAsk) > 0 && iso(p.date));
  const last = pts.at(-1);
  if (!last) return null;
  return { ebay: Number(last.ebayMedianAsk), ebayDate: iso(last.date) };
}

export function gapFact({ tcg, tcgDate, ebay, ebayDate, listings }) {
  if (!(tcg > 0) || !(ebay > 0) || !iso(tcgDate) || !iso(ebayDate)) return null;
  return { tcg, tcgDate: iso(tcgDate), ebay, ebayDate: iso(ebayDate), diff: r2(ebay - tcg), pct: pct(tcg, ebay), listings: Number.isInteger(listings) ? listings : null };
}

export const _test = { addDays, pct };
