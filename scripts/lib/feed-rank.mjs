// Interest order for the feed lead. No cutoff numbers live here.
// A missing dollar side or a quiet kind scores nothing, so it cannot open the feed.
import { READ_TYPES, readTypeOf } from "./read-type.mjs";
import { nonPriceEligible, validEligibility } from "./feed-eligible.mjs";

const QUIET_KINDS = new Set(["news", "newsline", "wave", "pokemon", "rotation", "release"]);
const MOVE_KINDS = new Set(["single", "sealed", "plain", "streak", "mover", "solddown", "soldflat", "askmove", "mktmove", "turned", "mixed", "year", "year-ago", "season", "pattern-forming", "pattern-ending", "sealedchase", "high", "backto"]);
const FLOOR_KINDS = new Set(["solddown", "soldflat", "single", "plain", "askmove", "mktmove", "streak", "mover", "turned", "mixed"]);

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function pair(a, b) {
  const x = num(a);
  const y = num(b);
  return x != null && y != null ? [x, y] : null;
}

export function readMove(read) {
  const rec = read && read.receipt && typeof read.receipt === "object" ? read.receipt : {};
  let got = null;
  if (typeof rec.from !== "string" && typeof rec.to !== "string") got = pair(rec.from, rec.to);
  if (!got) got = pair(rec.fromPrice, rec.toPrice);
  if (!got && rec.then && typeof rec.then === "object") got = pair(rec.then.price, rec.now && rec.now.price);
  if (!got && rec.start && typeof rec.start === "object") got = pair(rec.start.price, rec.end && rec.end.price);
  if (!got) got = pair(rec.askFrom, rec.askTo);
  if (!got) got = pair(rec.marketFrom, rec.marketTo);
  if (!got) got = pair(rec.sealedFrom, rec.sealedTo);
  if (!got) got = pair(rec.chaseFrom, rec.chaseTo);
  let from = got ? got[0] : 0;
  let to = got ? got[1] : 0;
  let price = num(read && read.price);
  if (!(price > 0) && to > 0) price = to;
  if (!(price > 0) && rec.now && typeof rec.now === "object") price = num(rec.now.price);
  if (!(price > 0)) price = num(rec.now);
  if (!(price > 0)) price = num(rec.price);
  let dollars = from > 0 && to > 0 ? Math.abs(to - from) : 0;
  let pct = Math.abs(num(read && read.changePct) || 0);
  if (!(pct > 0) && from > 0 && dollars > 0) pct = Math.abs((to - from) / from) * 100;
  if (!(pct > 0)) pct = Math.abs(num(rec.pct) || num(rec.week) || 0);
  function textMove(text) {
    const s = String(text || "");
    if (!s) return null;
    const mv = s.match(/\$(\d[\d,]*(?:\.\d+)?)[^$]{0,48}?\bto\b[^$]{0,24}?\$(\d[\d,]*(?:\.\d+)?)/i);
    if (!mv) return null;
    const tf = Number(mv[1].replace(/,/g, ""));
    const tt = Number(mv[2].replace(/,/g, ""));
    if (!(tf > 0) || !(tt > 0)) return null;
    let tp = 0;
    const pm = s.match(/(?:Up|Down|\()\s*([+-]?\d+(?:\.\d+)?)\s*%/i);
    if (pm) tp = Math.abs(Number(pm[1]));
    return { from: tf, to: tt, dollars: Math.abs(tt - tf), pct: tp };
  }
  const kind = String((read && (read.readKind || read.kind)) || "");
  const moveKind = MOVE_KINDS.has(kind) || /^move-/.test(String((read && read.id) || ""));
  let told = textMove(read && read.headline);
  if (!told || !(told.pct > 0)) {
    const alt = textMove(read && read.path);
    if (alt && (alt.pct > 0 || !told)) told = alt;
  }
  if (told && (!(from > 0) || !(to > 0)) && (pct > 0 || told.pct > 0 || moveKind)) {
    from = told.from;
    to = told.to;
    if (!(dollars > 0)) dollars = told.dollars;
    if (!(pct > 0) && told.pct > 0) pct = told.pct;
    if (!(pct > 0) && from > 0) pct = Math.abs((to - from) / from) * 100;
  }
  if (!(price > 0) && to > 0) price = to;
  return { price: price > 0 ? price : 0, dollars, pct, from, to };
}

export function interestScore(read) {
  if (!read || typeof read !== "object") return 0;
  const kind = String(read.readKind || read.kind || "");
  if (QUIET_KINDS.has(kind)) return 0;
  const m = readMove(read);
  if (!(m.dollars > 0) || !(m.pct > 0)) return 0;
  let score = m.dollars * m.pct;
  if (m.price > 0) score += Math.log10(m.price + 1) * Math.max(m.pct, 1);
  const tags = Array.isArray(read.tags) ? read.tags.join(" ") : "";
  const sealed = kind === "sealed" || kind === "listings" || kind === "rip" || kind === "sealedchase" || /^\/p\//.test(String(read.href || ""));
  const chase = /illustration rare|special illustration|hyper rare|secret rare/i.test(tags) || kind === "sealedchase";
  if (sealed) score *= 1.35;
  if (chase) score *= 1.15;
  const strength = (Array.isArray(read.signals) ? read.signals : []).reduce((max, s) => Math.max(max, Number(s && s.strength) || 0), 0);
  if (strength) score *= 1 + strength / 20;
  if (!MOVE_KINDS.has(kind) && !/^move-/.test(String(read.id || ""))) score *= 0.15;
  return score;
}

// True when a price-move read is a cheap card with a tiny dollar move.
// No config means no opinion: the caller does not invent a cutoff.
export function lowValueMove(read, cfg) {
  if (!cfg || !read) return false;
  const cheap = Number(cfg.maxCheapPrice);
  const tiny = Number(cfg.maxCheapMove);
  if (!(cheap > 0) || !(tiny > 0)) return false;
  const kind = String(read.readKind || read.kind || "");
  if (!FLOOR_KINDS.has(kind) && !/^move-/.test(String(read.id || ""))) return false;
  const m = readMove(read);
  if (!(m.price > 0)) return false;
  return m.price < cheap && m.dollars < tiny;
}

// A year-scale up move. The mix cap is not stored here.
// A window of 300 days or more is the past year. A shorter window is not.
export function yearUpRead(read) {
  if (!read || typeof read !== "object") return false;
  const text = `${read.headline || ""} ${read.path || ""}`;
  const days = Number(read.windowDays);
  let year = Number.isFinite(days) && days >= 300;
  if (!year && /\b(?:past year|over a year|in a year|on the year|over the year|since last year|12 months|past 12 months)\b/i.test(text)) year = true;
  if (!year) {
    for (const m of text.matchAll(/\b(\d{3,4})\s+days\b/g)) {
      if (Number(m[1]) >= 300) { year = true; break; }
    }
  }
  if (!year) return false;
  const pct = Number(read.changePct);
  if (pct > 0) return true;
  if (pct < 0) return false;
  const rec = read.receipt && typeof read.receipt === "object" ? read.receipt : {};
  const rp = Number(rec.pct);
  if (rp > 0) return true;
  if (rp < 0) return false;
  return /\bUp\b/.test(text) && !/\bDown\b/.test(text);
}

// Kinds the mixed lead tries to carry when a real candidate already passed the gates.
// Order is only the pass order. A kind with no candidate is left out.
export const MIX_KINDS = ["7 day", "30 day", "down", "grading", "market", "heatmap", "pack destruction", "supply", "learning"];

export function mixKinds(read) {
  if (!read || typeof read !== "object") return [];
  const kind = String(read.readKind || read.kind || "");
  const family = String(read.family || "");
  const text = `${read.headline || ""} ${read.path || ""}`;
  const days = Number(read.windowDays);
  let window = Number.isFinite(days) && days > 0 ? days : null;
  if (window == null) {
    const m = text.match(/\b(\d+)\s+days?\b/);
    if (m) window = Number(m[1]);
  }
  const out = [];
  if (window >= 6 && window <= 10) out.push("7 day");
  if (window >= 25 && window <= 40) out.push("30 day");
  const pct = Number(read.changePct);
  if (pct < 0 || (/\bDown\b/.test(text) && !(pct > 0))) out.push("down");
  if (kind === "grading" || family === "grading" || /\b(?:PSA|CGC|BGS|graded|grading)\b/.test(text)) out.push("grading");
  if (kind === "mktmove" || kind === "breadth" || family === "market") out.push("market");
  if (kind === "setheat" || kind === "heatmap" || family === "heatmap") out.push("heatmap");
  if (kind === "rip" || family === "pack-destruction" || /\bpack destruction\b/i.test(text) || /\bpacks ripped\b/i.test(text)) out.push("pack destruction");
  if (kind === "listings" || kind === "listings-vs-price" || kind === "supply" || family === "supply") out.push("supply");
  if (kind === "learning" || family === "learning") out.push("learning");
  return out;
}

function sameFamily(a, b) {
  const fam = (r) => String(r?.family || r?.readKind || "");
  return !!fam(a) && fam(a) === fam(b);
}

function sameCard(a, b) {
  const card = (r) => String(r?.sku || "");
  return !!card(a) && card(a) === card(b);
}

function sameSet(a, b) {
  const set = (r) => String(r?.set || r?.setName || "");
  return !!set(a) && set(a) === set(b);
}

function clashes(a, b) {
  return sameFamily(a, b) || sameCard(a, b) || sameSet(a, b);
}

// Reorder one slot group so similar reads are not neighbours when another row can sit there.
function spaceGroup(rows) {
  const left = (rows || []).slice();
  const out = [];
  while (left.length) {
    const prev = out[out.length - 1];
    let i = 0;
    if (prev) {
      const alt = left.findIndex((row) => !clashes(prev, row));
      if (alt >= 0) i = alt;
    }
    out.push(left.splice(i, 1)[0]);
  }
  return out;
}

// Place others and year-up reads so a year-up read does not lead when another
// read exists, two year-up reads do not touch, and similar reads sit apart
// whenever any such order exists.
function arrange(others, years) {
  const oRows = others || [];
  const yRows = years || [];
  const items = oRows.concat(yRows);
  if (!items.length) return [];
  if (!yRows.length) return spaceGroup(oRows);
  if (items.length > 9) {
    const out = [];
    const ys = yRows.slice();
    for (const row of spaceGroup(oRows)) {
      out.push(row);
      if (ys.length) out.push(ys.shift());
    }
    return out;
  }
  const yearSet = new Set(yRows);
  const prefer = oRows[0] || null;
  const index = new Map(items.map((row, i) => [row, i]));
  let best = null;
  let bestClash = Infinity;
  let bestLead = Infinity;
  const scratch = items.slice();
  function lexBetter(order) {
    for (let i = 0; i < order.length; i += 1) {
      const d = index.get(order[i]) - index.get(best[i]);
      if (d !== 0) return d < 0;
    }
    return false;
  }
  function consider() {
    const order = scratch;
    if (prefer && yearSet.has(order[0])) return;
    let clash = 0;
    for (let i = 1; i < order.length; i += 1) {
      const a = order[i - 1];
      const b = order[i];
      if (yearSet.has(a) && yearSet.has(b)) return;
      if (clashes(a, b)) clash += 1;
    }
    const leadPenalty = prefer && order[0] !== prefer ? 1 : 0;
    if (!best || clash < bestClash || (clash === bestClash && leadPenalty < bestLead) || (clash === bestClash && leadPenalty === bestLead && lexBetter(order))) {
      bestClash = clash;
      bestLead = leadPenalty;
      best = order.slice();
    }
  }
  function walk(i) {
    if (i === scratch.length) { consider(); return; }
    for (let j = i; j < scratch.length; j += 1) {
      const tmp = scratch[i];
      scratch[i] = scratch[j];
      scratch[j] = tmp;
      walk(i + 1);
      scratch[j] = scratch[i];
      scratch[i] = tmp;
    }
  }
  walk(0);
  return best || items.slice();
}

// One of each type before any type repeats.
// Year-up rules still win: a year-up read does not lead, and two do not touch, when another read can take the slot.
function spreadTypes(rows) {
  const left = (rows || []).slice();
  const out = [];
  const nonYearTypes = [];
  const yearOnlyTypes = [];
  const seen = new Set();
  for (const row of left) {
    const type = readTypeOf(row);
    if (!type || seen.has(type)) continue;
    seen.add(type);
    const hasNonYear = left.some((item) => readTypeOf(item) === type && !yearUpRead(item));
    if (hasNonYear) nonYearTypes.push(type);
    else yearOnlyTypes.push(type);
  }
  const take = (type) => {
    let idx = left.findIndex((row) => readTypeOf(row) === type && !yearUpRead(row));
    if (idx < 0) idx = left.findIndex((row) => readTypeOf(row) === type);
    if (idx < 0) return null;
    return left.splice(idx, 1)[0];
  };
  for (const type of nonYearTypes) {
    const row = take(type);
    if (row) out.push(row);
  }
  for (const type of yearOnlyTypes) {
    const row = take(type);
    if (!row) continue;
    const prev = out[out.length - 1];
    const blocked = (out.length === 0 && left.some((item) => !yearUpRead(item))) || (prev && yearUpRead(prev));
    if (blocked) left.unshift(row);
    else out.push(row);
  }
  const restNon = [];
  const restYear = [];
  for (const row of left) (yearUpRead(row) ? restYear : restNon).push(row);
  let ni = 0;
  let yi = 0;
  while (ni < restNon.length || yi < restYear.length) {
    const prev = out[out.length - 1];
    const prevYear = !!(prev && yearUpRead(prev));
    const nonLeft = restNon.length - ni;
    const yearLeft = restYear.length - yi;
    if (!prevYear && yearLeft > 0 && nonLeft >= yearLeft - 1) {
      out.push(restYear[yi]);
      yi += 1;
      continue;
    }
    if (nonLeft > 0) {
      out.push(restNon[ni]);
      ni += 1;
      continue;
    }
    out.push(restYear[yi]);
    yi += 1;
  }
  return out;
}

function arrangementOk(rows) {
  const list = rows || [];
  if (!list.length) return true;
  const hasOther = list.some((row) => !yearUpRead(row));
  if (hasOther && yearUpRead(list[0])) return false;
  if (hasOther) {
    for (let i = 1; i < list.length; i += 1) {
      if (yearUpRead(list[i - 1]) && yearUpRead(list[i])) return false;
    }
  }
  const seen = new Set();
  let firstRepeat = list.length;
  for (let i = 0; i < list.length; i += 1) {
    const type = readTypeOf(list[i]);
    if (!type) continue;
    if (seen.has(type)) { firstRepeat = i; break; }
    seen.add(type);
  }
  const types = new Set();
  for (const row of list) {
    const type = readTypeOf(row);
    if (type) types.add(type);
  }
  for (const type of types) {
    const idx = list.findIndex((row) => readTypeOf(row) === type);
    if (idx < 0 || idx >= firstRepeat) return false;
  }
  return true;
}

function canSpread(others, years) {
  const oRows = others || [];
  const yRows = years || [];
  const arranged = spreadTypes(oRows.concat(yRows));
  return arranged.length === oRows.length + yRows.length && arrangementOk(arranged);
}

export function varietyReport(rows) {
  const list = rows || [];
  for (let i = 1; i < list.length; i += 1) {
    const a = list[i - 1];
    const b = list[i];
    if (sameFamily(a, b) || sameCard(a, b) || sameSet(a, b)) {
      return { ok: false, reason: "Similar reads sit together because nothing else in the pool can sit between them." };
    }
  }
  return { ok: true, reason: "" };
}

function yearRoom(others, yearCount, limit, share) {
  if (!(share > 0) || others <= 0) return 0;
  let k = Math.min(yearCount, others, Math.max(0, limit - others));
  while (k > 0 && (k / (others + k)) > share + 1e-9) k -= 1;
  return k;
}

// Diversity first, then the strongest remaining reads.
// Year-up reads stay within the share, never lead when another read exists,
// and never sit back to back when another read can separate them.
// A short list is returned instead of filling the rest with year-up reads.
export function orderMixedFeed(rows, share, limit) {
  const n = Number(limit);
  const cap = Number(share);
  if (!Number.isFinite(n) || !(n > 0)) return { rows: [], variety: { ok: true, reason: "" } };
  const safe = Number.isFinite(cap) && cap >= 0 && cap < 1 ? cap : 0;
  const list = [];
  const seen = new Set();
  for (const row of rows || []) {
    if (!row || !row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    list.push(row);
  }
  const div = [];
  const used = new Set();
  for (const type of READ_TYPES) {
    const cand = list.filter((row) => !used.has(row.id) && readTypeOf(row) === type);
    if (!cand.length) continue;
    const row = cand.find((item) => !yearUpRead(item)) || cand[0];
    used.add(row.id);
    div.push(row);
  }
  const divIds = new Set(div.map((row) => row.id));
  const rank = new Map(list.map((row, i) => [row.id, i]));
  const byRank = (a, b) => rank.get(a.id) - rank.get(b.id);
  const others = [
    ...div.filter((row) => !yearUpRead(row)).sort(byRank),
    ...list.filter((row) => !yearUpRead(row) && !divIds.has(row.id)),
  ];
  const years = [
    ...div.filter((row) => yearUpRead(row)).sort(byRank),
    ...list.filter((row) => yearUpRead(row) && !divIds.has(row.id)),
  ];
  let best = { o: 0, k: 0 };
  const maxO = Math.min(others.length, n);
  for (let o = 0; o <= maxO; o += 1) {
    let k = yearRoom(o, years.length, n, safe);
    while (k >= 0 && !canSpread(others.slice(0, o), years.slice(0, k))) k -= 1;
    if (k < 0) continue;
    const len = o + k;
    const bestLen = best.o + best.k;
    if (len > bestLen || (len === bestLen && k > best.k)) best = { o, k };
  }
  const arranged = spreadTypes(arrange(spaceGroup(others.slice(0, best.o)), years.slice(0, best.k)));
  return { rows: arranged, variety: varietyReport(arranged) };
}

// True when this mixed lead is not only year-up reads and their share is within the cap.
// An invalid cap fails closed. A feed of only year-up reads fails.
export function mixWithinCap(rows, share) {
  const cap = Number(share);
  const list = (rows || []).filter((row) => row && typeof row === "object");
  if (!list.length || !(cap >= 0) || cap >= 1) return false;
  if (list.every(yearUpRead)) return false;
  return list.filter(yearUpRead).length / list.length <= cap + 1e-9;
}

// Keep year-up reads inside the share and fill the rest with other reads.
// Rows arrive in interest order. An invalid cap keeps no year-up reads.
export function applyYearUpCap(rows, share, limit) {
  return orderMixedFeed(rows, share, limit).rows;
}

function rotatePreserving(rows, history, asOf, margin) {
  const years = (rows || []).filter((row) => yearUpRead(row));
  const others = (rows || []).filter((row) => !yearUpRead(row));
  if (others.length < 2) return rows || [];
  return arrange(rotateLead(others, history, asOf, margin), years);
}

export function leadIds(reads, cfg, n = 8, turn = null) {
  const rows = (reads || []).filter((row) => row && row.id && !lowValueMove(row, cfg));
  rows.sort((a, b) => interestScore(b) - interestScore(a) || String(a.id).localeCompare(String(b.id)));
  const capOn = !!(turn && Object.prototype.hasOwnProperty.call(turn, "yearUpShare"));
  const capShare = capOn ? Number(turn.yearUpShare) : null;
  const floors = validEligibility(turn && turn.eligibility);
  const meterPublished = !!(turn && turn.meterPublished === true);
  const eligible = [];
  const seen = new Set();
  for (const row of rows) {
    const id = String(row.id);
    if (seen.has(id) || lowValueMove(row, cfg)) continue;
    const type = readTypeOf(row);
    const ok = type === "prices" ? interestScore(row) > 0 : nonPriceEligible(row, floors, meterPublished);
    if (!ok) continue;
    seen.add(id);
    eligible.push(row);
    if (!capOn && eligible.length >= n) break;
  }
  const safeShare = Number.isFinite(capShare) && capShare >= 0 && capShare < 1 ? capShare : 0;
  const ordered = capOn ? orderMixedFeed(eligible, safeShare, n).rows : eligible;
  const history = turn && Array.isArray(turn.history) ? turn.history : null;
  const asOf = turn && turn.asOf ? turn.asOf : "";
  const margin = turn && turn.margin != null ? turn.margin : cfg?.leadMargin;
  const rotated = history ? (capOn ? rotatePreserving(ordered, history, asOf, margin) : rotateLead(ordered, history, asOf, margin)) : ordered;
  const turned = capOn ? spreadTypes(rotated) : rotated;
  return turned.map((row) => String(row.id));
}

function shiftDay(iso, n) {
  const t = Date.parse(`${String(iso || "").slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t)) return "";
  return new Date(t + n * 86400000).toISOString().slice(0, 10);
}

export function leadKey(row) {
  if (row == null) return "";
  if (typeof row === "string") return row;
  return String(row.sku || row.id || "");
}

export function leadMove(read) {
  const m = readMove(read);
  if (m.dollars > 0 && m.pct > 0) return m.dollars * m.pct;
  const pct = Math.abs(Number(read?.changePct) || 0);
  const from = Number(read?.fromPrice);
  const price = Number(read?.price);
  const dollars = from > 0 && price > 0 ? Math.abs(price - from) : 0;
  if (dollars > 0 && pct > 0) return dollars * pct;
  return pct;
}

// How many days in a row this card already led, ending yesterday.
export function leadStreak(history, key, asOf) {
  const id = String(key || "");
  const end = String(asOf || "").slice(0, 10);
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return 0;
  const byDay = new Map();
  for (const row of history || []) {
    const on = String(row?.on || "").slice(0, 10);
    const stored = String(row?.id || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || on >= end || !stored) continue;
    byDay.set(on, stored);
  }
  let n = 0;
  let day = shiftDay(end, -1);
  while (day && byDay.get(day) === id) {
    n += 1;
    day = shiftDay(end, -(n + 1));
  }
  return n;
}

// A card that already led the last 2 days does not lead again, unless its
// move is the biggest by the caller's margin. The margin is never stored here.
export function rotateLead(rows, history, asOf, margin) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (!list.length) return list;
  const key = leadKey(list[0]);
  if (leadStreak(history, key, asOf) < 2) return list;
  const next = list.find((row) => leadKey(row) && leadKey(row) !== key);
  if (!next) return list;
  const gap = Number(margin);
  const topMove = leadMove(list[0]);
  const nextMove = leadMove(next);
  if (gap > 1 && nextMove > 0 && topMove >= nextMove * gap) return list;
  return [next, ...list.filter((row) => row !== next)];
}

export function rememberLeadDay(days, key, asOf) {
  const end = String(asOf || "").slice(0, 10);
  const id = String(key || "");
  const kept = (days || []).filter((row) => row && /^\d{4}-\d{2}-\d{2}$/.test(String(row.on || "")) && row.on !== end && (!/^\d{4}-\d{2}-\d{2}$/.test(end) || row.on < end));
  const cut = /^\d{4}-\d{2}-\d{2}$/.test(end) ? shiftDay(end, -21) : "";
  const recent = cut ? kept.filter((row) => row.on >= cut) : kept;
  if (id && /^\d{4}-\d{2}-\d{2}$/.test(end)) recent.push({ id, on: end });
  recent.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : String(a.id).localeCompare(String(b.id))));
  return recent;
}
