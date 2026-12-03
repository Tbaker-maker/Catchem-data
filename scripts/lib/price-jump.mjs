// A latest price that is one short run far from the recent middle stays off
// reads and charts until more points confirm it. A percent that starts on a
// low first point, far below a stable run of later points, starts on the first
// stable point instead.
// Limits live in catchem-data-private (config/price-jump.json). This file
// stores none. No file means nothing changes. A file that is present but not
// valid fails closed.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const THIN_JUMP_REASON = "The latest price is one point far from the recent middle. It stays off until more points confirm it.";
export const JUMP_CLOSED = { closed: true, rule: "limits-missing", reason: "Price jump limits did not load." };

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function validJump(cfg) {
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return null;
  const thinJumpRatio = num(cfg.thinJumpRatio);
  const thinJumpMaxPoints = num(cfg.thinJumpMaxPoints);
  const thinJumpMinPrior = num(cfg.thinJumpMinPrior);
  const firstPointRatio = num(cfg.firstPointRatio);
  const firstPointMinRest = num(cfg.firstPointMinRest);
  const firstPointRestBand = num(cfg.firstPointRestBand);
  if (!(thinJumpRatio > 1)) return null;
  if (!(thinJumpMaxPoints >= 1)) return null;
  if (!(thinJumpMinPrior >= 1)) return null;
  if (!(firstPointRatio > 0) || !(firstPointRatio < 1)) return null;
  if (!(firstPointMinRest >= 1)) return null;
  if (!(firstPointRestBand >= 0) || !(firstPointRestBand < 1)) return null;
  return { thinJumpRatio, thinJumpMaxPoints, thinJumpMinPrior, firstPointRatio, firstPointMinRest, firstPointRestBand };
}

export function cleanJumpPoints(points) {
  const out = [];
  for (const row of points || []) {
    if (!Array.isArray(row)) continue;
    const date = String(row[0] || "").slice(0, 10);
    const price = Number(row[1]);
    if (!DAY.test(date) || !(price > 0)) continue;
    out.push([date, price]);
  }
  out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return out;
}

function medianOf(values) {
  const s = [...values].filter((n) => n > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  return s[Math.floor(s.length / 2)];
}

function farFromMiddle(price, mid, ratio) {
  return mid > 0 && price > 0 && (price / mid >= ratio || mid / price >= ratio);
}

export function thinJumpDates(points, cfg) {
  const rules = validJump(cfg);
  if (!rules) return new Set();
  const pts = cleanJumpPoints(points);
  let longest = 0;
  const room = pts.length - rules.thinJumpMinPrior;
  for (let k = 1; k <= room; k += 1) {
    const mid = medianOf(pts.slice(0, -k).map((p) => p[1]));
    if (!(mid > 0)) break;
    const far = pts.slice(-k).every((p) => farFromMiddle(p[1], mid, rules.thinJumpRatio));
    if (!far) break;
    longest = k;
  }
  if (longest < 1 || longest > rules.thinJumpMaxPoints) return new Set();
  return new Set(pts.slice(-longest).map((p) => p[0]));
}

export function stableStartIndex(points, cfg) {
  const rules = validJump(cfg);
  const pts = cleanJumpPoints(points);
  if (!rules) return 0;
  let i = 0;
  while (i < pts.length) {
    const rest = pts.slice(i + 1);
    if (rest.length < rules.firstPointMinRest) break;
    const prices = rest.map((p) => p[1]);
    const mid = medianOf(prices);
    if (!(mid > 0)) break;
    const agree = prices.filter((p) => Math.abs(p / mid - 1) <= rules.firstPointRestBand).length;
    const price = pts[i][1];
    const low = price <= mid * rules.firstPointRatio;
    const outside = Math.abs(price / mid - 1) > rules.firstPointRestBand;
    if (agree >= rules.firstPointMinRest && low && outside) {
      i += 1;
      continue;
    }
    break;
  }
  return i;
}

export function applyStableStart(points, cfg) {
  const pts = cleanJumpPoints(points);
  return pts.slice(stableStartIndex(pts, cfg));
}

export function stableMovePct(points, cfg) {
  if (cfg && cfg.closed) return null;
  const pts = cleanJumpPoints(points);
  if (pts.length < 2) return null;
  const slice = cfg ? applyStableStart(pts, cfg) : pts;
  if (slice.length < 2) return null;
  if (cfg && thinJumpDates(slice, cfg).has(slice[slice.length - 1][0])) return null;
  const from = slice[0][1];
  const to = slice[slice.length - 1][1];
  if (!(from > 0)) return null;
  return Math.round(((to - from) / from) * 1000) / 10;
}

let cacheKey = "";
let cacheVal;

function remember(key, value) {
  cacheKey = key;
  cacheVal = value;
  return value;
}

function readDisk(root) {
  const candidates = [
    process.env.PRICE_JUMP_FILE,
    join(root || ROOT, "..", "catchem-data-private", "config", "price-jump.json"),
  ].filter(Boolean);
  for (const path of candidates) {
    try {
      const raw = readFileSync(path, "utf8");
      const parsed = validJump(JSON.parse(raw));
      return parsed || JUMP_CLOSED;
    } catch (err) {
      if (err && err.code === "ENOENT") continue;
      return JUMP_CLOSED;
    }
  }
  return null;
}

export function loadJumpSync(root = ROOT) {
  const key = `${process.env.PRICE_JUMP_FILE || ""}\n${root || ROOT}`;
  if (cacheKey === key && cacheVal !== undefined) return cacheVal;
  const disk = readDisk(root);
  if (disk) return remember(key, disk);
  return null;
}

export async function loadJump(root = ROOT) {
  const key = `${process.env.PRICE_JUMP_FILE || ""}\n${root || ROOT}`;
  if (cacheKey === key && cacheVal !== undefined) return cacheVal;
  const disk = readDisk(root);
  if (disk) return remember(key, disk);
  const token = process.env.PRIVATE_DATA_TOKEN || "";
  if (!token) return null;
  try {
    const res = await fetch("https://api.github.com/repos/Tbaker-maker/catchem-data-private/contents/config/price-jump.json", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw", "User-Agent": "catchem-price-jump" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    let body = null;
    try { body = await res.json(); }
    catch { return remember(key, JUMP_CLOSED); }
    return remember(key, validJump(body) || JUMP_CLOSED);
  } catch {
    return null;
  }
}

export function clearJumpCache() {
  cacheKey = "";
  cacheVal = undefined;
}
