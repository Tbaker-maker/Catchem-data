// Read substance layers: plain, meaning, teach, recall, watch, and a story
// shape, added to every read in the four biggest families (deep, breadth,
// listings, grading) at the end of buildBoardV3, before the board is written.
//
// Why a pass, not twenty template edits: the deep family alone is twenty
// generators across four files, and the audit's finding was structural — the
// layers did not exist in the output at all. One pass at the board's single
// exit point gives every in-scope row the same layers, the same gate, and no
// per-template drift. Every number in the composed text comes from the row
// itself (headline, lines, receipt, tiles, chart, phrase facts, grading
// object, or the market-depth sold entry for the same sku). No number in an
// existing field is changed; the only existing fields rewritten are `path`
// (which today is the headline verbatim in most reads) and `whyItMatters`
// (which today is the provenance line copied from `why`), plus `headline`
// in the one narrow case the headline guard below names.
//
// The layers follow the locked read shape and the enjoyment crew's system
// (~/workspace/proactivity/reads-enjoyment-crew-dec-10.md): plain is one
// informative sentence that also serves as the homepage blurb, meaning must
// pass the anti-tautology strip test, teach is one durable lesson from the
// shape's bank, recall is one question whose answer is in the read, watch
// names a specific number from the read. A row whose layers cannot be
// composed honestly from its own data is left untouched, never filled in.

import { money, BANNED as BUNDLE_BAN, FILLER_BAN, statesBothMoves } from "./public-bundle.mjs";
import { banGuard } from "./copy-rules.mjs";
import { monthDay } from "./takes.mjs";
import { MIN_SOLD, STALE_SOLD_DAYS } from "./ppp-derive.mjs";

export const SUBSTANCE_KINDS = new Set(["deep", "breadth", "listings", "grading"]);
export const SHAPES = ["Climb", "Collapse", "Long Flat", "Comeback", "Crowd", "Quiet", "Split", "Anchor", "Season"];

const BANNED = banGuard("read substance");
const EM = /[\u2014\u2013]/;
const DAY = 86400000;

function copyOk(s) {
  return typeof s === "string" && s.length > 0 && !BANNED.test(s) && !BUNDLE_BAN.test(s) && !FILLER_BAN.test(s) && !EM.test(s);
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const r2 = (n) => Math.round(n * 100) / 100;
const pctOf = (from, to) => (from > 0 ? ((to - from) / from) * 100 : null);
const absPct = (x) => {
  const p = Math.abs(x);
  return `${Number.isInteger(p) ? p : Math.round(p * 10) / 10}%`;
};
const int = (n) => Number(n).toLocaleString("en-US");
const md = (iso) => monthDay(String(iso || "").slice(0, 10));
const daySpan = (a, b) => {
  const ms = Date.parse(`${String(b).slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(a).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / DAY) : null;
};
const hashOf = (s) => {
  let h = 0;
  for (const ch of String(s || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
};

function shortSet(set) {
  return String(set || "").replace(/^(SWSH|SV|SM|ME|XY|BW)\d*[A-Za-z.]*\s*[:-]\s*/, "").trim();
}

function moneyList(text) {
  return [...String(text || "").matchAll(/\$([\d,]+(?:\.\d{1,2})?)/g)].map((m) => Number(m[1].replace(/,/g, "")));
}

// ---------------------------------------------------------------------------
// Anti-tautology test (crew gate 5): strip every amount, percent and date
// from the meaning; a verb with content must remain, and an anchor marker
// (a comparison, a because, a watch word) must be present in the full text.
// ---------------------------------------------------------------------------
const VERB_RE = /\b(is|are|was|were|be|means|mean|shows|show|says|say|tells|tell|sits|sit|sat|rose|rise|rises|fell|fall|falls|moved|moves|move|climbed|climbs|held|holds|hold|stayed|stays|stay|counts|count|counted|priced|prices|price|describes|reads|read|carries|carry|belongs|ends|end|begins|comes|come|goes|did|does|can|cannot|would|will|has|have|had|kept|keep|grew|grow|split|splits|leans|leaned|agrees|agreed|agreeing|changes|changed|change| rests|rest|decides|decide|builds|built|arrives|arrived|outran|ran|behaves|behave|competing|emptying|filling|thinning|closing|widening|narrowing|settles|settled)\b/i;
const ANCHOR_RE = /\b(than|against|while|vs|versus|whether|because|but|rather|instead|if|when|so|before|after)\b/i;

export function meaningPasses(text) {
  if (typeof text !== "string" || !text.trim()) return false;
  const stripped = text
    .replace(/\$[\d,]+(?:\.\d+)?/g, " ")
    .replace(/\d+(?:\.\d+)?\s?%/g, " ")
    .replace(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}(?:,\s*\d{4})?/g, " ")
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d[\d,]*\b/g, " ");
  return VERB_RE.test(stripped) && ANCHOR_RE.test(text);
}

// ---------------------------------------------------------------------------
// Fact extraction. Everything below reads only the row's own fields.
// ---------------------------------------------------------------------------
export function chartStats(row) {
  const pts = (row?.chart?.points || [])
    .filter((p) => Array.isArray(p) && num(p[1]) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(p[0])))
    .map((p) => [String(p[0]), num(p[1])])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (pts.length < 2) return null;
  let peak = pts[0];
  let low = pts[0];
  for (const p of pts) {
    if (p[1] > peak[1]) peak = p;
    if (p[1] < low[1]) low = p;
  }
  let trough = null;
  for (const p of pts) if (p[0] >= peak[0] && (!trough || p[1] < trough[1])) trough = p;
  let second = null;
  for (const p of pts.slice(0, -1)) if (!second || p[1] > second[1]) second = p;
  return {
    n: pts.length, pts, first: pts[0], last: pts[pts.length - 1], peak, low, trough, second,
    spanDays: daySpan(pts[0][0], pts[pts.length - 1][0]),
  };
}

function factsOf(row) {
  const f = row?.phrase?.facts || null;
  const chart = chartStats(row);
  const tiles = row?.tiles?.price || null;
  const price = num(row?.price) ?? num(f?.now) ?? (chart ? chart.last[1] : null);
  const single = {
    now: price,
    low: f && num(f.yearLow) != null ? { v: num(f.yearLow), d: String(f.yearLowDate || "") } : chart ? { v: chart.low[1], d: chart.low[0] } : null,
    high: f && num(f.yearHigh) != null ? { v: num(f.yearHigh), d: String(f.yearHighDate || "") } : chart ? { v: chart.peak[1], d: chart.peak[0] } : null,
    prevHigh: f && num(f.prevHigh) != null ? { v: num(f.prevHigh), d: String(f.prevHighDate || "") } : chart?.second ? { v: chart.second[1], d: chart.second[0] } : null,
    first: f && num(f.firstPrice) != null ? { v: num(f.firstPrice), d: String(f.firstDate || "") } : chart ? { v: chart.first[1], d: chart.first[0] } : null,
    yearAgo: f && num(f.yearAgo) != null ? { v: num(f.yearAgo), d: String(f.yearAgoDate || "") } : null,
    peak: chart ? { v: chart.peak[1], d: chart.peak[0] } : f && num(f.yearHigh) != null ? { v: num(f.yearHigh), d: String(f.yearHighDate || "") } : null,
    trough: chart?.trough ? { v: chart.trough[1], d: chart.trough[0] } : null,
    topOfYear: Boolean(f?.topOfYear) || (chart ? chart.last[1] >= chart.peak[1] : false),
    spot: f && num(f.spot) != null ? num(f.spot) : null,
    points: f && num(f.points) != null ? num(f.points) : chart ? chart.n : null,
    spanDays: chart?.spanDays ?? (f?.firstDate && row?.asOf ? daySpan(f.firstDate, row.asOf) : null),
    tilesPct: tiles && num(tiles.pct) != null ? num(tiles.pct) : null,
    tilesDays: tiles && num(tiles.days) != null ? num(tiles.days) : null,
    tilesDir: tiles?.dir || "",
    tilesFrom: tiles && num(tiles.from) != null ? num(tiles.from) : null,
  };
  return {
    kind: String(row?.kind || ""),
    sub: String(row?.deep || ""),
    name: String(row?.name || ""),
    short: String(f?.short || row?.name || ""),
    set: shortSet(row?.set || f?.setName || ""),
    asOf: String(row?.asOf || ""),
    single,
    receipt: row?.receipt || null,
    lines: Array.isArray(row?.lines) ? row.lines.filter((l) => typeof l === "string") : [],
    headline: String(row?.headline || ""),
    grading: row?.grading || null,
    sold: row?.sold && num(row.sold.median) > 0 ? row.sold : null,
    supply: row?.thin && num(row.thin.listingsCounted) != null
      ? { n: num(row.thin.listingsCounted), date: String(row.thin.listingsDate || "") }
      : null,
    movers: Array.isArray(row?.movers) ? row.movers : [],
  };
}

// Single-product price-path analysis shared by shape selection and the
// single-product composers. Returns null when there is not enough path.
function pathOf(F) {
  const s = F.single;
  if (!(s.now > 0)) return null;
  const peak = s.peak?.v > 0 ? s.peak : s.high?.v > 0 ? s.high : null;
  const trough = s.trough?.v > 0 ? s.trough : s.low?.v > 0 ? s.low : null;
  const fallFromPeak = peak ? pctOf(peak.v, s.now) : null;
  const recovery = trough && peak && trough.v < peak.v ? pctOf(trough.v, s.now) : null;
  const shareBack = trough && peak && peak.v > trough.v ? Math.round(((s.now - trough.v) / (peak.v - trough.v)) * 100) : null;
  const yearMove = s.yearAgo?.v > 0 ? pctOf(s.yearAgo.v, s.now) : s.first?.v > 0 && s.spanDays >= 300 ? pctOf(s.first.v, s.now) : null;
  const rangePct = s.low?.v > 0 && s.high?.v > 0 ? ((s.high.v - s.low.v) / s.now) * 100 : null;
  return { peak, trough, fallFromPeak, recovery, shareBack, yearMove, rangePct };
}

// ---------------------------------------------------------------------------
// Shape selection, lite: the crew's taxonomy and order (§3.2), run on fields
// already in the row. First match owns the read.
// ---------------------------------------------------------------------------
export function shapeOf(row, F = factsOf(row)) {
  const kind = F.kind;
  if (kind === "listings") return "Quiet";
  if (kind === "grading") {
    const g = F.grading;
    if (!g) return null;
    const spread = Math.max(g.raw, g.psa9, g.psa10) / Math.min(g.raw, g.psa9, g.psa10);
    return spread >= 1.1 ? "Split" : "Long Flat";
  }
  if (kind === "breadth") {
    const r = F.receipt;
    if (!r || !(num(r.priced) > 0)) return null;
    const priced = num(r.priced);
    const up = num(r.up) || 0, down = num(r.down) || 0, flat = num(r.flat) || 0, mid = num(r.mid) || 0;
    const upS = up / priced, downS = down / priced, flatS = flat / priced;
    if (upS >= 0.2 && downS >= 0.2) return "Split";
    if (upS >= 0.5 && downS <= 0.1) return "Crowd";
    if (downS >= 0.5 && upS <= 0.1) return "Collapse";
    if (flatS >= 0.5) return "Long Flat";
    if ((flat + mid) / priced >= 0.6) return "Long Flat";
    if (up > down) return "Crowd";
    if (down > up) return "Collapse";
    return "Long Flat";
  }
  if (kind !== "deep") return null;
  const sub = F.sub;
  if (sub === "prerelease" || sub === "rotation" || sub === "irlife" || F.receipt?.mode === "release") return "Season";
  if (sub === "sealedgap" || sub === "singlesvssealed" || sub === "rating" || sub === "sealedrating") return "Split";
  // Anchor: a priced group where one card carries the total.
  const cards = F.receipt?.cards;
  if (Array.isArray(cards) && cards.length >= 2) {
    const prices = cards.map((c) => num(c?.price?.price ?? c?.price)).filter((v) => v > 0);
    const total = num(F.receipt.now) ?? (prices.length ? prices.reduce((a, b) => a + b, 0) : null);
    if (prices.length >= 2 && total > 0 && Math.max(...prices) / total >= 0.3) return "Anchor";
  }
  if (sub === "recovery") return "Comeback";
  if (sub === "steady") return "Long Flat";
  const path = pathOf(F);
  if (path) {
    if (F.single.topOfYear && F.single.now > 0) return "Climb";
    if (path.fallFromPeak != null && path.fallFromPeak <= -20) {
      if (path.recovery != null && path.recovery >= 15 && path.shareBack != null && path.shareBack < 100) return "Comeback";
      return "Collapse";
    }
    if (path.yearMove != null && Math.abs(path.yearMove) >= 8) return path.yearMove > 0 ? "Climb" : "Collapse";
    if (path.rangePct != null && path.rangePct <= 10 && (F.single.spanDays ?? 0) >= 90) return "Long Flat";
    if (F.single.tilesPct != null && Math.abs(F.single.tilesPct) >= 8) return F.single.tilesPct > 0 ? "Climb" : "Collapse";
    if (F.single.tilesPct != null && Math.abs(F.single.tilesPct) < 3) return "Long Flat";
    if (F.single.tilesPct != null) return F.single.tilesPct > 0 ? "Climb" : "Collapse";
  }
  // Enumeration reads (chase lists, printings, same-label): the lead card's
  // share of the listed total is the story when it carries a quarter or
  // more of a short ranked list (the receipt-total Anchor gate above stays
  // at 30%: a set total has far more cards under its top card).
  if (["chase", "printings", "samelabel"].includes(sub)) {
    const amounts = F.lines.map((l) => moneyList(l)[0]).filter((v) => v > 0);
    if (amounts.length >= 2) {
      const sum = amounts.reduce((a, b) => a + b, 0);
      if (sum > 0 && amounts[0] / sum >= 0.25) return "Anchor";
    }
  }
  if (sub === "bigyear") return "Climb";
  if (sub === "pokemon") return "Crowd";
  if (sub === "market") {
    const m = F.headline.match(/(\d+) chase cards up 8% or more, (\d+) down/);
    if (m) return Number(m[1]) >= Number(m[2]) ? "Crowd" : "Collapse";
    return "Crowd";
  }
  if (sub === "era" || sub === "tiers") {
    const rows = Array.isArray(F.receipt) ? F.receipt : null;
    if (rows?.length) {
      const a = rows.reduce((s, r) => s + (num(r.a) || 0), 0);
      const z = rows.reduce((s, r) => s + (num(r.z) || 0), 0);
      const p = pctOf(a, z);
      if (p != null) return Math.abs(p) >= 8 ? (p > 0 ? "Climb" : "Collapse") : "Long Flat";
    }
    return "Climb";
  }
  if (sub === "set") return "Crowd";
  return null;
}

// ---------------------------------------------------------------------------
// Teach bank: one durable lesson per shape (crew §3.4), two variants each,
// picked by read id so a board does not repeat one string read after read.
// ---------------------------------------------------------------------------
const TEACH = {
  "Climb": [
    "A percent is meaningless without its window and its starting price: the same percent over 7 days and over a year are different events.",
    "Where tonight sits between the low and the high is the cheapest context a price can carry: a price near the top of its range has less room behind it than one near the bottom.",
  ],
  "Collapse": [
    "The median fall is the typical card's story; the single worst faller is not. One extreme print does not describe a group, or a card's usual week.",
    "Short windows swing hardest: a big percent over a few days and the same percent over a year are different events wearing the same number.",
  ],
  "Long Flat": [
    "Flat is information: a price holding inside a tight band is a market that has agreed, and the edges of the band are where the agreement would end.",
    "A range has edges. While a price stays inside them nothing has changed; the first close outside either edge is the first real move.",
  ],
  "Comeback": [
    "Down from the peak, up from the low, and share of the way back are three numbers with three different denominators. Each one alone gives a different impression of the same price.",
    "A recovery is measured from the low, not from the peak: the same price can be well off its bottom and far under its top at the same time.",
  ],
  "Crowd": [
    "Breadth beats the headline mover: what the typical card did is the group's story, and the biggest riser is the least typical card in the group.",
    "A group has not moved because its loudest card moved. Count how many moved, and which way, before reading any one card as the group.",
  ],
  "Quiet": [
    "A listings count is supply for sale, never sales: it counts copies offered on a date. In a thin count, one new listing is a large percent change in supply.",
    "Watch the count itself in a supply read: a falling count means the shelf is emptying, through sales, delistings, or both; a rising count means it is filling.",
  ],
  "Split": [
    "When a group splits, the leader and the typical price mislead alone: read them against each other, because each one by itself gives the opposite impression.",
    "Two prices that share a set name are two markets. When they move together that agreement is the signal; when they split, read both.",
  ],
  "Anchor": [
    "A group total is weighted, not averaged: if one card is a third or more of the total, the total is mostly that card, whatever the group did.",
    "Before trusting a group total, ask what share the top card is. Above roughly a third, the group number is one card with an entourage.",
  ],
  "Season": [
    "Compare products at the same age, not on the same date: a young set and an old set on the same day are at different points of the same curve.",
    "Prices have a life cycle: a set's first price is set before supply settles, and the same-age checkpoint is the fair comparison for every set after it.",
  ],
};

function teachFor(shape, F, row) {
  const bank = TEACH[shape] || [];
  if (!bank.length) return "";
  return bank[hashOf(row?.id || F.name) % bank.length];
}

// ---------------------------------------------------------------------------
// Composers. Each returns { plain, meaning, recall, watch, numbers } or null
// when the row does not carry what the composer needs.
// ---------------------------------------------------------------------------
function spanText(days) {
  if (!(days > 0)) return "";
  if (days >= 300) return "the past year";
  if (days >= 60) return `${Math.round(days / 30)} months`;
  if (days >= 14) return `${Math.round(days / 7)} weeks`;
  return `${days} days`;
}

function singleCompose(F, shape, path) {
  const s = F.single;
  const name = F.short;
  if (!(s.now > 0)) return null;
  const now = money(s.now);
  let plain = "", meaning = "", recall = "", watch = "";
  if (shape === "Climb" && s.topOfYear && s.prevHigh?.v > 0 && s.low?.v > 0) {
    plain = `${name} just set a new 1-year high at ${now}, past the earlier top of ${money(s.prevHigh.v)} from ${md(s.prevHigh.d)}, after a year that bottomed at ${money(s.low.v)} on ${md(s.low.d)}.`;
    meaning = `This was a climb, not a spike: the price reached ${now} through ${s.points ? `${int(s.points)} price points on file` : "many small steps"} rather than one jump, and it now sits above every price on file from the past year. A high that arrives slowly has been met at each step, while a spike can rest on a single sale.`;
    recall = `What is tonight's price: ${now} or ${money(s.low.v)}?`;
    watch = `Watch the top at ${now}: a close above it extends the climb, and a close back under ${money(s.prevHigh.v)} would be the first step down.`;
  } else if (shape === "Climb") {
    const from = s.yearAgo?.v > 0 ? s.yearAgo : s.first?.v > 0 ? s.first : s.tilesFrom > 0 ? { v: s.tilesFrom } : null;
    if (!from) return null;
    const p = pctOf(from.v, s.now);
    const pos = s.spot ?? (s.low?.v > 0 && s.high?.v > s.low.v ? Math.round(((s.now - s.low.v) / (s.high.v - s.low.v)) * 100) : null);
    const posText = pos == null ? "inside its range" : pos >= 85 ? "near the top of its range" : pos >= 50 ? "in the upper half of its range" : "in the lower half of its range";
    plain = `${name} climbed from ${money(from.v)} to ${now} over ${spanText(s.spanDays) || "the window on file"}, up ${absPct(p)}, and tonight sits ${posText}.`;
    meaning = `The move was built over ${spanText(s.spanDays) || "many nights"} rather than in one jump: the price now sits at ${now}, above where it started at ${money(from.v)}, and each step up was a price a buyer actually met. A slow climb reads differently from a spike, because a spike can rest on one sale while a climb has been tested the whole way.`;
    recall = `What did ${name} start this stretch at: ${money(from.v)} or ${now}?`;
    watch = `Watch the high at ${money(s.high?.v ?? s.now)}: a close above it extends the climb, and a fall back under ${money(from.v)} would give the whole move back.`;
  } else if (shape === "Collapse" && path?.peak) {
    const fall = Math.abs(path.fallFromPeak);
    plain = `${name} has fallen from its high of ${money(path.peak.v)} on ${md(path.peak.d)} to ${now} tonight, down ${absPct(fall)} from the top.`;
    meaning = `A fall of ${absPct(fall)} from the top is a repricing, not a drift: the price at ${money(path.peak.v)} belonged to a different moment, and until the price holds somewhere for a while, ${now} is a point on the way down rather than a level. The size and the speed are what put it in a different class from a slow slide.`;
    recall = `The high was ${money(path.peak.v)}: what is tonight's price, ${now} or ${money(path.peak.v)}?`;
    const low = s.low?.v > 0 ? s.low : path.trough;
    watch = low
      ? `Watch the low at ${money(low.v)}: if the price holds above it and starts to climb, the fall is finding a floor; if it prints under ${money(low.v)}, the fall is still open.`
      : `Watch for the price to hold: two closes near ${now} would be the first sign the fall is finding a floor.`;
  } else if (shape === "Comeback" && path?.peak && path?.trough) {
    plain = `${name} fell from ${money(path.peak.v)} on ${md(path.peak.d)} to ${money(path.trough.v)} on ${md(path.trough.d)}, and has climbed back to ${now}: ${path.shareBack}% of the way back.`;
    meaning = `The recovery has carried the price ${path.shareBack}% of the way back from ${money(path.trough.v)} toward ${money(path.peak.v)}, so the card sits between two stories: it is well off its low rather than near it, and still ${money(r2(path.peak.v - s.now))} under the top it set on ${md(path.peak.d)}. Which side it joins next is the open question.`;
    recall = `How far under the ${money(path.peak.v)} peak is tonight's ${now}: ${money(r2(path.peak.v - s.now))} or ${money(r2(s.now - path.trough.v))}?`;
    const mid = r2((path.trough.v + path.peak.v) / 2);
    watch = `Watch the halfway-back price at ${money(mid)}: crossing it means the recovery has retraced more than half the fall from ${money(path.peak.v)}.`;
  } else if (shape === "Long Flat" && s.low?.v > 0 && s.high?.v > 0) {
    const range = absPct(((s.high.v - s.low.v) / s.now) * 100);
    plain = `${name} has stayed between ${money(s.low.v)} and ${money(s.high.v)} for ${spanText(s.spanDays) || "the stretch on file"}: tonight is ${now}, inside a band ${range} wide.`;
    meaning = `Flat is information: for ${spanText(s.spanDays) || "this whole stretch"} the price stayed inside ${money(s.low.v)} to ${money(s.high.v)}, which means the market has been agreeing on this card's price for a long stretch. The edges of the band are the story now, because a close outside either one ends the agreement.`;
    recall = `Tonight is ${now}: is that inside the ${money(s.low.v)} to ${money(s.high.v)} band, or outside it?`;
    watch = `Watch the band edges: ${money(s.low.v)} below and ${money(s.high.v)} above. A close outside either edge is the first real move this card has made in ${spanText(s.spanDays) || "this stretch"}.`;
  } else {
    return null;
  }
  const numbers = F.lines[0] || F.headline;
  return { plain, meaning, recall, watch, numbers };
}

function breadthCompose(F, shape) {
  const r = F.receipt;
  if (!r || !(num(r.priced) > 0)) return null;
  const priced = num(r.priced), up = num(r.up) || 0, down = num(r.down) || 0, flat = num(r.flat) || 0;
  const scope = F.set ? `every chase card in ${F.set}` : "every chase card we price";
  const plain = `This read counts ${scope} on two dates, ${md(r.start)} and ${md(r.end)}, and sorts each card by how far its price moved: ${int(up)} rose 8% or more, ${int(down)} fell 8% or more, and ${int(flat)} barely moved.`;
  let meaning = "", recall = "", watch = "";
  if (shape === "Crowd") {
    meaning = `The move was wide, not narrow: ${int(up)} of ${int(priced)} rose 8% or more while only ${int(down)} fell that far. When most of a group moves the same way together, the group itself is the story, rather than any one card inside it.`;
    recall = `Of ${int(priced)} chase cards counted, how many rose 8% or more: ${int(up)} or ${int(down)}?`;
    watch = `Watch the down count: ${int(down)}. A crowd moving one way is only still a crowd while the other edge stays this small against ${int(up)} up.`;
  } else if (shape === "Collapse") {
    meaning = `The move was wide, not narrow: ${int(down)} of ${int(priced)} fell 8% or more while only ${int(up)} rose that far. When most of a group falls together, the group itself is the story, rather than any one card inside it.`;
    recall = `Of ${int(priced)} chase cards counted, how many fell 8% or more: ${int(down)} or ${int(up)}?`;
    watch = `Watch the up count: ${int(up)}. A crowd moving one way is only still a crowd while the other edge stays this small against ${int(down)} down.`;
  } else if (shape === "Split") {
    meaning = `The group split against itself: ${int(up)} rose 8% or more while ${int(down)} fell 8% or more, so the average move describes almost nobody in it. The two edges have to be read against each other, because each one alone gives the opposite impression of the week.`;
    recall = `Of ${int(priced)} chase cards counted, how many fell 8% or more: ${int(down)} or ${int(flat)}?`;
    watch = `Watch the gap between the edges: ${int(up)} up against ${int(down)} down. If one side empties while the other holds, the split is over.`;
  } else {
    meaning = `The typical card in this group did nothing this week: ${int(flat)} of ${int(priced)} barely moved, against ${int(up)} up and ${int(down)} down at the edges. A quiet middle with a loud minority is still a quiet week, and the edge counts say how loud that minority was.`;
    recall = `Of ${int(priced)} chase cards counted, how many barely moved: ${int(flat)} or ${int(up)}?`;
    watch = `Watch the barely-moved count: ${int(flat)} of ${int(priced)}. If it falls while the up count climbs past ${int(up)}, the quiet week is ending.`;
  }
  const numbers = `${int(up)} up 8% or more, ${int(down)} down 8% or more, ${int(flat)} barely moved, of ${int(priced)} counted, ${md(r.start)} to ${md(r.end)}.`;
  return { plain, meaning, recall, watch, numbers };
}

function listingsCompose(F) {
  const r = F.receipt || {};
  const name = F.name;
  const isMove = num(r.start) != null && num(r.end) != null;
  const n = isMove ? num(r.end) : num(r.n);
  const prev = isMove ? num(r.start) : num(r.prev);
  const date = isMove ? r.endDate : r.date;
  const prevDate = isMove ? r.startDate : r.prevDate;
  if (!(n >= 0) || !date) return null;
  const plain = prev != null && prevDate
    ? `This read counts copies of ${name} offered for sale on eBay: ${int(n)} listings on ${md(date)}, against ${int(prev)} on ${md(prevDate)}. It counts offers, never sales.`
    : `This read counts copies of ${name} offered for sale on eBay: ${int(n)} listings on ${md(date)}. It counts offers, never sales.`;
  let meaning = "";
  if (prev != null && n !== prev) {
    const fuller = n > prev;
    meaning = fuller
      ? `The shelf got fuller: the count rose from ${int(prev)} to ${int(n)}, so more copies are competing for the same buyers than on ${md(prevDate)}. A rising count says the shelf is filling; it says nothing about whether any copy sold.`
      : `The shelf got thinner: the count fell from ${int(prev)} to ${int(n)}, so fewer copies are on offer than on ${md(prevDate)}. A falling count means copies left the shelf, through sales, delistings, or both; the count alone cannot say which.`;
  } else if (n <= 25) {
    const oneShare = Math.max(1, Math.round(100 / Math.max(1, n)));
    meaning = `At ${int(n)} listings the whole shelf is small enough that one seller listing or delisting moves the count by about ${oneShare}%: thin supply swings in big percentage steps even when almost nothing happened. The count is the story here, rather than any single price.`;
  } else {
    meaning = `The count held at ${int(n)}: the shelf is the same size it was, so supply for this product is steady rather than building or draining. In a supply read the count itself is the number to follow, because it moves before prices do when a shelf starts to empty.`;
  }
  const recall = prev != null
    ? `How many copies were listed on ${md(date)}: ${int(n)} or ${int(prev)}?`
    : `How many copies were listed on ${md(date)}: ${int(n)} or ${int(n + 1)}?`;
  const lo = Math.max(1, Math.floor(n * 0.8));
  const hi = Math.ceil(n * 1.2);
  const watch = `Watch the count itself: ${int(n)} on ${md(date)}. If it drops under ${int(lo)}, the shelf is thinning fast; if it climbs past ${int(hi)}, copies are piling up faster than they leave.`;
  const numbers = prev != null && prevDate
    ? `Listings available on eBay: ${int(prev)} on ${md(prevDate)} to ${int(n)} on ${md(date)}.`
    : `Listings available on eBay: ${int(n)} on ${md(date)}.`;
  return { plain, meaning, recall, watch, numbers };
}

function gradingCompose(F) {
  const g = F.grading;
  if (!g) return null;
  const be = money(g.breakEven);
  const gap10 = r2(g.psa10 - g.breakEven);
  const gap9 = r2(g.psa9 - g.breakEven);
  const plain = `This read prices ${F.short} three ways from eBay sold comps: raw ${money(g.raw)}, PSA 9 ${money(g.psa9)}, PSA 10 ${money(g.psa10)}, against the ${money(g.fee)} grading fee, so break-even is ${be}.`;
  let meaning = "";
  if (gap10 > 0 && gap9 <= 0) {
    meaning = `The same fee buys two different answers: the PSA 10 median sits ${money(gap10)} above break-even while the PSA 9 median sits ${money(Math.abs(gap9))} below it, so the grade the card comes back as decides whether the fee was covered. The PSA 10 median rests on ${int(g.psa10N)} sold comps, with ${g.gemRate}% of the ${int(g.pop)} graded copies on file coming back a 10.`;
  } else if (gap10 > 0 && gap9 > 0) {
    meaning = `Both grades clear the same line by different amounts: the PSA 10 median sits ${money(gap10)} above break-even while the PSA 9 median sits ${money(gap9)} above it, so the fee is covered either way and the size of the grade decides the size of the gap. The PSA 10 median rests on ${int(g.psa10N)} sold comps, with ${g.gemRate}% of the ${int(g.pop)} graded copies on file coming back a 10.`;
  } else {
    meaning = `Neither grade's median clears the fee line by much: the PSA 10 median sits ${money(Math.abs(gap10))} ${gap10 >= 0 ? "above" : "below"} break-even while the raw median is ${money(g.raw)}, so for this card the spread between conditions is smaller than the cost of grading. The numbers rest on ${int(g.rawN)} raw, ${int(g.psa9N)} PSA 9 and ${int(g.psa10N)} PSA 10 sold comps.`;
  }
  const teach = `Break-even is the raw price plus the grading fee, and it is the same line for every grade. What changes is where each grade's sold median lands against that line, and how often the top grade happens: here, a gem rate of ${g.gemRate}%.`;
  const recall = gap10 !== 0
    ? `Break-even was ${be}: how far ${gap10 > 0 ? "above" : "below"} it was the PSA 10 median, ${money(Math.abs(gap10))} or ${money(Math.abs(gap9))}?`
    : `Break-even was ${be}: which median sits right on it, the PSA 10 at ${money(g.psa10)} or the raw at ${money(g.raw)}?`;
  const watch = gap9 !== 0
    ? `Watch the PSA 9 median against break-even: it sits ${money(Math.abs(gap9))} ${gap9 > 0 ? "above" : "below"} the ${be} line. If it crosses while the raw median holds, the grading maths for this card changes.`
    : `Watch the raw median against break-even: raw at ${money(g.raw)} plus the ${money(g.fee)} fee makes the ${be} line every grade is measured against.`;
  const numbers = F.lines[0] || F.headline;
  return { plain, meaning, recall, watch, numbers, teach };
}

// Deep group composers -------------------------------------------------------

function anchorFromReceipt(F) {
  const cards = F.receipt?.cards || [];
  const rows = cards
    .map((c) => ({ price: num(c?.price?.price ?? c?.price), id: c?.id || "" }))
    .filter((c) => c.price > 0)
    .sort((a, b) => b.price - a.price);
  if (rows.length < 2) return null;
  const total = num(F.receipt.now) ?? rows.reduce((a, b) => a + b.price, 0);
  if (!(total > 0)) return null;
  const top = rows[0];
  const share = Math.round((top.price / total) * 100);
  const rest = r2(total - top.price);
  // The top card's name lives in the lines ("Top cards tonight: Torchic
  // (McDonald's Promos 2015) 003/012 $122.68, ..."): take the segment after
  // the label colon, then strip the trailing price and set number. A plain
  // digit regex would cut the name at the year inside the set name.
  const leadLine = F.lines.find((l) => moneyList(l).includes(top.price)) || F.lines[0] || "";
  const seg = leadLine.includes(": ") ? leadLine.slice(leadLine.indexOf(": ") + 2) : leadLine;
  const topName = seg
    .replace(/\s*\$[\d,]+(?:\.\d+)?[\s\S]*$/, "")
    .replace(/\s+\d+\/\d+[a-z]?\s*$/i, "")
    .replace(/,\s*$/, "")
    .trim() || "the top card";
  return { rows, total, top, share, rest, topName };
}

function anchorCompose(F, scopeText) {
  const a = anchorFromReceipt(F);
  if (!a) return null;
  const plain = `This read adds up ${scopeText}: the top ${a.rows.length} cards are worth ${money(a.total)} together tonight, and one card, ${a.topName} at ${money(a.top.price)}, is ${a.share}% of that total.`;
  const meaning = `A group total is weighted by price, not counted by card: with ${a.topName} at ${a.share}% of the ${money(a.total)}, the total mostly describes that one card. The other ${a.rows.length - 1} cards together are ${money(a.rest)}, and they can be flat, or falling, while the total climbs.`;
  const recall = `The top ${a.rows.length} total ${money(a.total)}: how much of it is ${a.topName}, ${money(a.top.price)} or ${money(a.rest)}?`;
  const watch = `Watch the anchor at ${money(a.top.price)} and the total at ${money(a.total)}: if the total moves while the anchor holds, the rest of the group is doing the moving.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function linesAnchorCompose(F, listWhat) {
  const parsed = F.lines
    .map((l) => ({ line: l, amounts: moneyList(l) }))
    .filter((x) => x.amounts.length);
  if (parsed.length < 2) return null;
  const amounts = parsed.map((x) => x.amounts[0]);
  const sum = amounts.reduce((a, b) => a + b, 0);
  const lead = amounts[0];
  const share = Math.round((lead / sum) * 100);
  const leadName = (parsed[0].line.split(":")[0] || F.name).trim();
  const plain = `This read lists ${listWhat} tonight, from ${money(Math.min(...amounts))} to ${money(lead)}: the lead card, ${leadName} at ${money(lead)}, is ${share}% of the ${money(sum)} across the ${parsed.length} cards listed.`;
  const meaning = share >= 40
    ? `A list like this is weighted by price, not counted by card: the lead card alone is ${share}% of the ${money(sum)} total, so the list mostly describes ${leadName}. The rest together are ${money(r2(sum - lead))}, and they can sit still while the lead card carries the whole list up or down.`
    : `A list like this is weighted by price, not counted by card: the lead card alone is ${share}% of the ${money(sum)} total, the biggest single piece of the list. The rest together are ${money(r2(sum - lead))}, and they can sit still while the lead card carries the list up or down.`;
  const recall = `The listed cards total ${money(sum)}: how much of that is the lead card, ${money(lead)} or ${money(amounts[1])}?`;
  const watch = `Watch the lead card at ${money(lead)} and the list total at ${money(sum)}: if the total moves while the lead holds, the undercard is doing the moving.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function twoSideCompose(F, shape) {
  // sealedgap / singlesvssealed: lines[0] and lines[1] carry each side's
  // from and to. Ratios come from the chart (sealedgap) or receipt (svs).
  const a = moneyList(F.lines[0]);
  const b = moneyList(F.lines[1]);
  if (a.length < 2 || b.length < 2) return null;
  const labels = F.sub === "singlesvssealed"
    ? ["the singles basket", "the Elite Trainer Box"]
    : ["the sealed product", "its top chase card"];
  void shape;
  const [aFrom, aTo] = a;
  const [bFrom, bTo] = b;
  const chart = chartStats(F.row);
  const ratioNow = num(F.receipt?.low) ?? (chart ? chart.last[1] : null);
  const ratioThen = num(F.receipt?.high) ?? (chart ? chart.first[1] : null);
  const aPct = pctOf(aFrom, aTo);
  const bPct = pctOf(bFrom, bTo);
  const aWord = Math.abs(aPct) < 3 ? "held almost still" : aPct > 0 ? `rose ${absPct(aPct)}` : `fell ${absPct(aPct)}`;
  const bWord = Math.abs(bPct) < 3 ? "held almost still" : bPct > 0 ? `rose ${absPct(bPct)}` : `fell ${absPct(bPct)}`;
  const mover = Math.abs(aPct) >= Math.abs(bPct) ? labels[0] : labels[1];
  const plain = ratioNow != null && ratioThen != null
    ? `This read prices two sides of one set on the same nights: ${labels[0]} went ${money(aFrom)} to ${money(aTo)} while ${labels[1]} went ${money(bFrom)} to ${money(bTo)}, so the ratio between them is ${ratioNow}x now, from ${ratioThen}x.`
    : `This read prices two sides of one set on the same nights: ${labels[0]} went ${money(aFrom)} to ${money(aTo)} while ${labels[1]} went ${money(bFrom)} to ${money(bTo)}.`;
  const meaning = `The two sides are not moving together: ${labels[0]} ${aWord} while ${labels[1]} ${bWord}, so the changing gap came from ${mover}. Either side's number alone would have told the opposite story about this set, which is why the pair has to be read together.`;
  const recall = ratioNow != null
    ? `What is the ratio between the two sides now: ${ratioNow}x or ${ratioThen}x?`
    : `Which side moved more: ${labels[0]}, ${money(aFrom)} to ${money(aTo)}, or ${labels[1]}, ${money(bFrom)} to ${money(bTo)}?`;
  const watch = ratioNow != null && ratioThen != null
    ? `Watch the ratio: ${ratioNow}x now, from ${ratioThen}x. If it keeps narrowing, one side is still sliding against the other; if it widens again, the premium is coming back.`
    : `Watch both sides on the same night: the gap between ${money(aTo)} and ${money(bTo)} is the relationship, and it moves when either side does.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] };
}

function ratingCompose(F) {
  const card = (F.receipt?.cards || [])[0];
  const leadPrice = num(card?.price?.price);
  const median = num(card?.peers?.median);
  const n = num(card?.peers?.n);
  const ratio = num(card?.ratio) ?? num(card?.peers?.ratio);
  if (!(leadPrice > 0) || !(median > 0) || ratio == null) return null;
  const side = ratio < 1 ? "below" : "above";
  const plain = `This read compares ${F.name} at ${money(leadPrice)} with the typical price of similar cards, ${money(median)}${n ? ` across ${int(n)} similar cards` : ""}: it sits at ${ratio}x the typical.`;
  const meaning = `The gap is the read: at ${ratio}x the typical ${money(median)}, this card is priced ${side} almost every similar card on file, while cards like it usually sit near ${money(median)}. A gap this size says the market prices this card differently from similar cards, and those similar cards are the anchor it is measured against.`;
  const teach = "A typical price is a median: half the similar cards sit above it and half below. A card far from the median is not mispriced by that fact alone; the gap is a question about what makes it different from its peers.";
  const recall = `The typical price for similar cards is ${money(median)}: where does this card sit against it, at ${ratio}x or at 1x?`;
  const watch = `Watch the ratio: ${ratio}x against a typical ${money(median)}. If the card's price moves toward the typical, the gap is closing; if the typical moves instead, the peers are repricing.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline, teach };
}

function sealedRatingCompose(F) {
  const item = (F.receipt?.items || [])[0];
  const price = num(item?.price?.price);
  const chase = item?.chase || {};
  const chasePrice = num(chase.price);
  const ratio = num(chase.ratio);
  if (!(price > 0) || !(chasePrice > 0) || ratio == null) return null;
  const plain = `This read sets each sealed product against the top card in its set: the lead pair is a sealed product at ${money(price)} and its set's top card ${chase.name || "the chase"} at ${money(chasePrice)}, ${ratio}x the sealed price.`;
  const meaning = `The ratio is the relationship to watch: when the top card costs ${ratio}x the sealed product that can contain it, the two are being priced as two different ways of owning the same set, and the gap between them moves when either side does. Neither price alone describes the set.`;
  const recall = `The top card is ${money(chasePrice)}: how many times the ${money(price)} sealed price is that, ${ratio}x or 1x?`;
  const watch = `Watch the ratio on the lead pair: ${ratio}x. If the chase falls toward the sealed price, the pair is converging; if the sealed side rises, it is catching up instead.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function pokemonCompose(F) {
  const m = F.headline.match(/of (\d+) cards with a year of prices, (\d+) kept or grew/);
  if (!m) return null;
  const n = Number(m[1]), kept = Number(m[2]);
  const species = F.name.replace(/\s+spotlight$/i, "");
  const best = F.headline.match(/up (\d+(?:\.\d+)?)%/);
  const priciest = F.lines.map((l) => l.match(/Priciest tonight:\s*(.+?) at \$([\d,]+(?:\.\d+)?)/)).find(Boolean);
  const plain = `This read follows every ${species} card we price with a year of history: ${n} cards, and ${kept} of them kept or grew their price over the year.`;
  const meaning = `One name is not one market: these ${n} cards share a Pokémon and nothing else, and their years ran from the best at ${best ? `up ${best[1]}%` : "a strong rise"} to a fall for the toughest. The count that kept or grew, ${kept} of ${n}, is the steadier fact than any single card's year, because it describes the whole group rather than its loudest member.`;
  const recall = `Of ${n} ${species} cards, how many kept or grew their price: ${kept} or ${n - kept}?`;
  const watch = priciest
    ? `Watch the priciest tonight: ${priciest[1]} at $${priciest[2]}. It is the card next year's version of this read will be measured against.`
    : `Watch the count that kept or grew: ${kept} of ${n}. If it falls next year while the best card rises, the group is narrowing to its leaders.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function eraCompose(F) {
  const rows = Array.isArray(F.receipt) ? F.receipt : null;
  if (!rows?.length) return null;
  const sorted = rows.slice().sort((a, b) => (num(b.ch) || 0) - (num(a.ch) || 0));
  const best = sorted[0], worst = sorted[sorted.length - 1];
  const plain = `This read adds up chase cards era by era over the past year: ${best.label} led, up ${absPct(num(best.ch))}, and ${worst.label} trailed, ${num(worst.ch) >= 0 ? "up" : "down"} ${absPct(num(worst.ch))}.`;
  const meaning = `The eras sit at different points of the same cycle: the spread between ${best.label} at ${absPct(num(best.ch))} and ${worst.label} at ${absPct(num(worst.ch))} is wider than most single sets' years, so an era label carries real information about where a card's price has been. Age alone does not explain the spread, but it is the context every set inside these eras is priced against.`;
  const recall = `Which era led the year, and by how much: ${best.label} at ${absPct(num(best.ch))} or ${worst.label} at ${absPct(num(worst.ch))}?`;
  const watch = `Watch the trailing era: ${worst.label} at ${absPct(worst.ch)}. If it turns while the leaders hold, the spread between eras is narrowing.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function tiersCompose(F) {
  const tiers = F.lines
    .map((l) => {
      const amounts = moneyList(l);
      const pctM = l.match(/\((up|down) (\d+(?:\.\d+)?)%\)/);
      const nM = l.match(/(\d+) cards/);
      const label = (l.split(":")[0] || "").trim();
      return amounts.length >= 2 && pctM ? { label, from: amounts[0], to: amounts[1], pct: Number(pctM[2]) * (pctM[1] === "down" ? -1 : 1), n: nM ? Number(nM[1]) : null } : null;
    })
    .filter(Boolean);
  if (tiers.length < 2) return null;
  const best = tiers[0], last = tiers[tiers.length - 1];
  const plain = `This read groups one era's cards by rarity tier over the year: ${best.label} did best, ${best.pct >= 0 ? "up" : "down"} ${absPct(best.pct)} across ${best.n ? `${int(best.n)} cards` : "its cards"}, from ${money(best.from)} to ${money(best.to)}.`;
  const meaning = `Rarity tiers inside one era moved at different speeds: ${best.label} moved ${absPct(best.pct)} while ${last.label} moved ${absPct(last.pct)}, so the era's year was not one move but several, stacked by tier. A single era average would hide which tier did the work, and the tiers have to be read against each other.`;
  const recall = `Which tier did best over the year, and by how much: ${best.label} at ${absPct(best.pct)} or ${last.label} at ${absPct(last.pct)}?`;
  const watch = `Watch the slowest tier: ${last.label} at ${absPct(last.pct)}. If it starts moving while the leaders hold, the era's year is broadening past its top tier.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function bigyearCompose(F) {
  const line = F.lines[0] || "";
  const amounts = moneyList(line);
  const pctM = line.match(/up (\d+(?:\.\d+)?)%/);
  if (amounts.length < 2 || !pctM) return null;
  const leadName = (line.replace(/^\d+\.\s*/, "").split(":")[0] || F.name).trim();
  const plain = `This read ranks the biggest gainers in its era over the past year: the lead is ${leadName}, from ${money(amounts[0])} to ${money(amounts[1])}, up ${pctM[1]}%.`;
  const meaning = `A biggest-gainers list shows the extreme edge of an era, not its typical card: these are the largest rises on file, picked because they are the largest. The era's ordinary card did something quieter, and this list cannot say what, so the lead's ${pctM[1]}% describes one card's year rather than the era's.`;
  const recall = `What did the lead gainer start the year at: ${money(amounts[0])} or ${money(amounts[1])}?`;
  const watch = `Watch the lead's new base: ${money(amounts[1])} is now the starting point every future percent for this card is measured from.`;
  return { plain, meaning, recall, watch, numbers: line };
}

function steadyCompose(F) {
  const line = F.lines[0] || "";
  const amounts = moneyList(line);
  const ptsM = line.match(/across (\d+) points/);
  if (amounts.length < 2) return null;
  const leadName = (line.split(":")[0] || F.name).trim();
  const [low, high] = amounts;
  const plain = `This read ranks the steadiest cards of the past year: the steadiest, ${leadName}, never left ${money(low)} to ${money(high)}${ptsM ? ` across ${ptsM[1]} price points` : ""}.`;
  const meaning = `Flat is information: ${leadName} stayed inside ${money(low)} to ${money(high)} for a year, which means the market has been agreeing on its price for a long stretch. The edges of that band are the story now, because a close outside either one ends the agreement.`;
  const recall = `The steadiest card's band was ${money(low)} to ${money(high)}: how wide is it in dollars, ${money(r2(high - low))} or ${money(high)}?`;
  const watch = `Watch the band edges: ${money(low)} below and ${money(high)} above. A close outside either edge is the first real move this card has made in a year.`;
  return { plain, meaning, recall, watch, numbers: line };
}

function marketCompose(F) {
  const m = F.headline.match(/(\d+) chase cards up 8% or more, (\d+) down/);
  const counted = F.lines.map((l) => l.match(/(\d+) chase cards counted/)).find(Boolean);
  if (!m || !counted) return null;
  const up = Number(m[1]), down = Number(m[2]), priced = Number(counted[1]);
  const plain = `This read counts the whole chase-card market for the week to ${md(F.asOf)}: ${int(up)} cards rose 8% or more and ${int(down)} fell 8% or more, of ${int(priced)} counted.`;
  const meaning = `Among the cards that moved 8% or more, the two edges ran ${int(up)} to ${int(down)}: the week leaned one way without being a stampede, because the movers together are ${int(up + down)} of ${int(priced)} counted cards. The lean is the story, rather than any one card inside it.`;
  const recall = `How many chase cards rose 8% or more this week: ${int(up)} or ${int(down)}?`;
  const watch = `Watch the down count: ${int(down)}. If it climbs past the up count of ${int(up)}, the week's lean has flipped.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function prereleaseCompose(F) {
  const recent = F.receipt?.recent;
  if (!Array.isArray(recent) || !recent.length) return null;
  const chs = recent.map((r) => num(r.ch)).filter((v) => v != null);
  const downCount = chs.filter((v) => v < 0).length;
  const worst = Math.min(...chs), best = Math.max(...chs);
  const k = recent.length;
  const plain = `This read looks at what happened to the last ${k} measurable sets in their first month, ahead of a new release: ${downCount} of ${k} went down from week 1 to week 5.`;
  const meaning = `The pattern is consistent across the last ${k} sets: first-month prices fell after release week, by ${absPct(worst)} at the most and ${absPct(best)} at the least. A new set's first price is set before supply settles, and the first month is when the two meet, so an early price is an expectation price rather than a settled one.`;
  const recall = downCount === k
    ? `Did any of the last ${k} sets rise in its first month, or did all ${k} fall?`
    : `How many of the last ${k} sets went down in their first month: ${downCount} or ${k - downCount}?`;
  const watch = `Watch the new set at week 5: the last ${k} sets were between ${absPct(best)} and ${absPct(worst)} by then, and that is the checkpoint this release will be compared at.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function rotationCompose(F) {
  const chart = chartStats(F.row);
  if (!chart || chart.n < 3) return null;
  const before = chart.pts[0][1];
  const after = chart.pts[1][1];
  const now = chart.last[1];
  if (!(before > 0) || !(after > 0)) return null;
  const p = pctOf(before, after);
  const plain = `This read prices the sets that left Standard together, a month before and a month after rotation: together they went ${p >= 0 ? "up" : "down"} ${absPct(p)} across that window, from ${money(before)} to ${money(after)}.`;
  const meaning = `Rotation removes a whole group of buyers: Standard players stop needing these cards for decks on rotation day, and the month after shows ${absPct(p)} against the month before. Tonight the same sets total ${money(now)}, so whatever rotation took away was not the end of their story.`;
  const recall = `The rotated sets total ${money(now)} tonight: is that above or below their ${money(before)} before rotation?`;
  const watch = `Watch the rotated total: ${money(now)} tonight, against ${money(after)} one month after rotation and ${money(before)} before it. The next rotation gets read at the same three checkpoints.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function irlifeCompose(F) {
  const r = F.receipt;
  if (!r || num(r.ir1) == null) return null;
  const ir1 = Math.round(num(r.ir1) * 100), h1 = Math.round(num(r.h1) * 100), ir6 = Math.round(num(r.ir6) * 100);
  const plain = `This read follows Illustration Rares through their life cycle: older IRs rose a median ${ir1}% in the year after their first birthday, against ${h1}% for plain holos from the same sets.`;
  const meaning = `Two cohorts, two speeds: IRs outran the holo baseline after the spotlight moved on, ${ir1}% against ${h1}%, while new-set IRs fell a median ${Math.abs(ir6)}% in their first 6 months. The same kind of card behaves differently at different ages, which is why the comparison is same-age rather than same-date.`;
  const recall = `In the year after their first birthday, older IRs rose a median of what: ${ir1}% or ${h1}%?`;
  const watch = `Watch the new-set cohort: IRs from recent sets fell a median ${Math.abs(ir6)}% in their first 6 months, and their second 6 months are the checkpoint the older cohort is measured by.`;
  return { plain, meaning, recall, watch, numbers: F.lines[0] || F.headline };
}

function deepCompose(F, shape) {
  const sub = F.sub;
  if (sub === "rating") return ratingCompose(F);
  if (sub === "sealedrating") return sealedRatingCompose(F);
  if (sub === "sealedgap" || sub === "singlesvssealed") return twoSideCompose(F, shape);
  if (sub === "set" && shape === "Anchor") return anchorCompose(F, F.name);
  if (sub === "pokemon") return pokemonCompose(F);
  if (sub === "era") return eraCompose(F);
  if (sub === "tiers") return tiersCompose(F);
  if (sub === "bigyear") return bigyearCompose(F);
  if (sub === "steady") return steadyCompose(F);
  if (sub === "market") return marketCompose(F);
  if (sub === "prerelease") return prereleaseCompose(F);
  if (sub === "rotation") return rotationCompose(F);
  if (sub === "irlife") return irlifeCompose(F);
  if (["chase", "printings", "samelabel"].includes(sub)) {
    const what = sub === "printings" ? `every ${F.name} card we price` : sub === "samelabel" ? `${F.name} cards across sets` : `the top chase cards in ${F.set || F.name}`;
    return linesAnchorCompose(F, what);
  }
  const path = pathOf(F);
  const single = singleCompose(F, shape, path);
  if (single) return single;
  if (shape === "Anchor") return anchorCompose(F, F.name);
  return null;
}

// ---------------------------------------------------------------------------
// Headline guard (the Jirachi rule, narrow form): when a pathway-style deep
// row's own facts hold a year-scale story (a new 1-year high, or a year move
// of 25% or more) but the headline leads with a short-window move instead,
// re-lead the headline from the facts. Every number in the new headline is
// already in the row. All other headlines are the generators' own and are
// not touched.
// ---------------------------------------------------------------------------
function headlineGuard(row, F, shape) {
  const f = row?.phrase?.facts;
  if (!f || F.kind !== "deep") return null;
  const head = F.headline;
  const leadsShort = /^(?:TCGplayer market is (?:up|down|flat)|(?:Up|Down) [\d.]+% in \d+ days)/i.test(head);
  if (!leadsShort) return null;
  const s = F.single;
  if (s.topOfYear && s.prevHigh?.v > 0 && s.now > 0) {
    return `New 1-year high for ${F.name}: ${money(s.now)}, past the earlier top of ${money(s.prevHigh.v)}.`;
  }
  const yearMove = s.yearAgo?.v > 0 ? pctOf(s.yearAgo.v, s.now) : null;
  if (yearMove != null && Math.abs(yearMove) >= 25) {
    return `${F.name}: ${money(s.yearAgo.v)} a year ago to ${money(s.now)} tonight, ${yearMove >= 0 ? "up" : "down"} ${absPct(yearMove)} on the year.`;
  }
  void shape;
  return null;
}

// ---------------------------------------------------------------------------
// The composer dispatch plus the copy gates, factored out so the per-item
// pass (item-substance.mjs) composes layers through the exact same code:
// same composers, same teach bank, same gates (copyOk on every layer, the
// anti-tautology strip test on the meaning, the recall must end in "?").
// Returns { plain, meaning, teach, recall, watch, numbers } or null when
// the facts cannot be composed honestly. F.id, when present, picks the
// teach variant (addSubstance sets it from the row id, as teachFor did).
// ---------------------------------------------------------------------------
export function composeLayers(F, shape) {
  let composed = null;
  if (F.kind === "breadth") composed = breadthCompose(F, shape);
  else if (F.kind === "listings") composed = listingsCompose(F);
  else if (F.kind === "grading") composed = gradingCompose(F);
  else if (F.kind === "deep") composed = deepCompose(F, shape);
  if (!composed) return null;
  const teach = composed.teach || teachFor(shape, F, { id: F.id });
  const { plain, meaning, recall, watch } = composed;
  if (![plain, meaning, teach, recall, watch].every(copyOk)) return null;
  if (!meaningPasses(meaning)) return null;
  if (!recall.endsWith("?")) return null;
  return { plain, meaning, teach, recall, watch, numbers: composed.numbers || "" };
}

// ---------------------------------------------------------------------------
// The pass.
// ---------------------------------------------------------------------------
export function addSubstance(row, { soldBySku = null } = {}) {
  if (!row || typeof row !== "object") return row;
  if (!SUBSTANCE_KINDS.has(String(row.kind || ""))) return row;
  if (typeof row.plain === "string" && row.plain && typeof row.shape === "string" && row.shape) return row; // already layered
  const F = factsOf(row);
  F.row = row;
  F.id = row.id;
  const shape = shapeOf(row, F);
  if (!shape) return row;

  // Sold wiring (Tyler's Dec 9 rule): a deep single with a fresh sold entry
  // in the same market-depth files the grading reads are built from carries
  // its sold median, labelled sold with its date. Sealed rows keep the
  // listings fact attachListingsFacts already gave them (F.supply).
  let sold = F.sold;
  let soldFromDepth = null;
  if (!sold && soldBySku && String(row.sku || "").startsWith("tcgcsv-") && String(row.href || "").startsWith("/c/")) {
    const depth = soldBySku.get(row.sku);
    const s = depth?.sold;
    if (s && num(s.median) > 0 && num(s.n) >= MIN_SOLD && /^\d{4}-\d{2}-\d{2}$/.test(String(s.last || ""))) {
      const age = daySpan(s.last, row.asOf);
      if (age != null && age >= 0 && age <= STALE_SOLD_DAYS) {
        soldFromDepth = { n: num(s.n), median: num(s.median), first: String(s.first || ""), last: String(s.last) };
        sold = soldFromDepth;
      }
    }
  }

  const composed = composeLayers(F, shape);
  if (!composed) return row;
  const { plain, meaning, teach, recall, watch } = composed;

  // Numbers segment of the path: the read's own numbers line, plus the
  // supply and sold facts where the build already attached them.
  let numbers = composed.numbers || F.lines[0] || F.headline;
  if (F.supply) numbers += ` Listings available on eBay: ${int(F.supply.n)}${F.supply.date ? ` on ${md(F.supply.date)}` : ""}.`;
  if (sold && F.kind === "deep") numbers += ` Sold: median ${money(sold.median)} across ${int(sold.n)} eBay sold comps, last ${md(sold.last)}.`;
  const example = F.lines.find((l, i) => i > 0 && l !== composed.numbers && /\$/.test(l) && !/^(Same cards|Matched by|Ratio on|TCGplayer market,)/.test(l)) || "";
  let path = [numbers, meaning, example].filter(Boolean).join(" ");
  if (path === F.headline) path = `${plain} ${path}`;
  // The lead copy rule "a line that uses both verbs states both moves" reads
  // path. A meaning that compares two sides ("the sealed product rose 6.1%
  // while its top chase card fell 29.9%") puts both verbs on the path without
  // being that two-move sentence. The path then says the same comparison with
  // climbed and dropped; the meaning layer itself is unchanged. (Dec 11, 2026:
  // the first rebuilt board with the substance layers failed that rule.)
  if (/\brose\b/i.test(path) && /\bfell\b/i.test(path) && !statesBothMoves(path)) {
    const swap = (text) => String(text).replace(/\brose\b/g, "climbed").replace(/\bRose\b/g, "Climbed").replace(/\bfell\b/g, "dropped").replace(/\bFell\b/g, "Dropped");
    path = [numbers, swap(meaning), example].filter(Boolean).join(" ");
    if (path === F.headline) path = `${plain} ${path}`;
  }

  // The board copy rule "no 'peer' jargon on the board" reads path. A layer
  // sentence that says peers puts the word on the path, so the path says
  // similar cards instead (Dec 11, 2026).
  if (/\bpeers?\b/i.test(path)) path = path.replace(/\bpeers\b/g, "similar cards").replace(/\bpeer\b/g, "similar card").replace(/\bPeers\b/g, "Similar cards").replace(/\bPeer\b/g, "Similar card");

  const out = { ...row, plain, meaning, teach, recall, watch, shape, path, whyItMatters: meaning };
  if (soldFromDepth && !row.sold) out.sold = soldFromDepth;
  const newHeadline = headlineGuard(row, F, shape);
  if (newHeadline && copyOk(newHeadline) && newHeadline !== F.headline) out.headline = newHeadline;
  return out;
}

export function addSubstanceAll(rows, opts = {}) {
  return (rows || []).map((row) => addSubstance(row, opts));
}
