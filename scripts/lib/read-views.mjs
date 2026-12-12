// Feed view fields for reads.json. The client should not guess a view,
// a product, an era, a set slug, a price day, or a direction.
// Thresholds stay out of this file. Quiet pattern rows keep their pathway.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { releaseEra } from "./read-thin-data.mjs";
import { pulseFreshnessFails, pulseAsOfStale } from "./sealed-market-pulse.mjs";
import { readTypeOf } from "./read-type.mjs";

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

const FACT_KINDS = new Set(["rotation", "year-range", "season", "year-ago", "pokemon", "release", "high", "backto"]);
const READ_KINDS = new Set(["breadth", "climb", "sealedchase", "setheat", "listings", "rarity-band", "artist-band", "release-cycle", "streak", "single", "turned", "sealed", "mixed", "deep", "grading"]);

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

// The public slug for /feed/r/<slug>. Built from the read's own words, never
// from the catalogue code inside the internal id: the id stays the join key
// for facts, lead order and links, and never reaches a public URL. A slug
// that would collide gets a plain counter in row order.
export function slugWords(value) {
  return String(value || "").toLowerCase().replace(/tcgcsv-?\d*/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function publicSlug(row, taken) {
  const name = String((row && row.name) || "").trim() || String((row && row.headline) || "").split(/[:.,]/)[0];
  const kind = String((row && (row.deep ? `deep-${row.deep}` : row.kind || row.readKind)) || "read");
  const days = Number(row && row.windowDays);
  const parts = [kind, name, row && row.setSlug, Number.isFinite(days) && days > 0 ? `${days}d` : ""];
  let base = parts.map(slugWords).filter(Boolean).join("-");
  if (!base) base = slugWords(row && row.id) || "read";
  let slug = base;
  let n = 2;
  while (taken && taken.has(slug)) { slug = `${base}-${n}`; n += 1; }
  if (taken) taken.add(slug);
  return slug;
}

// The product a read is about, so Collection assistance can filter the same
// reads to the items a user owns. The catalogue id comes from the row's sku,
// else from its product href, else from a catalogue code inside its id. A
// read about a set or the whole market has no single product: "" on purpose.
export function productIdOf(row) {
  const sku = String((row && row.sku) || "").trim();
  if (sku) return sku;
  const href = String((row && row.href) || "");
  const m = href.match(/^\/(?:c|p)\/([A-Za-z0-9-]+)/);
  if (m) return m[1];
  const t = String((row && row.id) || "").match(/(tcgcsv-\d+)/);
  return t ? t[1] : "";
}

export function applyReadViews(doc, ctx) {
  const withheld = [];
  const slugs = new Set();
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
    // Every kept read carries its five-kinds type ("" when it has none) and
    // its product identity, so the same rows can be re-cut per collection:
    // a user's own markets, prices, liquidity, demand and grading reads are
    // these rows filtered to the products they own, with the same numbers.
    row.readType = readTypeOf(row) || "";
    if (!row.kind && row.readKind) row.kind = row.readKind;
    row.product = productOf(row);
    row.productId = productIdOf(row);
    row.productKind = row.product;
    row.era = eraOf(row, ctx);
    row.setSlug = setSlugOf(row, ctx);
    row.slug = publicSlug(row, slugs);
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

// Since Dec 10, 2026 the site tile (og.png) is never stamped on a read, so a
// rebuilt board leaves a read with no picture blank (image ""). The read-views
// rule "images stay on allowed hosts or /img" rejects a blank, and on Dec 11,
// 2026 the first Dec 11 rebuild withheld the reads for it. A blank read gets a
// real picture of what it talks about, in this order: a mover picture it
// carries, a card picture in its line cards, a card it names in its lines, or
// its set's logo from set-logos.json (a generated tile logo included: it is
// still that set's logo, not the site tile). A read about no single set and no
// card (news, the whole-market lines) gets the site's own Em! cutout.
const ALLOWED_PIC_HOSTS = new Set(["images.pokemontcg.io", "tcgplayer-cdn.tcgplayer.com", "catchemtcg.com"]);
export const SITE_MASCOT = "https://catchemtcg.com/img/em/em-cutout-face.png";

function allowedPic(url) {
  const s = String(url || "").trim();
  if (!s || s.endsWith("/og.png")) return "";
  if (s.startsWith("/img/")) return /^\/img\/[A-Za-z0-9./_-]+$/.test(s) ? s : "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" && ALLOWED_PIC_HOSTS.has(u.hostname) ? s : "";
  } catch { return ""; }
}

function logoForEntry(entry) {
  const setId = String(entry?.setId || "");
  const logo = String(entry?.logo || "");
  if (!setId || logo !== "/img/" + setId + "/logo.png") return "";
  return SITE + logo;
}

function logoByName(name, logos) {
  const want = String(name || "").trim().toLowerCase();
  if (!want) return "";
  for (const entry of logos?.bySlug?.values() || []) {
    const n = String(entry?.name || "").trim().toLowerCase();
    const tail = n.replace(/^[a-z0-9]+:\s*/, "");
    // A gallery or Classic Collection section ("ME: 30th Celebration Classic
    // Collection", "SWSH: Crown Zenith: Galarian Gallery") uses its parent set logo.
    const squash = (x) => x.replace(/[^a-z0-9]+/g, "");
    if (n === want || tail === want || squash(n) === squash(want) || squash(tail) === squash(want) || squash(want).endsWith(squash(n))) return logoForEntry(entry);
  }
  return "";
}

export function blankPictureFor(row, ctx, cardIndex = null) {
  for (const m of Array.isArray(row?.movers) ? row.movers : []) {
    const pic = allowedPic(m?.image);
    if (pic) return pic;
  }
  for (const line of Array.isArray(row?.lineCards) ? row.lineCards : []) {
    for (const card of Array.isArray(line?.cards) ? line.cards : []) {
      const pic = allowedPic(card?.image);
      if (pic) return pic;
    }
  }
  if (cardIndex) {
    for (const line of Array.isArray(row?.lines) ? row.lines : []) {
      const m = String(line).match(/^(?:Biggest dollar (?:climb|drop|move)|Top card)[^:]*:\s*(.+?),\s*\$/);
      const hit = m && cardIndex.get(m[1].trim().toLowerCase());
      if (hit) return hit;
    }
  }
  const slug = setSlugOf(row, ctx) || String(row?.receipt?.slug || "").toLowerCase();
  if (slug && ctx?.logos?.bySlug?.has(slug)) {
    const logo = logoForEntry(ctx.logos.bySlug.get(slug));
    if (logo) return logo;
  }
  const news = String(row?.kind || row?.readKind || "") === "newsline";
  for (const name of news ? [] : [row?.set, row?.receipt?.set, row?.name]) {
    const logo = logoByName(name, ctx?.logos);
    if (logo) return logo;
  }
  return SITE_MASCOT;
}

export async function cardPictureIndex(root) {
  const cat = await readJson(join(root, "data/card-catalogue.json"));
  const out = new Map();
  for (const [pid, card] of Object.entries(cat?.cards || {})) {
    const id = String(card?.tcgPlayerId || pid);
    const pic = allowedPic(/^\d+$/.test(id) ? "https://tcgplayer-cdn.tcgplayer.com/product/" + id + "_in_400x400.jpg" : "");
    if (!pic) continue;
    const key = String(card?.name || "").trim().toLowerCase();
    if (key && !out.has(key)) out.set(key, pic);
    const full = (String(card?.name || "") + " (" + String(card?.setName || "") + ")").trim().toLowerCase();
    if (full && !out.has(full)) out.set(full, pic);
  }
  return out;
}

export function fillBlankReadImages(doc, ctx, cardIndex = null) {
  let filled = 0;
  for (const row of doc?.reads || []) {
    if (!row || typeof row !== "object") continue;
    if (allowedPic(row.image)) continue;
    row.image = blankPictureFor(row, ctx, cardIndex);
    filled += 1;
  }
  return filled;
}

export async function stampReadViews(root) {
  const readsPath = join(root, "research/assets/public/reads.json");
  const doc = JSON.parse(await readFile(readsPath, "utf8"));
  const ctx = await loadViewContext(root);
  const movers = await readJson(join(root, "research/assets/public/movers.json"));
  const releases = await readJson(join(root, "research/assets/public/releases.json"));
  const pulse = await readJson(join(root, "research/assets/public/sealed-market-pulse.json"));
  applyReadViews(doc, ctx);
  fillBlankReadImages(doc, ctx, await cardPictureIndex(root));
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
