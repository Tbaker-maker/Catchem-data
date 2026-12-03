// Feed view fields for reads.json. The client should not guess a view,
// a product, an era, a set slug, a price day, or a direction.
// Thresholds stay out of this file. Quiet pattern rows keep their pathway.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { releaseEra } from "./read-thin-data.mjs";
import { pulseFreshnessFails, pulseAsOfStale } from "./sealed-market-pulse.mjs";

export const ROW_VIEWS = ["facts", "reads", "patterns", "news"];
export const SUMMARY_VIEWS = ["top", "facts", "movers", "reads", "patterns", "releases", "news"];
export const ERA_CODES = ["SV", "SWSH", "SM", "ME", "XY", "BW", "HGSS", "DP", "EX", "WOTC"];
export const PRODUCTS = ["sealed", "single", "set", "none"];
const WOTC_END = "2003-06-01";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9-]+$/;
const LOGO_PATH = /^\/img\/[A-Za-z0-9]+\/logo\.png$/;
const EM = /[\u2014\u2013]/;
const SITE = "https://catchemtcg.com";

// Every public board kind (read-quality V3_KINDS and HIST_KINDS) has a view
// here except rip. A kind with no view is withheld from the feed.
// History low and year sit with high and backto as facts.
const FACT_KINDS = new Set(["rotation", "year-range", "season", "year-ago", "pokemon", "release", "high", "backto", "low", "year"]);
// The scanner kinds (pattern-forming, pattern-ending, past-cases,
// listings-vs-price) are public board kinds with a scored receipt and no
// pathway, so they are reads. Quiet patterns need a pathway id.
// History plain and set, and a TCGplayer market move (mktmove), are price
// moves, like single and sealed.
const READ_KINDS = new Set(["breadth", "climb", "sealedchase", "setheat", "listings", "rarity-band", "artist-band", "release-cycle", "streak", "single", "turned", "sealed", "mixed", "deep", "pattern-forming", "pattern-ending", "past-cases", "listings-vs-price", "plain", "set", "mktmove"]);

export function isRipRow(row) {
  const kind = String(row?.kind || "");
  const family = String(row?.family || "");
  const text = `${row?.headline || ""} ${row?.path || ""}`;
  if (kind === "rip" || family === "rip") return true;
  if (/\brip value\b/i.test(text)) return true;
  if (/\bodds\b/i.test(text)) return true;
  return false;
}

export function withholdReason(row) {
  const text = `${row?.headline || ""} ${row?.path || ""}`;
  if (/\bodds\b/i.test(text)) return "odds";
  if (String(row?.kind || "") === "rip" || String(row?.family || "") === "rip" || /\brip value\b/i.test(text)) return "rip value";
  return "no view";
}

// kind or family to view. Facts keep the rows the board already calls facts,
// plus price high and backto. Quiet pathways stay patterns. News lines stay news.
// A deep row whose id is a rotation or a pokemon fact stays facts.
// The rip row is not given a view.
export function viewOf(row) {
  if (!row || isRipRow(row)) return "";
  const id = String(row.id || "");
  const kind = String(row.kind || "");
  const family = String(row.family || "");
  const pathway = String(row.pathway?.id || "");
  if (pathway === "quiet-high" || pathway === "quiet-climber") return "patterns";
  if (kind === "newsline") return "news";
  if (id.startsWith("deep-rotation-") || id.startsWith("deep-pokemon-")) return "facts";
  if (FACT_KINDS.has(kind) || family === "rotation" || family === "fact" || family === "calendar") return "facts";
  if (READ_KINDS.has(kind) || family === "deep" || family === "breadth" || family === "pattern" || family === "listings") return "reads";
  return "";
}

// Product comes from the row id or href. No guess from the prose.
export function productOf(row) {
  const href = String(row?.href || "");
  const id = String(row?.id || "");
  if (href.startsWith("/c/")) return "single";
  if (href.startsWith("/p/")) return "sealed";
  if (href.startsWith("/sets/") || /^\/feed\?[^#]*\bset=/.test(href)) return "set";
  if (/^(rotation-set|breadth-set|deep-set|deep-chase)-/.test(id)) return "set";
  if (/^(deep-pokemon|pokemon)-/.test(id)) return "none";
  if (href.startsWith("http://") || href.startsWith("https://")) return "none";
  return "none";
}

export function indexLogos(doc) {
  const bySlug = new Map();
  const byName = new Map();
  const tails = new Map();
  for (const row of Object.values(doc?.logos || {})) {
    if (!row || typeof row !== "object") continue;
    const slug = String(row.slug || "").toLowerCase();
    const setId = String(row.setId || "").toLowerCase();
    if (slug) bySlug.set(slug, row);
    if (setId) bySlug.set(setId, row);
    const name = String(row.name || "").trim().toLowerCase();
    if (name) {
      if (byName.has(name) && byName.get(name) !== slug) byName.set(name, "");
      else byName.set(name, slug);
    }
    const cut = String(row.name || "").indexOf(":");
    if (cut >= 0 && slug) {
      const tail = String(row.name).slice(cut + 1).trim().toLowerCase();
      if (!tail) continue;
      if (!tails.has(tail)) tails.set(tail, new Set());
      tails.get(tail).add(slug);
    }
  }
  for (const [tail, slugs] of tails) {
    if (slugs.size === 1 && !byName.has(tail)) byName.set(tail, [...slugs][0]);
  }
  return { bySlug, byName };
}

export function indexDates(setsDoc, dateDoc) {
  const byName = new Map();
  const bySlug = new Map();
  const list = Array.isArray(setsDoc?.sets) ? setsDoc.sets : [];
  for (const row of list) {
    const rel = String(row?.release || "");
    if (!DAY.test(rel)) continue;
    if (row.slug) bySlug.set(String(row.slug).toLowerCase(), rel);
    if (row.name) byName.set(String(row.name).trim().toLowerCase(), rel);
  }
  const raw = dateDoc?.dates && typeof dateDoc.dates === "object" ? dateDoc.dates : {};
  for (const [id, rel] of Object.entries(raw)) {
    if (DAY.test(String(rel || ""))) bySlug.set(String(id).toLowerCase(), String(rel));
  }
  return { byName, bySlug };
}

export function setSlugOf(row, ctx) {
  const href = String(row?.href || "");
  const fromHref = href.match(/^\/sets\/([a-z0-9-]+)/i);
  if (fromHref) return fromHref[1].toLowerCase();
  const rec = String(row?.receipt?.set || "");
  if (SLUG.test(rec)) return rec;
  const name = String(row?.set || "").trim().toLowerCase();
  if (name && ctx?.logos?.byName?.get(name)) return ctx.logos.byName.get(name);
  return "";
}

export function eraOf(row, ctx) {
  const fromName = releaseEra(row?.set || "");
  if (ERA_CODES.includes(fromName)) return fromName;
  const slug = setSlugOf(row, ctx);
  const name = String(row?.set || "").trim().toLowerCase();
  const rel = ctx?.dates?.bySlug?.get(slug) || ctx?.dates?.byName?.get(name) || "";
  if (rel && rel < WOTC_END) return "WOTC";
  return "";
}

export function priceAsOfOf(row) {
  if (row?.price == null || row?.price === "") return "";
  const now = row?.receipt?.now;
  const fromNow = Array.isArray(now) ? now[0] : now?.date;
  for (const candidate of [row.endDate, fromNow, row.asOf]) {
    if (DAY.test(String(candidate || ""))) return String(candidate);
  }
  return "";
}

export function dirOf(row) {
  const pct = row?.changePct;
  if (typeof pct === "number" && Number.isFinite(pct)) {
    if (pct > 0) return "up";
    if (pct < 0) return "down";
    return "flat";
  }
  const streak = String(row?.streakDir || "");
  if (streak === "up" || streak === "down" || streak === "flat") return streak;
  const moves = (Array.isArray(row?.signals) ? row.signals : []).filter((s) => s && s.kind === "move" && (s.dir === "up" || s.dir === "down" || s.dir === "flat"));
  const dirs = new Set(moves.map((s) => s.dir));
  if (dirs.size === 1) return moves[0].dir;
  return null;
}

export function officialLogo(row, ctx) {
  const slug = setSlugOf(row, ctx);
  if (!slug) return "";
  const entry = ctx?.logos?.bySlug?.get(slug);
  if (!entry || entry.kind === "tile") return "";
  const setId = String(entry.setId || "");
  const logo = String(entry.logo || "");
  if (!setId || logo !== `/img/${setId}/logo.png`) return "";
  if (!LOGO_PATH.test(logo)) return "";
  return `${SITE}${logo}`;
}

function isBrandTile(url) {
  const s = String(url || "");
  return !s || s.endsWith("/og.png");
}

export function applyReadViews(doc, ctx) {
  const withheld = [];
  for (const row of doc?.reads || []) {
    if (isRipRow(row)) {
      withheld.push({ id: String(row.id || ""), reason: withholdReason(row) });
      continue;
    }
    const view = viewOf(row);
    if (!ROW_VIEWS.includes(view)) {
      withheld.push({ id: String(row.id || ""), reason: "no view" });
      continue;
    }
    row.view = view;
    row.product = productOf(row);
    row.era = eraOf(row, ctx);
    row.setSlug = setSlugOf(row, ctx);
    const priceAsOf = priceAsOfOf(row);
    if (priceAsOf) row.priceAsOf = priceAsOf;
    else delete row.priceAsOf;
    row.dir = dirOf(row);
    if (isBrandTile(row.image)) {
      const logo = officialLogo(row, ctx);
      if (logo) row.image = logo;
    }
  }
  doc.viewWithheld = withheld;
  return doc;
}

export function countByView(rows) {
  const counts = { facts: 0, reads: 0, patterns: 0, news: 0 };
  for (const row of rows || []) {
    if (counts[row?.view] != null) counts[row.view] += 1;
  }
  return counts;
}

function pack(count, fileAsOf, readsAsOf) {
  const day = String(fileAsOf || "").slice(0, 10);
  const ship = count > 0 && DAY.test(day) && day === String(readsAsOf || "");
  return { count, asOf: day, ship };
}

// The release calendar comes from data/release-radar.json, which the research
// job writes on its own clock (about 14:00 UTC). The nightly build runs before
// that, so its day is normally one behind the reads. It ships while it is
// within RELEASES_MAX_DAYS of the reads day, the same age rule as the heatmap.
// An older calendar ships false and the other views are not held for it.
export const RELEASES_MAX_DAYS = 2;

export function releasesView(count, checked, readsAsOf) {
  const day = String(checked || "").slice(0, 10);
  const stale = !DAY.test(day) || pulseAsOfStale(day, readsAsOf, RELEASES_MAX_DAYS);
  return { count, asOf: day, ship: count > 0 && !stale };
}

// Movers use the four capped lists (rising and falling, singles and sealed).
// The longer singles and sealed arrays repeat rows those lists already carry.
// feed/meta up and down are a whole-catalog count, not this view.
export function moverCount(doc) {
  const keys = ["singlesRising", "singlesFalling", "sealedRising", "sealedFalling"];
  let n = 0;
  for (const key of keys) n += Array.isArray(doc?.[key]) ? doc[key].length : 0;
  return n;
}

export function releaseCount(doc) {
  return Array.isArray(doc?.releases) ? doc.releases.length : 0;
}

// top is the reads.json rows that have a view, counted once, in file order.
// Movers and releases stay on their own views.
export function buildViews(doc, sources = {}) {
  const readsAsOf = String(doc?.asOf || "");
  const counts = countByView(doc?.reads || []);
  const onBoard = counts.facts + counts.reads + counts.patterns + counts.news;
  const views = {
    top: pack(onBoard, readsAsOf, readsAsOf),
    facts: pack(counts.facts, readsAsOf, readsAsOf),
    movers: pack(Number(sources.moversCount) || 0, sources.moversAsOf, readsAsOf),
    reads: pack(counts.reads, readsAsOf, readsAsOf),
    patterns: pack(counts.patterns, readsAsOf, readsAsOf),
    releases: releasesView(Number(sources.releasesCount) || 0, sources.releasesAsOf, readsAsOf),
    news: pack(counts.news, readsAsOf, readsAsOf),
  };
  if (sources.pulse) views.heatmap = heatmapView(readsAsOf, sources.pulse);
  return views;
}

export function heatmapView(readsAsOf, pulse) {
  const rows = Array.isArray(pulse?.rows) ? pulse.rows : [];
  const count = rows.length;
  const asOf = String(pulse?.asOf || "").slice(0, 10);
  const stale = pulseFreshnessFails(pulse, asOf, readsAsOf, 2);
  return { count, asOf, ship: count > 0 && !stale };
}

export function filledPulseRows(pulse) {
  let filled = 0;
  for (const row of pulse?.rows || []) {
    const cells = Array.isArray(row?.cells) ? row.cells : [];
    if (!cells.length) continue;
    const open = cells.some((cell) => cell?.price == null || cell?.missing);
    if (!open) filled += 1;
  }
  return filled;
}

export function fieldText(row) {
  return [row?.view, row?.product, row?.era, row?.setSlug, row?.priceAsOf, row?.dir, row?.image].filter((v) => typeof v === "string").join(" ");
}

export function hasDash(row) {
  return EM.test(fieldText(row));
}

const CONDITION = /\b(NM|LP|MP|HP|DMG|Near Mint|Lightly Played|Moderately Played|Heavily Played|Damaged)\b/;

export function sealedCondition(row) {
  if (row?.product !== "sealed") return false;
  const blob = `${row.name || ""} ${row.headline || ""} ${row.path || ""}`;
  return CONDITION.test(blob);
}

async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}

export async function loadViewContext(root) {
  const logos = indexLogos(await readJson(join(root, "research/assets/public/set-logos.json")));
  const dates = indexDates(
    await readJson(join(root, "research/assets/public/sets.json")),
    await readJson(join(root, "data/set-release-dates.json")),
  );
  return { logos, dates };
}

export async function stampReadViews(root) {
  const readsPath = join(root, "research/assets/public/reads.json");
  const doc = JSON.parse(await readFile(readsPath, "utf8"));
  const ctx = await loadViewContext(root);
  const movers = await readJson(join(root, "research/assets/public/movers.json"));
  const releases = await readJson(join(root, "research/assets/public/releases.json"));
  const pulse = await readJson(join(root, "research/assets/public/sealed-market-pulse.json"));
  applyReadViews(doc, ctx);
  doc.views = buildViews(doc, {
    moversCount: moverCount(movers),
    moversAsOf: movers?.asOf || "",
    releasesCount: releaseCount(releases),
    releasesAsOf: releases?.checked || releases?.asOf || "",
    pulse,
  });
  await writeFile(readsPath, JSON.stringify(doc, null, 1) + "\n");
  return { withheld: doc.viewWithheld, views: doc.views, filledPulseRows: filledPulseRows(pulse) };
}
