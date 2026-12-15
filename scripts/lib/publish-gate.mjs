// Publish gate. Runs over every published read before publish (nightly) and in
// PR CI. Each rule names a bug class seen in a reads check. A single bad read
// is dropped with a logged reason; only systemic breakage fails the run.
import { flagLine } from "./copy-rules.mjs";
import { storyUnstable } from "./read-stability.mjs";
import { lowValueMove } from "./feed-rank.mjs";
import { BACK_TO_RECENT_DAYS } from "./history-reads.mjs";
import { addDays } from "./market-meter.mjs";
import { publicBoardKindOk } from "./read-quality.mjs";

export const SHORT_MAX = 35; // same short window cap as the Price tile (#374)
export const VINTAGE_CUTOFF = "2003-06-01";
const DASH = /[\u2014\u2013]/g;
const CATEGORY_NAME = /^(?:Sealed )?Rating:|^(?:Illustration Rares?|Special Illustration Rares?|Ultra Rares?|Hyper Rares?|Booster Box(?:es)?|Elite Trainer Box(?:es)?)$/i;
export const RAW_CODE = /#[A-Z]{1,4}\/[A-Z]{2,}\b|\bare #[A-Za-z0-9/]+ at \$/;
const DUP_NUM = /(\d+\/\d+)\s*#\1\b/;
const CONDITION = /\b(?:NM|Near Mint|LP|Lightly Played|MP|Moderately Played|HP|Heavily Played|DMG|Damaged)\b/;
const COPY_FIELDS = ["name", "headline", "path", "blurb", "why", "whyItMatters", "whatWouldMakeThisWrong"];

export const RULES = [
  ["dash", "Em or en dash in copy (stripped, read kept)"],
  ["title", "Malformed title: category words as the name, a doubled card number, or a dash"],
  ["direction", "Headline direction disagrees with the Price tile or run stage over the same window"],
  ["window", "Price tile window longer than the short window cap"],
  ["fact-date", "Same high or low shown with two different dates"],
  ["stale", "Read dated before the latest nightly data for that product"],
  ["condition", "Condition label on a sealed product"],
  ["listings-zero", "Zero or missing listings counted shown"],
  ["image", "Image URL missing or malformed (field removed so the page falls back)"],
  ["era", "Vintage tag on a set or promo that is not WOTC before 2003-06-01"],
  ["repeat", "Same read as the previous day"],
  ["advice", "Advice wording from the shared copy rules"],
  ["tiles", "Priced card or sealed read with no flip tiles"],
  ["kind", "New read kind stays private"],
  ["pattern-rate", "Pattern line leads with a bare rate under 50%"],
  ["ratio", "Sealed multiple does not match the dated dollar pair, one decimal"],
  ["own-date", "A listings count is not from the read date"],
  ["printing", "Finish tag does not match the priced printing"],
  ["stability", "Card story misses the private point floor or high/low bar"],
  ["back-to", "Back-to target is stale, or the return into the band is not recent"],
  ["name", "Page or card has no display name, or the name is a raw code"],
  ["sold", "Copy says sold or sales without dated sold data on the read"],
  ["empty", "No headline and no path"],
  ["low-value", "Cheap card with a tiny dollar move"],
  ["mixed-stale", "Mixed read pairs a fresh price with stale listings counted"],
  ["change-conflict", "One read shows two different change figures for the same story"],
  ["species-number", "A species count line names a different card printing"],
];

const isSealed = (r) => r.kind === "sealed" || r.readKind === "sealed" || r.readKind === "listings" || r.kind === "listings" || /^\/p\//.test(r.href || "") || (r.sku && !/^tcgcsv-/.test(r.sku) && r.family === "listings");
const headDir = (s) => { const m = /\b(Up|Down|up|down|fell|rose)\b/.exec(String(s || "")); return m ? (/^(up|rose)$/i.test(m[1]) ? "up" : "down") : ""; };
const pricedProduct = (r) => {
  const price = Number(r?.price);
  if (!(price > 0)) return false;
  if (/price being checked/i.test(String(r?.headline || ""))) return false;
  const kind = String(r?.kind || r?.readKind || "");
  return kind === "single" || kind === "sealed" || kind === "listings" || kind === "move" || /^\/(?:c|p)\//.test(String(r?.href || ""));
};
const hasTiles = (chip) => {
  const t = chip?.tiles;
  return !!(t && typeof t === "object" && (t.data || t.price || t.listings));
};

function stripDashes(v) {
  if (typeof v === "string") return v.replace(/\s*[\u2014\u2013]\s*/g, (m) => (/\s/.test(m) ? ": " : "-"));
  if (Array.isArray(v)) return v.map(stripDashes);
  if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[k] = stripDashes(v[k]); return o; }
  return v;
}

const RAW_NAME = /^(?:tcgcsv-\d+|#[A-Za-z0-9/]+|[a-z]{1,8}\d[a-z0-9]*)$/i;
const MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function monthDay(iso) {
  const s = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  return `${MONS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}`;
}
function daySpan(a, b) {
  const left = Date.parse(`${String(a).slice(0, 10)}T00:00:00Z`);
  const right = Date.parse(`${String(b).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
  return Math.round((right - left) / 86400000);
}
const SOLD_WORD = /\b(?:sold|sales)\b/i;
// The one exception to the sold rule: the read itself carries real sold
// data, labelled with its dates. Either a sold stats block (a comp count
// and a last sold date) or a grading block (raw, PSA 9 and PSA 10 medians,
// a source, and a last sold date on every line). Listings counted never
// qualify: a listings receipt is not sold data and does not open this door.
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
export function datedSoldOnRead(r) {
  const s = r?.sold;
  if (s && Number(s.n) > 0 && ISO_DAY.test(String(s.last || s.date || ""))) return true;
  const g = r?.grading;
  if (g && Number(g.raw) > 0 && Number(g.psa9) > 0 && Number(g.psa10) > 0
    && typeof g.source === "string" && g.source.trim() !== ""
    && ISO_DAY.test(String(g.rawLast || "")) && ISO_DAY.test(String(g.psa9Last || "")) && ISO_DAY.test(String(g.psa10Last || ""))) return true;
  return false;
}
function copyBlob(r) {
  return ["headline", "path", "blurb", "why", "whyItMatters", "whatWouldMakeThisWrong"]
    .map((k) => r?.[k])
    .concat(r?.lines || [])
    .filter((s) => typeof s === "string")
    .join("\n");
}
function copyText(r) {
  return [r.headline, r.blurb, r.pattern?.line, ...(r.lines || []), ...(r.variants || [])].filter((s) => typeof s === "string").join("\n");
}
function dollarsIn(line) {
  return [...String(line).matchAll(/\$(\d[\d,]*(?:\.\d+)?)/g)].map((m) => Number(m[1].replace(/,/g, "")));
}
function honestTimes(n) { return n < 1 ? Math.round(n * 100) / 100 : Math.round(n * 10) / 10; }

// A sealed-vs-chase headline that names Nx tonight and Mx on a date must match the dollar lines.
function ratioOff(read) {
  const head = String(read?.headline || "");
  const m = head.match(/costs (\d+(?:\.\d+)?)x\b[\s\S]*?\bfrom (\d+(?:\.\d+)?)x on /);
  if (!m) return false;
  const pairs = (read.lines || []).map(dollarsIn).filter((row) => row.length >= 2);
  if (pairs.length < 2) return false;
  const [sealedStart, sealedEnd] = pairs[0];
  const [cardStart, cardEnd] = pairs[1];
  if (!(sealedStart > 0) || !(sealedEnd > 0) || !(cardStart > 0) || !(cardEnd > 0)) return false;
  const cardSide = /the sealed price/.test(head);
  const now = cardSide ? cardEnd / sealedEnd : sealedEnd / cardEnd;
  const then = cardSide ? cardStart / sealedStart : sealedStart / cardStart;
  return honestTimes(now) !== Number(m[1]) || honestTimes(then) !== Number(m[2]);
}

function storyStats(read) {
  const text = (read.lines || []).filter((s) => typeof s === "string").join("\n");
  const n = text.match(/(\d+) TCGplayer market points/);
  const peak = text.match(/Peak \$([\d,]+\.\d+)/);
  const low = text.match(/Low \$([\d,]+\.\d+)/);
  if (!n || !peak || !low) return null;
  return { points: Number(n[1]), peak: Number(peak[1].replace(/,/g, "")), low: Number(low[1].replace(/,/g, "")) };
}

function vintageOn(read, ctx) {
  if ((read.tags || []).includes("Vintage")) return true;
  const sig = ctx.chips?.[read.id]?.signals || read.signals || [];
  return sig.some((s) => s && s.kind === "era" && s.tag === "Vintage");
}

// A pattern headline whose first sentence is a bare percent under 50, and not an Nx lift.
// Price headlines such as "Down 17%" are not pattern copy, so they stay.
function bareLowPattern(read) {
  const bits = [read?.headline, read?.pattern?.line, ...(read?.lines || [])].filter((s) => typeof s === "string");
  for (const bit of bits) {
    const head = bit.trim();
    if (!head) continue;
    const first = head.split(/[!?]|\.(?:\s|$)/)[0].trim();
    if (/^\d+(?:\.\d+)?x\b/.test(first)) continue;
    const m = first.match(/(\d+(?:\.\d+)?)\s*%/);
    if (!m || !(Number(m[1]) < 50)) continue;
    const kind = String(read.readKind || read.kind || "");
    const patternSentence = /^pattern/i.test(kind) || bit === read?.pattern?.line || /\b(were right|was right|past cases|normally|this pattern)\b/i.test(head);
    // "Master Ball Pattern" is a finish in the card name, not a pattern-rate line.
    if (/\((?:master ball|poke ball) pattern\)/i.test(head) && !patternSentence) continue;
    if (/^pattern/i.test(kind) || /\b(were right|was right|past cases|normally|this pattern|pattern)\b/i.test(head) || bit === read?.pattern?.line) return true;
  }
  return false;
}


// Mixed sealed that still carries a listings date far behind asOf must not publish.
function mixedStale(read, ctx) {
  if (String(read?.readKind || read?.kind || "") !== "mixed") return false;
  if (read?.stale === true) return true;
  const asOf = String(ctx.asOf || read?.asOf || "").slice(0, 10);
  const listingTo = String(read?.receipt?.listingsTo || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOf) && /^\d{4}-\d{2}-\d{2}$/.test(listingTo)) {
    const age = daySpan(listingTo, asOf);
    if (age != null && age > 2) return true;
  }
  // Headline that names an Oct listings half while asOf is much later.
  const blob = `${read?.headline || ""}\n${(read?.lines || []).join("\n")}`;
  const m = blob.match(/Listings counted[^\n]*\bon\s+(\d{4}-\d{2}-\d{2})\s*\./i)
    || blob.match(/Listings counted[^\n]*to\s+\d+\s+on\s+(\d{4}-\d{2}-\d{2})/i);
  if (m && /^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    const age = daySpan(m[1], asOf);
    if (age != null && age > 2) return true;
  }
  return false;
}

// Headline "Down 31% in 31 days" next to a trend line "Down 19.8% from Sep 26" on the same read.
function changeConflict(read) {
  const head = String(read?.headline || "");
  const hm = head.match(/\b(?:Up|Down)\s+(\d+(?:\.\d+)?)%\s+in\s+(\d+)\s+days/i);
  if (!hm) return false;
  const headPct = Number(hm[1]);
  const headDays = Number(hm[2]);
  if (!(headDays >= 14 && headDays <= 45)) return false;
  for (const line of read?.lines || []) {
    const tm = String(line).match(/\b(?:Up|Down)\s+(\d+(?:\.\d+)?)%\s+from\s+[A-Z][a-z]{2}\s+\d{1,2}\s+to\s+[A-Z][a-z]{2}\s+\d{1,2}/);
    if (!tm) continue;
    const linePct = Number(tm[1]);
    if (Math.abs(headPct - linePct) >= 5) return true;
  }
  return false;
}

// "Number 2 of 27 Umbreon 059/131 cards" on a 161/131 read.
function speciesNumberMismatch(read) {
  const own = String(read?.number || read?.receipt?.num || "").trim();
  if (!own) return false;
  for (const line of read?.lines || []) {
    const m = String(line).match(/Number\s+\d+\s+of\s+\d+\s+.+?\s+(\d+\/\d+)\s+cards we price/i);
    if (!m) continue;
    if (m[1] !== own) return true;
  }
  return false;
}

export function checkRead(read, ctx = {}) {
  const flags = [];
  let r = read;
  if (DASH.test(JSON.stringify(r))) { DASH.lastIndex = 0; r = stripDashes(r); flags.push({ rule: "dash", action: "fix" }); }
  DASH.lastIndex = 0;
  const name = String(r.name || "");
  if (CATEGORY_NAME.test(name) || DUP_NUM.test(name)) flags.push({ rule: "title", action: "drop", note: name });
  else if (COPY_FIELDS.concat(["line"]).some((k) => typeof r[k] === "string" && RAW_CODE.test(r[k])) || (r.lines || []).some((l) => RAW_CODE.test(String(l)))) flags.push({ rule: "title", action: "drop", note: "raw card code instead of a name" });
  const chip = ctx.chips?.[r.id];
  const tile = chip?.tiles?.price;
  const hd = headDir(r.headline);
  const rw = Number(r.windowDays) || 0;
  if (tile && !tile.dash) {
    if (Number(tile.days) > Math.max(SHORT_MAX, rw + 3)) flags.push({ rule: "window", action: "drop", note: `${tile.days}D` });
    else if (hd && rw && Number(tile.days) === rw && tile.dir && tile.dir !== "flat" && tile.dir !== hd) flags.push({ rule: "direction", action: "drop", note: `headline ${hd}, tile ${tile.dir}` });
    const st = tile.stage;
    if (st && hd && rw === 7 && st.dir && st.dir !== hd && st.word === "Building") flags.push({ rule: "direction", action: "drop", note: `headline ${hd}, stage ${st.word} ${st.dir}` });
  }
  const between = r.receipt?.between;
  if (between?.date && ctx.facts) {
    const f = ctx.facts(r.id);
    for (const k of ["high", "low"]) {
      const x = f?.range?.[k];
      if (x && Number(x.price) === Number(between.price) && x.date !== between.date) flags.push({ rule: "fact-date", action: "drop", note: `${between.date} vs ${x.date}` });
    }
  }
  if ((r.readKind === "listings" || r.kind === "listings") && ctx.listings) {
    const lc = ctx.listings[r.sku];
    if (lc?.date && r.asOf && r.asOf < lc.date) flags.push({ rule: "stale", action: "drop", note: `${r.asOf} < ${lc.date}` });
  }
  if ((r.readKind === "listings" || r.kind === "listings") && !(Number(r.receipt?.n) > 0)) flags.push({ rule: "listings-zero", action: "drop" });
  if (isSealed(r)) {
    const text = COPY_FIELDS.map((k) => r[k]).concat(r.lines || [], r.tags || []).filter((s) => typeof s === "string").join(" \n ");
    if (CONDITION.test(text)) flags.push({ rule: "condition", action: "drop" });
  }
  if (r.image != null && r.image !== "" && !(typeof r.image === "string" && /^(https:\/\/|\/)[^\s"'<>]+$/.test(r.image))) {
    r = { ...r }; delete r.image; flags.push({ rule: "image", action: "fix" });
  }
  if (vintageOn(r, ctx)) {
    const rel = ctx.sets ? String(ctx.sets[r.set] || "") : "";
    const cardRel = String(ctx.cardReleases?.[r.sku] || ctx.cardReleases?.[r.id] || "").slice(0, 10);
    const promo = (r.tags || []).includes("Promo") || /promo/i.test(String(r.set || ""));
    const cardOk = /^\d{4}-\d{2}-\d{2}$/.test(cardRel);
    if (promo) {
      if (cardOk && cardRel < VINTAGE_CUTOFF) { /* the card's own day is WOTC */ }
      else flags.push({ rule: "era", action: "drop", note: cardOk ? cardRel : (rel || "promo without a card date") });
    } else if (rel && rel >= VINTAGE_CUTOFF) flags.push({ rule: "era", action: "drop", note: `${r.set} ${rel}` });
  }
  const p = ctx.prev?.[r.id];
  const dated = r.endDate || r.readKind === "listings" || r.readKind === "sealed";
  if (dated && p && ctx.asOf && p.asOf && p.asOf < ctx.asOf && p.headline === r.headline && p.endDate === r.endDate) flags.push({ rule: "repeat", action: "drop" });
  for (const k of COPY_FIELDS) {
    const v = r[k];
    if (typeof v !== "string") continue;
    const hit = flagLine(v, { field: k, id: r.id });
    if (hit.length) { flags.push({ rule: "advice", action: "drop", note: hit[0].phrase }); break; }
  }
  for (const l of r.lines || []) { const hit = flagLine(l, { field: "lines", id: r.id }); if (hit.length) { flags.push({ rule: "advice", action: "drop", note: hit[0].phrase }); break; } }
  if (pricedProduct(r) && !hasTiles(chip)) flags.push({ rule: "tiles", action: "drop", note: "priced read with no tiles" });
  if ((r.kind || r.readKind) && !publicBoardKindOk(r)) flags.push({ rule: "kind", action: "drop", note: `${r.kind || ""}/${r.readKind || ""} stays private` });
  if (bareLowPattern(r)) flags.push({ rule: "pattern-rate", action: "drop", note: String(r.headline || r.pattern?.line || "").slice(0, 80) });
  if (ratioOff(r)) flags.push({ rule: "ratio", action: "drop", note: "multiple does not match the dated prices" });
  if ((r.readKind === "listings" || r.kind === "listings") && ctx.asOf && r.asOf && r.asOf !== ctx.asOf) flags.push({ rule: "own-date", action: "drop", note: `${r.asOf} on a ${ctx.asOf} read` });
  const factDate = r.receipt?.date;
  if (factDate && r.asOf && factDate !== r.asOf && !copyText(r).includes(monthDay(factDate))) flags.push({ rule: "own-date", action: "drop", note: `${factDate} not named` });
  if ((r.tags || []).includes("Reverse Holo")) {
    const named = String(r.why || "").match(/finish \(([^)]+)\)/i);
    const priced = String(r.printing || r.receipt?.printing || (named ? named[1] : ""));
    if (!/^Reverse Holofoil$/i.test(priced)) flags.push({ rule: "printing", action: "drop", note: priced || "no priced printing" });
  }
  const stats = storyStats(r);
  if (stats && storyUnstable(stats.points, stats.peak, stats.low, ctx.stability)) flags.push({ rule: "stability", action: "drop", note: `${stats.points} points` });
  if (r.readKind === "backto" || r.kind === "backto") {
    const window = Number.isFinite(Number(ctx.backToRecentDays)) ? Number(ctx.backToRecentDays) : BACK_TO_RECENT_DAYS;
    const returned = r.receipt?.returned;
    const age = returned && r.asOf ? daySpan(returned, r.asOf) : null;
    if (age == null || age > window) flags.push({ rule: "back-to", action: "drop", note: returned || "no recent return" });
  }
  if (!name.trim() || RAW_NAME.test(name.trim()) || CATEGORY_NAME.test(name)) flags.push({ rule: "name", action: "drop", note: name || "blank" });
  for (const row of r.lineCards || []) {
    for (const card of row?.cards || []) {
      if (card && !String(card.title || card.name || "").trim()) { flags.push({ rule: "name", action: "drop", note: "blank card title" }); break; }
    }
  }
  if (SOLD_WORD.test(copyBlob(r)) && !datedSoldOnRead(r)) flags.push({ rule: "sold", action: "drop", note: "sold or sales" });
  if (!String(r.headline || "").trim() && !String(r.path || "").trim()) flags.push({ rule: "empty", action: "drop", note: "no sentence" });
  if (lowValueMove(r, ctx.floor)) flags.push({ rule: "low-value", action: "drop", note: "cheap tiny move" });
  if (mixedStale(r, ctx)) flags.push({ rule: "mixed-stale", action: "drop", note: "stale listings half" });
  if (changeConflict(r)) flags.push({ rule: "change-conflict", action: "drop", note: "two change figures" });
  if (speciesNumberMismatch(r)) flags.push({ rule: "species-number", action: "drop", note: "species line names another printing" });
  const drop = flags.some((f) => f.action === "drop");
  return { read: drop ? null : r, flags };
}

export function refuseMissingBoard(exists) {
  if (exists) return null;
  return "publish gate: research/assets/public/reads.json is missing. Not publishing an empty board.";
}

export function gateReads(reads, ctx = {}, { maxDropShare = 0.25 } = {}) {
  const kept = [], log = [];
  const counts = Object.fromEntries(RULES.map(([id]) => [id, 0]));
  for (const read of reads || []) {
    const { read: out, flags } = checkRead(read, ctx);
    for (const f of flags) { counts[f.rule] += 1; log.push({ id: read.id, ...f }); }
    if (out) kept.push(out);
  }
  const dropped = (reads?.length || 0) - kept.length;
  const systemic = reads?.length > 20 && dropped / reads.length > maxDropShare;
  return { kept, dropped, counts, log, systemic };
}

// ---------------------------------------------------------------------------
// Board-level hard failures. The per-read rules above drop single bad reads;
// these fail the whole publish. A gate that can only drop rows can never say
// no to a board that is wrong as a board: banned copy in the composed output,
// a reads layer dated differently from the price layer it ships beside (the
// split that let /status claim "Reads Dec 12" over Dec 10 reads), or headline
// reads missing the supply/sold lines the numbers rule requires when the
// pipeline already holds that data. Groups: banned-copy, board-date,
// numbers-rule. The publish runner blocks on all three; PR CI blocks on
// banned-copy (board-date and numbers-rule block the publish itself).
export const HARD_GROUPS = ["banned-copy", "board-date", "numbers-rule"];

// Copy that must never appear in composed public output, in any form:
// - the listing sentence banned Dec 9-10, with or without its lead-in,
// - the take-line stamp (disclaimers live in terms/FAQ only, Dec 9),
// - "Paid link" wording (buttons say "Find listings on ...", Dec 9).
export const BANNED_COPY = [
  ["listing-sentence", /\blistings? (?:is|are) not (?:a )?(?:sale|sales|completed trade)\b/i],
  ["take-line", /a take is our read of the numbers, not advice/i],
  ["paid-link", /\bpaid link\b/i],
];

export function bannedCopyIn(text) {
  const s = typeof text === "string" ? text : "";
  if (!s) return [];
  return BANNED_COPY.filter(([, re]) => re.test(s)).map(([id]) => id);
}

// A headline price+% read: it leads with a price and a percent change.
export function isHeadlineMove(r) {
  return Number(r?.price) > 0 && r?.changePct != null && Number.isFinite(Number(r.changePct));
}

// Supply on the read itself: a listings figure the read carries, not one the
// pipeline merely holds. Dated sold on the read is datedSoldOnRead above.
export function supplyOnRead(r) {
  if (Number(r?.listings?.n) > 0) return true;
  if (Number(r?.supply?.n) > 0) return true;
  if (Number(r?.receipt?.listings) > 0) return true;
  // Fork B carries dated supply as thin.listingsCounted + thin.listingsDate.
  if (Number(r?.thin?.listingsCounted) > 0 && /^\d{4}-\d{2}-\d{2}/.test(String(r?.thin?.listingsDate || ""))) return true;
  return false;
}

// The pipeline already holds supply data for this read when its facts file
// carries a listings count, or the listings-counted table has its sku.
// Facts listings prove the pipeline holds supply only while they are
// current: a count older than the freshness bound is history the read
// could not have carried, so it cannot fail the numbers rule.
export const FACTS_FRESH_DAYS = 14;

export function supplyDataExists(r, ctx = {}) {
  const f = typeof ctx.facts === "function" ? ctx.facts(r?.id) : null;
  if (Number(f?.listings?.n) > 0) {
    // Undated counts, or an unknown board date, still count as held supply.
    const asOf = String(ctx.asOf || "").slice(0, 10);
    const when = String(f?.listings?.date || "").slice(0, 10);
    if (!ISO_DAY.test(asOf) || !ISO_DAY.test(when)) return true;
    const age = daySpan(when, asOf);
    if (age == null || age <= FACTS_FRESH_DAYS) return true;
  }
  const lc = (ctx.listings || {})[r?.sku];
  if (lc && (Number(lc.n ?? lc.count) > 0 || lc.date)) return true;
  return false;
}

export function boardHardFailures({ doc = {}, board = [], feedRows = [], countsAsOf = "", listings = {}, facts = null } = {}) {
  const failures = [];
  // (a) Banned copy anywhere in the composed board: the doc-level fields
  // (the footer is stamped at doc level by the read library), every kept
  // read, and every kept feed row.
  for (const hit of bannedCopyIn(String(doc.footer || ""))) {
    failures.push({ group: "banned-copy", rule: hit, id: "(board footer)", note: "banned copy in the board footer" });
  }
  const scan = (row, where) => {
    let blob = "";
    try { blob = JSON.stringify(row); } catch { blob = ""; }
    for (const hit of bannedCopyIn(blob)) failures.push({ group: "banned-copy", rule: hit, id: row?.id || where, note: `banned copy in ${where}` });
  };
  for (const r of board || []) scan(r, "reads.json");
  for (const r of feedRows || []) scan(r, "feed");
  // (b) One stamp: the reads layer date must be the board (price) date, the
  // same counts.json asOf every freshness display derives from. A board that
  // cannot prove its date does not publish either.
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const readsDay = String(doc.asOf || "").slice(0, 10);
  const boardDay = String(countsAsOf || "").slice(0, 10);
  if (!DAY.test(readsDay)) {
    failures.push({ group: "board-date", rule: "board-date", id: "(reads.json)", note: "reads.json carries no asOf date" });
  } else if (DAY.test(boardDay) && readsDay !== boardDay) {
    failures.push({ group: "board-date", rule: "board-date", id: "(reads.json)", note: `reads asOf ${readsDay} is not the board date ${boardDay}` });
  }
  // (c) Numbers rule: a headline price+% read must carry supply or dated
  // sold when the pipeline already holds supply data for it. The data
  // existing while the read ships without it is the Dec 9 rule failing.
  const ctx = { listings, facts, asOf: boardDay || readsDay };
  for (const r of board || []) {
    if (!isHeadlineMove(r)) continue;
    if (supplyOnRead(r) || datedSoldOnRead(r)) continue;
    if (supplyDataExists(r, ctx)) {
      failures.push({ group: "numbers-rule", rule: "numbers-rule", id: r.id, note: "headline price+% read carries no supply or sold line, but the pipeline holds listings data for it" });
    }
  }
  return failures;
}

// Facts files (feed/facts/<id>.json) are the data behind /feed/r/<id>. The
// facts rebuild runs early in the nightly, from the previous board, before
// read synthesis and before this gate — so a read the board drops keeps its
// facts file and its page keeps serving the old read (the Dec-10 listcount
// pages outlived the Dec-12 board this way). The gate prunes facts to the
// board it actually publishes. Pure helper: filenames in, stale ones out.
export function staleFactFiles(fileNames, boardIds, nameFor = (id) => `${id}.json`) {
  const keep = new Set((boardIds || []).map((id) => nameFor(id)));
  return (fileNames || []).filter((f) => f.endsWith(".json") && !keep.has(f));
}

const METER_BANNED = /\b(buy|sell|load up|time to|don't miss|do not miss|to the moon)\b/i;

// A published meter needs both sides at or above the private minimum, and an
// asOf no more than 2 days behind the price file. A thin or stale file is
// unpublished. A missing spec is not this function's job: the build writes
// nothing new, and the gate leaves yesterday's file alone.
export function checkMeter(doc, { minComponents = 0, freshAsOf = "" } = {}) {
  if (!doc || typeof doc !== "object" || doc.published === false) return { ok: true, action: "skip", reasons: [] };
  const min = Number(minComponents) >= 1 ? Number(minComponents) : Number(doc.minComponents);
  const reasons = [];
  const market = doc.market || {};
  if (!(min >= 1)) reasons.push("minimum");
  if (market.mood == null || market.heat == null) reasons.push("missing");
  if (!(Number(market.moodUsed) >= min) || !(Number(market.heatUsed) >= min)) reasons.push("thin");
  const fresh = String(freshAsOf || "").slice(0, 10);
  const asOf = String(doc.asOf || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(fresh) && /^\d{4}-\d{2}-\d{2}$/.test(asOf) && asOf < addDays(fresh, -2)) reasons.push("stale");
  const copy = JSON.stringify(market.reasons || []);
  if (METER_BANNED.test(copy) || /[\u2014\u2013]/.test(copy)) reasons.push("copy");
  return { ok: reasons.length === 0, action: reasons.length ? "drop" : "keep", reasons };
}

export function unpublishMeter(doc) {
  return {
    ...doc,
    published: false,
    market: null,
    singles: null,
    sealed: null,
    vintage: null,
    modern: null,
    eras: {},
    sets: {},
  };
}
