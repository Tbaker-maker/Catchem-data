// Builds research/assets/public from the TCGplayer catalog and the eBay sealed tape.
// No PPT fields. Missing prices are omitted, never written as 0.
import { variantTags, subtypeIndex } from "./lib/variant-tags.mjs";
import { artType } from "./lib/art-type.mjs";
import { readFile, writeFile, mkdir, readdir, copyFile, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bucketOf, bestMove, changePct, chartSeries, cleanHistory, dropTiledCycles, eraOf, illustratorCredit, inLaunchWindow, launchDay, money, moverRow, pretty, samePrintingPoints, slug,
  MOVERS_NOTE,
} from "./lib/public-bundle.mjs";
import { publicReceipts, scoreWatch } from "./lib/public-receipts.mjs";
import { storePrivateReceipts } from "./lib/private-receipts-store.mjs";
import { publishFeed, readCallLog, readShelfFile } from "./lib/feed-catalogue.mjs";
import { nextCountsUpdatedAt } from "./lib/price-stamp.mjs";
import { cataloguePath, loadCatalogueImages } from "./catalogue-images.mjs";
import { catalogueProductMap } from "./lib/catalogue-product-map.mjs";
import { writeSparks } from "./build-sparks.mjs";
import { hiddenSealedPids, isBrowseHidden } from "./lib/browse-hidden.mjs";
import { ATTACH_SEALED, FOLD_GROUPS, assertFolds, assertWritable, cardPrintings, completionCounts } from "./lib/set-master.mjs";
import { indexLine as indexLineFull, CATALOG_GAP_DAYS } from "./lib/public-index-line.mjs";
import { loadFillMap, withFill } from "./lib/fill-history.mjs";
import { pickSealedLine } from "./lib/sealed-line.mjs";
import { registerMissingSets } from "./lib/set-logo-register.mjs";
import { liveHoldDoc, loadCheckIds } from "./lib/price-hold-live.mjs";
import { isVintageRelease, productPriceState } from "./lib/price-trust.mjs";
import { QUARANTINE_REASON, quarantineEntry, resolveSetLogo, shouldQuarantine } from "./lib/set-quarantine.mjs";
import { etbPacks } from "./lib/rip-roi.mjs";
import { bundleKeepsFeed } from "./lib/feed-owner.mjs";
import { writePromoFile } from "./build-promos.mjs";
import { loadJump } from "./lib/price-jump.mjs";
import { archiveHoldsForPublish } from "./lib/premium-history.mjs";
import { priceForPublicDay } from "./lib/price-gap-archive.mjs";

assertFolds();

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
await loadJump(ROOT);
const OUT = join(ROOT, "research/assets/public");
const catalogueImages = await loadCatalogueImages(ROOT);

const read = async (rel) => JSON.parse(await readFile(join(ROOT, rel), "utf8"));
const setLogoDoc = await read("research/assets/public/set-logos.json").catch(() => ({ logos: {} }));
const setLogos = setLogoDoc.logos && typeof setLogoDoc.logos === "object" ? setLogoDoc.logos : {};
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function packsFor(p) {
  if (p.packs != null) return p.packs;
  if ((p.setId || "") === "cel25") return null;
  if (p.subtype === "booster-pack") return 1;
  if (p.subtype === "booster-box") return 36;
  if (p.subtype === "booster-bundle") return 6;
  if (p.subtype === "etb" || p.subtype === "pc-etb") return etbPacks(p.subtype, p.setId);
  return null;
}

const catalog = await read("data/catalog/tcgcsv-latest.json");
const items = catalog.items || [];
const subtypesById = subtypeIndex(await read("data/tcgcsv-to-catalogue.json").catch(() => ({})), await read("data/card-attrs.json").catch(() => ({})));

function numLeft(n) {
  const s = String(n || "").trim().toLowerCase().replace(/\s+/g, "");
  const pref = s.match(/^([a-z]+)0*(\d+)/);
  if (pref) return pref[1] + String(Number(pref[2]));
  const m = s.match(/^0*(\d+)/);
  return m ? String(Number(m[1])) : "";
}
function addPoint(map, pid, date, market, source) {
  const id = Number(pid);
  const day = String(date || "");
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  if (!map.has(id)) map.set(id, new Map());
  const days = map.get(id);
  const next = priceForPublicDay(days.get(day), market, source);
  if (!(Number(next) > 0)) return;
  days.set(day, next);
}
function addDaily(pid, date, row) {
  const id = Number(pid);
  const day = String(date || "");
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  const prices = new Map();
  for (const p of row?.printings || []) {
    const name = String(p?.name || "");
    const n = Number(p?.price);
    if (name && n > 0) prices.set(name, Math.round(n * 100) / 100);
  }
  const printing = String(row?.printing || "");
  const market = Number(row?.market);
  if (printing && market > 0 && !prices.has(printing)) prices.set(printing, Math.round(market * 100) / 100);
  if (!dailyByPid.has(id)) dailyByPid.set(id, new Map());
  dailyByPid.get(id).set(day, { printing, prices });
}
const series = new Map();
const dailyByPid = new Map();
const lowByPid = new Map();
// PPT Near Mint history (data/history/market-backfill) moved to the private repo on 2026-10-10.
// Public builds use TCGCSV days only. A day TCGCSV does not have stays a gap.
try {
  for (const file of await readdir(join(ROOT, "data/history/tcgplayer-market"))) {
    if (!file.endsWith(".json")) continue;
    const doc = JSON.parse(await readFile(join(ROOT, "data/history/tcgplayer-market", file), "utf8"));
    for (const pt of doc.points || []) {
      if (pt?.source && !/tcgcsv|tcgplayer market/i.test(String(pt.source))) continue;
      addPoint(series, doc.tcgplayerProductId, pt.date, pt.market, pt.source);
      if (pt.low > 0) lowByPid.set(Number(doc.tcgplayerProductId), Number(pt.low));
    }
  }
} catch { /* watchlist history is optional */ }
let dailyStart = "";
const decidedHolds = await archiveHoldsForPublish(ROOT);
if (decidedHolds.missingBound) {
  console.error("public history: a backfilled series is present and the private sanity bound is missing");
  process.exit(1);
}
const heldArchive = new Set(decidedHolds.holds.map((row) => `${row.id}|${row.date}`));
if (heldArchive.size) console.log(`public history: held archive rows left out ${heldArchive.size}`);
try {
  for (const file of (await readdir(join(ROOT, "data/history/tcgcsv-daily"))).sort()) {
    if (!file.endsWith(".json")) continue;
    const day = file.slice(0, 10);
    if (!dailyStart) dailyStart = day;
    const doc = JSON.parse(await readFile(join(ROOT, "data/history/tcgcsv-daily", file), "utf8"));
    for (const row of doc.prices || []) {
      if (heldArchive.has(`${String(row?.id || "")}|${day}`)) continue;
      addPoint(series, row.id, day, row.market, row.source || doc.source);
      addDaily(row.id, day, row);
    }
  }
} catch { /* daily files are the canonical series */ }
const FILL = loadFillMap(ROOT);
let fillProducts = 0;
function histFor(pid) {
  const id = Number(pid);
  const days = series.get(id);
  const base = days ? [...days.entries()] : [];
  const daily = dailyByPid.get(id);
  const rows = daily ? samePrintingPoints(base, daily) : base;
  if (!rows.length) return [];
  return dropTiledCycles(rows.sort((a, b) => a[0] < b[0] ? -1 : 1));
}

const PRODUCT_WORD = /\b(deck|booster|elite trainer|\btin\b|\bbox\b|bundle|\bpack\b|case|collection|binder|sleeve|playmat|album|\bcoin\b|display)\b/i;
const BAD_IMAGE = new Set([232881, 532629]);
const GAP_IMAGE = new Set(((await read("data/image-gaps.json").catch(() => ({ pids: [] }))).pids || []).map(Number));
function publicKind(item) {
  const setName = item.set || "";
  const name = item.name || "";
  if (/world championship/i.test(setName)) {
    if (/championship deck\s*:/i.test(name) || /^\d{4}\s+world championship/i.test(name)) return "sealed";
    return "single";
  }
  return item.kind === "sealed" ? "sealed" : "single";
}
for (const item of items) item.kind = publicKind(item);

const NAME_STOP = new Set(["the", "and", "art", "secret", "alternate", "illustration", "special", "rare", "holo", "holofoil", "promo"]);
function nameTokens(name) {
  return norm(String(name || "").replace(/\([^)]*\)/g, " ")).split(" ").filter((w) => w.length > 2 && !NAME_STOP.has(w));
}
function nameScore(a, b) {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return 0;
  const sb = new Set(tb);
  const hit = ta.filter((t) => sb.has(t)).length;
  if (!hit) return 0;
  return hit >= Math.min(ta.length, tb.length) ? hit + 2 : hit;
}
function baseKey(item) {
  const left = numLeft(item.number);
  const tokens = nameTokens(item.name).filter((t) => !/^\d+$/.test(t)).slice(0, 3).join(" ");
  return left && tokens ? `${tokens}|${left}` : "";
}
const mainByKey = new Map();
for (const item of items) {
  if (/prize pack/i.test(item.set || "")) continue;
  const key = baseKey(item);
  if (key && !mainByKey.has(key)) mainByKey.set(key, item);
}
const versionsOf = new Map();
const linkedPrize = new Set();
for (const item of items) {
  if (!/prize pack/i.test(item.set || "")) continue;
  const main = mainByKey.get(baseKey(item));
  if (!main) continue;
  linkedPrize.add(item.id);
  const list = versionsOf.get(main.id) || [];
  list.push({
    id: item.id,
    name: pretty(item.name),
    set: pretty(item.set),
    price: money(item.price) ? Number(item.price) : null,
    pid: item.tcgplayerProductId || null,
  });
  versionsOf.set(main.id, list);
}

function personName(s) {
  const t = illustratorCredit(s);
  if (!t) return "";
  if (t === t.toUpperCase()) return t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return t;
}

const catalogue = await read("data/card-catalogue.json").catch(() => ({ cards: {} }));
const byNum = new Map();
for (const item of items) {
  if (linkedPrize.has(item.id)) continue;
  const left = numLeft(item.number);
  if (!left) continue;
  if (!byNum.has(left)) byNum.set(left, []);
  byNum.get(left).push(item);
}

const artistById = new Map();
let artistMatches = 0;
const artistGroups = new Map();
for (const [cardId, card] of Object.entries(catalogue.cards || {})) {
  const artist = personName(card.artist);
  const left = numLeft(card.number);
  if (!left) continue;
  const cands = byNum.get(left) || [];
  const setName = norm(card.setName);
  let best = null;
  let bestScore = 0;
  for (const item of cands) {
    const ns = nameScore(card.name, item.name);
    const set = norm(item.set);
    const setHit = setName && set && (set === setName || set.includes(setName) || setName.includes(set));
    if (ns < 1) continue;
    if (!setHit && ns < 3) continue;
    let score = ns;
    if (setHit && set === setName) score += 8;
    else if (setHit) score += 3;
    if (score > bestScore) { bestScore = score; best = item; }
  }
  if (!best || bestScore < 3) continue;
  if (artist && !artistById.has(best.id)) artistById.set(best.id, artist);
  if (artist) {
    artistMatches += 1;
    const list = artistGroups.get(artist) || [];
    list.push(best.id);
    artistGroups.set(artist, list);
  }
}
function foldSet(s) {
  return String(s || "").replace(/[—–]/g, " ").normalize("NFD").replace(/\p{M}/gu, "");
}
const SET_ALIAS = {
  "swsh black star promos": "SWSH: Sword & Shield Promo Cards",
  "sm black star promos": "SM Promos",
  "bw black star promos": "Black and White Promos",
  "dp black star promos": "Diamond and Pearl Promos",
  "wizards black star promos": "WoTC Promo",
  "sun moon": "SM Base Set",
  "expedition base set": "Expedition",
  "xy": "XY Base Set",
  "hs unleashed": "Unleashed",
  "hs undaunted": "Undaunted",
};
function aliasSet(s) {
  const key = norm(foldSet(s));
  const year = key.match(/^mcdonald s collection (\d{4})$/);
  if (year) return `McDonald's Promos ${year[1]}`;
  return SET_ALIAS[key] || s;
}
function setTokens(s) {
  return norm(foldSet(s)).split(" ").filter((w) => w && w !== "and" && !/^(sv|swsh|sm|xy|me|bw|dp|hgss|ex)\d*$/.test(w));
}
// How well an index set name is the same set as a catalog group. 0 means no.
function setScore(indexSet, catalogSet) {
  const a = setTokens(indexSet);
  const b = setTokens(catalogSet);
  if (!a.length || !b.length) return 0;
  const have = new Set(b);
  if (!a.every((t) => have.has(t))) return 0;
  let pen = 0;
  for (const t of b) {
    if (a.includes(t)) continue;
    if (/^\d+$/.test(t)) pen += 6;
    else if (t === "base" || t === "set") pen += 1;
    else pen += 3;
  }
  const era = /^(sv|swsh|sm|xy|me|bw|dp|hgss|ex)\d*\b/;
  if (era.test(norm(catalogSet)) && !era.test(norm(indexSet))) pen += 4;
  if (norm(indexSet) === norm(catalogSet)) pen -= 5;
  return 20 - pen;
}
let cardIndex = [];
try {
  cardIndex = JSON.parse(await readFile(join(ROOT, "research/assets/card-index.json"), "utf8"));
} catch { cardIndex = []; }
if (!Array.isArray(cardIndex)) cardIndex = [];
for (const card of cardIndex) {
  const artist = personName(card.a);
  const ident = String(card.i || "");
  const num = ident.includes("-") ? ident.slice(ident.lastIndexOf("-") + 1) : "";
  const left = numLeft(num);
  if (!artist || !left) continue;
  let best = null;
  let bestScore = 0;
  for (const item of byNum.get(left) || []) {
    if (artistById.has(item.id) || linkedPrize.has(item.id)) continue;
    const ns = nameScore(card.n, item.name);
    const agree = setScore(aliasSet(card.s), item.set);
    if (ns < 1 || agree < 8) continue;
    const score = ns + agree;
    if (score > bestScore) { bestScore = score; best = item; }
  }
  if (!best || bestScore < 9) continue;
  artistById.set(best.id, artist);
  artistMatches += 1;
  const list = artistGroups.get(artist) || [];
  list.push(best.id);
  artistGroups.set(artist, list);
}
// Poké Ball and Master Ball rows share a collector number with the card we already matched.
const artistByNum = new Map();
for (const item of items) {
  const artist = artistById.get(item.id);
  const left = numLeft(item.number);
  if (!artist || !left) continue;
  const key = `${item.groupId}|${left}`;
  if (!artistByNum.has(key)) artistByNum.set(key, artist);
}
for (const item of items) {
  if (artistById.has(item.id) || linkedPrize.has(item.id)) continue;
  const left = numLeft(item.number);
  if (!left) continue;
  const artist = artistByNum.get(`${item.groupId}|${left}`);
  if (!artist) continue;
  artistById.set(item.id, artist);
  artistMatches += 1;
  const list = artistGroups.get(artist) || [];
  list.push(item.id);
  artistGroups.set(artist, list);
}
// Catalogue path from research/assets/public/set-logos.json, by set id.
// A remote logo URL is not published. No logo is kept from a previous file.
// A logo registered earlier in this run is on disk and wins over the startup map.
async function logoFor(slugName) {
  return resolveSetLogo(slugName, { logos: setLogos, catalogueImages, root: ROOT });
}

const slugUsed = new Map();
const setSlug = new Map();
const setNameByGroup = new Map();
for (const item of items) {
  const gid = Number(item.groupId);
  if (!setNameByGroup.has(gid)) setNameByGroup.set(gid, item.set);
}
function foldOf(item) {
  const fold = FOLD_GROUPS.get(Number(item.groupId));
  if (!fold || !setNameByGroup.has(fold.parent)) return null;
  return fold;
}
function attachParent(item) {
  const parent = ATTACH_SEALED.get(Number(item.tcgplayerProductId));
  if (!parent || !setNameByGroup.has(parent)) return null;
  return parent;
}
function homeKey(item) {
  const parent = attachParent(item);
  if (parent) return `${parent}|${setNameByGroup.get(parent)}`;
  const fold = foldOf(item);
  if (!fold) return `${item.groupId}|${item.set}`;
  return `${fold.parent}|${setNameByGroup.get(fold.parent)}`;
}
function homeSetName(item) {
  const parent = attachParent(item);
  if (parent) return setNameByGroup.get(parent);
  const fold = foldOf(item);
  return fold ? setNameByGroup.get(fold.parent) : item.set;
}
function homeGroupId(item) {
  const parent = attachParent(item);
  if (parent) return parent;
  const fold = foldOf(item);
  return fold ? fold.parent : item.groupId;
}
for (const item of items) {
  const key = homeKey(item);
  if (setSlug.has(key)) continue;
  let s = slug(homeSetName(item)) || "set";
  if (slugUsed.has(s)) s = `${s}-${homeGroupId(item)}`;
  slugUsed.set(s, key);
  setSlug.set(key, s);
}

const groupDates = await read("data/tcgcsv-group-dates.json").catch(() => ({}));
const releaseBySet = new Map();
for (const card of Object.values(catalogue.cards || {})) {
  if (!card.releaseDate || !card.setName) continue;
  const day = String(card.releaseDate).replaceAll("/", "-").slice(0, 10);
  const key = norm(card.setName);
  if (key && day && !releaseBySet.has(key)) releaseBySet.set(key, day);
}
function releaseFor(setName, groupId) {
  const published = groupDates[String(groupId)];
  if (published) return published;
  const n = norm(setName);
  return releaseBySet.get(n) || null;
}

// TCGplayer market prices are dated by catalog.asOf. That file has a day, not an hour.
// The PPT run clock is not this feed.

const rawById = new Map();
const sets = new Map();
const sealedCatalog = await read("data/sealed-products.json").catch(() => []);
const browseHiddenPids = hiddenSealedPids(sealedCatalog);
const ceilingByPid = new Map();
for (const row of Array.isArray(sealedCatalog) ? sealedCatalog : []) {
  const pid = Number(row?.tcgPlayerId);
  const ceil = Number(row?.priceCeiling);
  if (pid > 0 && ceil > 0) ceilingByPid.set(pid, ceil);
}
const costcoDoc = await read("data/costco-exclusives.json").catch(() => ({ products: [] }));
const costcoById = new Map((costcoDoc.products || []).filter((row) => row && row.id).map((row) => [row.id, row]));
const ebayMedian = new Map();
try {
  const tape = await read("data/sealed-prices.json");
  for (const row of tape.products || []) {
    const ask = Number(row.priceMedian);
    if (row.id && ask > 0) ebayMedian.set(row.id, Math.round(ask * 100) / 100);
  }
} catch { /* no eBay tape yet */ }
let browseHiddenCount = 0;
for (const item of items) {
  const browseHidden = isBrowseHidden(item, browseHiddenPids) && !costcoById.has(item.id);
  if (browseHidden) browseHiddenCount += 1;
  const key = homeKey(item);
  const fold = foldOf(item);
  if (!sets.has(key)) {
    const nameSource = homeSetName(item);
    const groupId = homeGroupId(item);
    sets.set(key, {
      slug: setSlug.get(key),
      name: pretty(nameSource),
      raw: nameSource,
      era: eraOf(nameSource),
      groupId,
      release: releaseFor(nameSource, groupId),
      single: 0,
      sealed: 0,
      priced: 0,
      up: 0,
      down: 0,
      items: [],
      hidden: [],
    });
  }
  const set = sets.get(key);
  if (browseHidden) { /* not counted in browse */ }
  else if (item.kind === "sealed") set.sealed += 1;
  else set.single += 1;
  const catalogPrice = money(item.price) ? Number(item.price) : null;
  let price = catalogPrice;
  let ceilingLabel = "";
  if (item.kind === "sealed" && price > 0) {
    const state = productPriceState({
      kind: "sealed",
      id: item.id,
      price,
      priceCeiling: ceilingByPid.get(Number(item.tcgplayerProductId)),
    });
    if (state.priceStatus === "checking") {
      price = null;
      ceilingLabel = state.label;
    }
  }
  if (price && !browseHidden) set.priced += 1;
  const histRaw = histFor(item.tcgplayerProductId);
  // Chart line only, every kind (sealed and singles): earlier fan-site days before our first own day.
  // Own days win on overlap. Movers, reads and signals keep histRaw.
  const filled = withFill(histRaw, FILL.get(Number(item.tcgplayerProductId)));
  if (filled.fillTo) fillProducts += 1;
  // hist stays our own days only, so every read and signal built from buckets is unchanged.
  const hist = chartSeries(histRaw);
  const fillHist = filled.fillTo ? filled.points.filter((p) => p[0] < filled.fillTo) : [];
  rawById.set(item.id, histRaw);
  const prevP = hist.length >= 2 ? hist[hist.length - 2][1] : null;
  const pct = price ? changePct(prevP, price) : null;
  if (pct > 0) set.up += 1;
  else if (pct < 0) set.down += 1;
  const artist = artistById.get(item.id) || null;
  const pid = BAD_IMAGE.has(Number(item.tcgplayerProductId)) ? null : item.tcgplayerProductId;
  const printings = item.kind === "sealed" ? [] : cardPrintings(item, versionsOf.get(item.id), catalog.asOf);
  (browseHidden ? set.hidden : set.items).push({
    id: item.id,
    name: pretty(item.name),
    num: item.number || "",
    kind: item.kind === "sealed" ? "sealed" : "single",
    subtype: item.subtype || null,
    rarity: item.rarity || "",
    ...(item.kind === "sealed" ? {} : { art: artType({ ...item, num: item.number || "", kind: "single" }) }),
    ...(() => {
      const tags = variantTags({ ...item, set: set.name }, { subtypes: subtypesById.get(item.id) });
      const cx = costcoById.get(item.id);
      if (cx && !tags.includes("Costco exclusive")) tags.push("Costco exclusive");
      // eBay asks are never shown as a price. A Costco item with no TCGplayer price says checking.
      const ask = null;
      return {
        ...(tags.length ? { tags } : {}),
        ...(cx ? { exclusive: "Costco", region: cx.region || "US", contents: cx.contents || "" } : {}),
        ...(ask ? { askPrice: ask, priceSource: "eBay asking prices" } : {}),
        ...(cx && !money(item.price) && !ask ? { priceStatus: "checking" } : {}),
        ...(ceilingLabel ? { priceStatus: "checking", priceLabel: ceilingLabel } : {}),
      };
    })(),
    price,
    printing: item.printing || null,
    groupId: Number.isInteger(Number(item.groupId)) ? Number(item.groupId) : null,
    homeGroupId: Number.isInteger(Number(set.groupId)) ? Number(set.groupId) : null,
    ownSet: pretty(item.set || ""),
    ...(printings.length ? { printings } : {}),
    pid,
    artist,
    pct,
    hist,
    ...(filled.fillTo ? { fillTo: filled.fillTo, fillSource: filled.fillKey, fillHist } : {}),
    low: lowByPid.get(Number(item.tcgplayerProductId)) || null,
    scan: cataloguePath(catalogueImages, item.id),
    versions: versionsOf.get(item.id) || [],
    sold: null,
    ...(fold ? { section: fold.section } : {}),
  });
}

assertWritable({ itemCount: items.length, setCount: sets.size });
console.log(JSON.stringify({ chartFillProducts: fillProducts }));

await mkdir(join(OUT, "sets"), { recursive: true });
await mkdir(join(OUT, "buckets"), { recursive: true });
await mkdir(join(OUT, "artists"), { recursive: true });

function indexLine(list) {
  return indexLineFull(list, { gapDays: CATALOG_GAP_DAYS }).points;
}

const setIndex = [];
const quarantined = [];
const buckets = new Map();
const search = [];
let pricedSingles = 0;
let pricedSealed = 0;
let heldIds = new Set();
try {
  const holdPath = join(ROOT, "research/assets/public/price-hold.json");
  const holdDoc = JSON.parse(await readFile(holdPath, "utf8"));
  const modernIds = new Set();
  for (const set of sets.values()) {
    const rel = String(set.release || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rel) || isVintageRelease(rel)) continue;
    for (const it of set.items) if (it.kind === "single" && it.id) modernIds.add(it.id);
  }
  const live = liveHoldDoc(holdDoc, await loadCheckIds(join(ROOT, "research/assets/public/feed/rating")), (id) => modernIds.has(id));
  if (live.released.length) {
    await writeFile(holdPath, JSON.stringify(live.doc));
    console.log(JSON.stringify({ priceHold: { released: live.released.length } }));
  }
  heldIds = new Set(Object.keys(live.doc.ids || {}));
} catch { heldIds = new Set(); }
try {
  const registered = await registerMissingSets({
    root: ROOT,
    sets: [...sets.values()].map((set) => ({ slug: set.slug, name: set.name })),
    logos: setLogos,
  });
  if (registered.registered.length || registered.flagged.length) {
    console.log(JSON.stringify({ setLogos: { registered: registered.registered, flagged: registered.flagged.length } }));
  }
  for (const slug of registered.registered || []) {
    const row = setLogos[slug];
    const path = row && typeof row.logo === "string" ? row.logo.trim() : "";
    if (!/^\/img\/[A-Za-z0-9._-]+\/logo\.png$/.test(path)) continue;
    catalogueImages[slug] = path;
    if (row.setId) catalogueImages[row.setId] = path;
    for (const [key, other] of Object.entries(setLogos)) {
      if (other && other.slug === slug) catalogueImages[key] = path;
    }
  }
} catch (err) {
  console.error(`set logo register skipped: ${String(err.message || err).slice(0, 200)}`);
}
for (const set of sets.values()) {
  for (const it of set.items) {
    if (it.kind !== "single" || !heldIds.has(it.id)) continue;
    it.price = null;
    it.priceStatus = "checking";
    if (Array.isArray(it.printings)) {
      it.printings = it.printings.map((p) => (p && Number(p.price) > 0 ? { ...p, price: null, status: "checking" } : p));
    }
  }
  const heatDenom = set.up + set.down;
  void heatDenom;
  const pricedSinglesInSet = set.items.filter((it) => it.kind === "single" && it.price).sort((a, b) => b.price - a.price);
  pricedSinglesInSet.forEach((it, i) => { it.rank = i + 1; it.of = pricedSinglesInSet.length; });
  const also = pricedSinglesInSet.slice(0, 4).map((it) => ({ id: it.id, name: it.name }));
  // Sealed pages relate to other sealed products from the same set, not singles.
  const alsoSealed = set.items.filter((it) => it.kind === "sealed" && it.price).sort((a, b) => b.price - a.price).slice(0, 7).map((it) => ({ id: it.id, name: it.name }));
  for (const it of set.items) it.also = (it.kind === "sealed" && alsoSealed.length > 1 ? alsoSealed : also).filter((x) => x.id !== it.id).slice(0, it.kind === "sealed" ? 6 : 3);
  const logo = await logoFor(set.slug);
  if (await shouldQuarantine(ROOT, logo)) {
    quarantined.push(quarantineEntry(set));
    console.log(`quarantine: ${set.slug}: ${QUARANTINE_REASON}`);
    await unlink(join(OUT, "sets", `${set.slug}.json`)).catch(() => {});
    continue;
  }
  const row = {
    slug: set.slug,
    name: set.name,
    era: set.era,
    release: set.release,
    single: set.single,
    sealed: set.sealed,
    priced: set.priced,
    ...(logo ? { logo } : {}),
  };
  // Set value: sum of TCGplayer market on the priced singles, whole dollars.
  const value = Math.round(pricedSinglesInSet.reduce((sum, it) => sum + Number(it.price || 0), 0));
  if (value > 0) row.value = value;
  setIndex.push(row);
  // Chart line only: the sealed index may run back through fan-site days (fillHist).
  const line = (kind) => indexLine(set.items.filter((it) => it.kind === kind && it.priceStatus !== "checking").map((it) => (it.fillHist?.length ? { ...it, hist: [...it.fillHist, ...it.hist] } : it)));
  const topChase = set.items.filter((it) => it.kind === "single" && it.price && /illustration|special illustration|hyper|secret|ultra|rainbow/i.test(it.rarity || "")).sort((a, b) => b.price - a.price)[0] || null;
  const done = completionCounts(set.items);
  const body = {
    ...row,
    cards: done.cards,
    printings: done.printings,
    source: "TCGplayer market",
    asOf: catalog.asOf,
    singleIndex: line("single"),
    sealedIndex: line("sealed"),
    ...(() => { const f = set.items.filter((it) => it.kind === "sealed" && it.fillTo).map((it) => it.fillTo).sort(); return f.length ? { sealedFillTo: f.at(-1), fillNote: "Earlier days come from public fan-site data (PokeVizInvestor, TCGplayer market)." } : {}; })(),
    sealedLine: pickSealedLine(set.items, set.name),
    chaseLine: topChase ? { id: topChase.id, name: topChase.name, price: topChase.price, pid: topChase.pid } : null,
    items: set.items,
  };
  await writeFile(join(OUT, "sets", `${set.slug}.json`), JSON.stringify(body));
  for (const item of set.items) {
    if (item.price && item.kind === "single") pricedSingles += 1;
    if (item.price && item.kind === "sealed") pricedSealed += 1;
    const card = { ...item, set: set.name, setSlug: set.slug, release: set.release || null, source: "TCGplayer market", asOf: catalog.asOf };
    const b = bucketOf(item.id);
    if (!buckets.has(b)) buckets.set(b, []);
    buckets.get(b).push(card);
    search.push([item.id, item.name, set.name, item.num || "", item.artist || "", item.kind, item.price || 0, set.slug, item.rarity || "", ...(item.tags?.length ? [item.tags] : [])]);
  }
  // browse:false sealed rows keep their product page data (buckets) but are
  // not in the set list, search, feed, or counts.
  for (const item of set.hidden) {
    const card = { ...item, set: set.name, setSlug: set.slug, release: set.release || null, source: "TCGplayer market", asOf: catalog.asOf, browse: false };
    const b = bucketOf(item.id);
    if (!buckets.has(b)) buckets.set(b, []);
    buckets.get(b).push(card);
  }
}
setIndex.sort((a, b) => a.era.localeCompare(b.era) || a.name.localeCompare(b.name));
await mkdir(join(ROOT, "data/derived"), { recursive: true });
await writeFile(join(ROOT, "data/derived/set-quarantine.json"), JSON.stringify({
  asOf: catalog.asOf || "",
  note: "Sets left out of this publish because they have no logo file and no tile. No placeholder was written.",
  sets: quarantined,
}, null, 2) + "\n");
const heldSlugs = new Set(quarantined.map((row) => row.slug));
for (const [b, rows] of buckets) {
  await writeFile(join(OUT, "buckets", `${b}.json`), JSON.stringify(rows));
}
const sparkOut = await writeSparks(OUT, catalog.asOf);
console.log(`sparks: ${sparkOut.rows} series in ${sparkOut.files} files, as of ${sparkOut.asOf}`);

const byId = new Map(items.map((item) => [item.id, item]));
const histById = new Map();
const pidById = new Map();
for (const set of sets.values()) {
  for (const it of set.items) {
    histById.set(it.id, it.hist || []);
    pidById.set(it.id, it.pid || null);
  }
}
const artistIndex = [];
for (const [name, ids] of [...artistGroups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
  const unique = [...new Set(ids)];
  const aSlug = slug(name);
  if (!aSlug) continue;
  const cards = [];
  for (const id of unique) {
    const item = byId.get(id);
    if (!item) continue;
    const key = homeKey(item);
    if (heldSlugs.has(setSlug.get(key) || "")) continue;
    const price = money(item.price) ? Number(item.price) : null;
    cards.push({
      id: item.id,
      name: pretty(item.name),
      set: pretty(homeSetName(item)),
      setSlug: setSlug.get(key),
      num: item.number || "",
      price,
      pid: pidById.get(item.id) || null,
      hist: histById.get(item.id) || [],
    });
  }
  if (!cards.length) continue;
  artistIndex.push({ slug: aSlug, name: pretty(name), count: cards.length });
  const artistLine = indexLineFull(cards);
  await writeFile(join(OUT, "artists", `${aSlug}.json`), JSON.stringify({
    name: pretty(name),
    slug: aSlug,
    source: "illustrator credit from pokemontcg.io, price from TCGplayer market",
    index: artistLine.points,
    indexCards: artistLine.cards,
    indexNote: `Value-weighted: each day is the sum of today's prices over the sum of the same cards' prices on the last real day. ${artistLine.cards} of ${cards.length} cards used (priced on both days, at least 8 cards a day). Days with no price file are gaps.`,
    cards,
  }));
}

const published = [...sets.values()].filter((set) => !heldSlugs.has(set.slug));
const counts = {
  asOf: catalog.asOf,
  source: "TCGplayer market",
  items: published.reduce((n, set) => n + set.items.length, 0),
  single: published.reduce((n, set) => n + set.single, 0),
  sealed: published.reduce((n, set) => n + set.sealed, 0),
  slab: 0,
  sets: setIndex.length,
  priced: published.reduce((n, set) => n + set.priced, 0),
  artists: artistIndex.length,
  artistCards: 0,
  artistNote: "",
  sealedNote: "Sealed means the box, tin, pack, or collection. Cards are singles, including trainer-kit cards and the cards inside a world championship deck. Those cards used to be counted as sealed (the old figure was 2,998). No sealed name is repeated in one set.",
  soldNote: "No sold list is in this catalog. A sold price is shown only when one is stored. The price on a card is TCGplayer market, not a sold price.",
  ebaySealedTracked: null,
  browseHiddenSealed: browseHiddenCount,
};
const singleN = counts.single;
const credited = published.reduce((n, set) => n + set.items.filter((it) => it.kind === "single" && it.artist).length, 0);
counts.artistCards = credited;
counts.artistNote = `Illustrator credits come from the card catalogue and the card index, when the name and the set agree. ${credited.toLocaleString("en-US")} of ${singleN.toLocaleString("en-US")} singles have a credit. Not every card has one.`;
let priorUpdatedAt = null;
try {
  const priorCounts = await read("research/assets/public/counts.json");
  if (priorCounts && typeof priorCounts.updatedAt === "string") priorUpdatedAt = priorCounts.updatedAt;
} catch { /* no previous line */ }
let priceDoc = null;
try { priceDoc = await read("data/sealed-prices.json"); } catch { /* no price file */ }
const lineAt = nextCountsUpdatedAt(priceDoc, priorUpdatedAt);
if (lineAt) counts.updatedAt = lineAt;
await writeFile(join(OUT, "counts.json"), JSON.stringify(counts, null, 1) + "\n");
await writeFile(join(OUT, "sets.json"), JSON.stringify({ asOf: catalog.asOf, source: "TCGplayer market", sets: setIndex }));
await writeFile(join(OUT, "artists.json"), JSON.stringify({ asOf: catalog.asOf, note: counts.artistNote, artists: artistIndex }));
await writeFile(join(OUT, "search-lite.json"), JSON.stringify(search));

function stockImage(item) {
  const path = cataloguePath(catalogueImages, item && item.id);
  if (!path) return "";
  if (path.startsWith("/cards/")) return "https://raw.githubusercontent.com/Tbaker-maker/Catchem-data/main/research/assets" + path;
  const m = path.match(/^\/(?:img|thumb)\/([A-Za-z0-9]+)\/([A-Za-z0-9._-]+)$/);
  if (!m) return "";
  const file = /\.[A-Za-z0-9]+$/.test(m[2]) ? m[2] : m[2] + "_hires.png";
  return "/data/editor/tcg/" + m[1] + "/" + file;
}
const flat = [];
for (const set of sets.values()) {
  for (const item of set.items) flat.push([item, set]);
}
let hist30 = 0;
let hist90 = 0;
const qualified = [];
const launchFalls = new Set();
for (const [item, set] of flat) {
  const raw = rawById.get(item.id) || item.hist || [];
  if (raw.length >= 30) hist30 += 1;
  if (raw.length >= 90) hist90 += 1;
  const kind = item.kind === "sealed" ? "sealed" : "single";
  const move = bestMove(raw, kind);
  if (!move || move.from < 5 || move.to < 5) continue;
  const year = Number(String(set.release || "").slice(0, 4)) || null;
  const chart = item.hist || [];
  const read = {
    id: `move-${item.id}`,
    type: "mover",
    kind,
    set: set.name,
    setSlug: set.slug,
    name: pretty(item.name),
    year,
    price: move.to,
    fromPrice: move.from,
    changePct: move.pct,
    windowDays: move.window,
    fromDate: move.fromDate,
    toDate: move.toDate,
    chartWindow: `${move.window} days, ${move.fromDate} to ${move.toDate}`,
    source: `TCGplayer market, ${move.toDate}`,
    asOf: move.toDate,
    history: chart.map((pt) => pt[1]),
    hist: chart,
    rawHist: raw,
    image: stockImage(item),
    href: kind === "sealed" ? `/p/${item.id}` : `/c/${item.id}`,
    number: item.num || "",
    rarity: item.rarity || "",
    ...(item.tags?.length ? { tags: item.tags } : {}),
    artist: illustratorCredit(item.artist),
    release: set.release || "",
    score: Math.round(Math.abs(move.to - move.from) * 100) / 100,
  };
  if (/ebayimg|i\.ebayimg/i.test(read.image || "")) read.image = "";
  if (move.pct < 0 && inLaunchWindow(move.fromDate, launchDay(set.release, raw, dailyStart))) launchFalls.add(read.id);
  qualified.push(read);
}
qualified.sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name)));
console.log(`history >=30 ${hist30} >=90 ${hist90} qualifying ${qualified.length}`);
const candidates = qualified;
const movers = qualified;

let ebayTracked = 0;
let legacyTape = [];
const redirects = { products: {}, sets: {} };
try {
  const tape = await read("data/sealed-prices.json");
  legacyTape = tape.products || [];
  ebayTracked = legacyTape.filter((p) => p.dataStatus === "live").length;
  // Sealed products link by TCGplayer productId only (tcgPlayerId on
  // data/sealed-products.json). No name matching.
  const sealedRows = await read("data/sealed-products.json").catch(() => []);
  const pidBySealed = new Map();
  for (const row of Array.isArray(sealedRows) ? sealedRows : []) {
    const pid = String(row?.tcgPlayerId ?? "");
    if (row?.id && /^\d+$/.test(pid)) pidBySealed.set(row.id, Number(pid));
  }
  const byPid = new Map();
  for (const item of items) {
    if (item.kind === "sealed" && Number(item.tcgplayerProductId) > 0) byPid.set(Number(item.tcgplayerProductId), item);
  }
  const setVotes = new Map();
  const linkIds = new Set([...(tape.products || []).map((p) => p?.id), ...pidBySealed.keys()]);
  for (const id of linkIds) {
    const p = (tape.products || []).find((row) => row?.id === id) || { id, setId: (Array.isArray(sealedRows) ? sealedRows : []).find((row) => row?.id === id)?.setId };
    const hit = byPid.get(pidBySealed.get(id));
    if (!hit) continue;
    redirects.products[p.id] = `/p/${hit.id}`;
    const setKey = homeKey(hit);
    const slugHit = setSlug.get(setKey);
    if (p.setId && slugHit) {
      if (!setVotes.has(p.setId)) setVotes.set(p.setId, new Map());
      const m = setVotes.get(p.setId);
      m.set(slugHit, (m.get(slugHit) || 0) + 1);
    }
  }
  // A combined all-arts row (one product split per art, Tyler 2026-10-10)
  // has no productId of its own. Its old URL goes to its first art row that
  // links by productId, so /p/<parent> keeps working and nothing is guessed.
  for (const row of Array.isArray(sealedRows) ? sealedRows : []) {
    if (!row?.combinedArts || redirects.products[row.id]) continue;
    const first = (row.arts || []).find((artId) => redirects.products[artId]);
    if (first) redirects.products[row.id] = redirects.products[first];
  }
  for (const [setId, m] of setVotes) {
    const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best) redirects.sets[setId] = `/sets/${best[0]}`;
  }
} catch { /* id map is optional */ }
// Catalogue-only card URLs (/c/ecard2-H29) go to the nightly product, so the
// page shows tonight's price, never the catalogue's import snapshot.
try {
  const singles = [];
  for (const set of sets.values()) for (const it of set.items) if (it.kind === "single") singles.push(it);
  let linked = 0;
  for (const [cid, id] of Object.entries(catalogueProductMap(catalogue.cards || {}, singles))) {
    if (redirects.products[cid]) continue;
    redirects.products[cid] = `/c/${id}`;
    linked += 1;
  }
  console.log(JSON.stringify({ catalogueRedirects: linked }));
} catch (err) { console.error(`catalogue redirects skipped: ${String(err.message || err).slice(0, 200)}`); }

// Sealed redirects are id-only (see above). The old name/subtype hint
// fallback picked a product by name and is gone.

for (const set of sets.values()) {
  if (heldSlugs.has(set.slug)) continue;
  const bare = slug(String(set.raw || "").replace(/^[^:]+:\s*/, ""));
  if (bare && bare !== set.slug && !redirects.sets[bare]) redirects.sets[bare] = `/sets/${set.slug}`;
}
const OLD_SETS = {
  base1: "base-set",
  base2: "jungle",
  base3: "fossil",
  base4: "base-set-2",
  base5: "team-rocket",
  bw1: "black-and-white",
  det1: "detective-pikachu",
  neo1: "neo-genesis",
  hgss1: "heartgold-soulsilver",
  sm8: "sm-lost-thunder",
  sm9: "sm-team-up",
  sm1: "sm-base-set",
  swsh5: "swsh05-battle-styles",
  xy12: "xy-evolutions",
};
for (const [from, to] of Object.entries(OLD_SETS)) {
  if (!redirects.sets[from]) redirects.sets[from] = `/sets/${to}`;
}
for (const [gid, fold] of FOLD_GROUPS) {
  const childName = setNameByGroup.get(gid);
  const parentName = setNameByGroup.get(fold.parent);
  const parentSlug = parentName ? setSlug.get(`${fold.parent}|${parentName}`) : "";
  const childSlug = childName ? slug(childName) : "";
  if (childSlug && parentSlug && childSlug !== parentSlug) {
    redirects.sets[childSlug] = `/sets/${parentSlug}#${slug(fold.section)}`;
    const bare = slug(String(childName).replace(/^[^:]+:\s*/, ""));
    if (bare && bare !== childSlug) redirects.sets[bare] = `/sets/${parentSlug}#${slug(fold.section)}`;
    await unlink(join(OUT, "sets", `${childSlug}.json`)).catch(() => {});
  }
}

const watchReads = [];
let scoredReceipts = { scored: 0, hits: 0, misses: 0, hitRate: null };
try {
  const log = await read("research/pulse/watch-log.json");
  const heat = await read("data/heat-history.json").catch(() => []);
  const sealed = await read("data/sealed-prices.json").catch(() => ({ products: [] }));
  const sealedNow = new Map((sealed.products || []).map((p) => [p.id, p.priceMedian]));
  const scored = scoreWatch({ entries: log.entries || [], heat, sealedNow });
  const pub = publicReceipts(scored);
  watchReads.push(...pub.rows);
  scoredReceipts = { scored: pub.scored, hits: pub.hits, misses: pub.misses, hitRate: pub.hitRate };
} catch { /* receipts stay empty if the log is missing */ }

let updatedAt = null;
// Movers, the feed, and the indexes are TCGplayer market (catalog.asOf). No hour is stored on that file, so this clock stays empty rather than borrowing the PPT run.
counts.ebaySealedTracked = ebayTracked;
await writeFile(join(OUT, "counts.json"), JSON.stringify(counts, null, 1) + "\n");

const feedItems = [];
for (const [item, set] of flat) {
  if (item.priceStatus === "checking") continue;
  const raw = rawById.get(item.id) || item.hist || [];
  if (raw.length < 2) continue; // feedWindow decides which windows exist
  const kind = item.kind === "sealed" ? "sealed" : "single";
  feedItems.push({
    id: item.id,
    name: pretty(item.name),
    set: set.name,
    setSlug: set.slug,
    kind,
    number: item.num || item.number || "",
    price: money(item.price) ? Number(item.price) : (raw.at(-1)?.[1] || 0),
    release: set.release || "",
    hist: raw,
    href: kind === "sealed" ? `/p/${item.id}` : `/c/${item.id}`,
    image: stockImage(item),
  });
}
// After build-feed.mjs has run (the released-holds rebuild), reads.json and feed/
// are build-feed's. publishFeed here would put back the bare price lead.
const keepFeed = bundleKeepsFeed(process.env);
if (!keepFeed) {
  const logFile = process.env.LEARNING_LOG || "";
  const priorCalls = logFile ? await readCallLog(logFile) : [];
  const feedResult = await publishFeed({
    items: feedItems,
    prior: priorCalls,
    prices: new Map(items.filter((item) => Number(item.price) > 0 && item.id).map((item) => [item.id, Number(item.price)])),
    asOf: catalog.asOf,
    updatedAt,
    outDir: OUT,
    logFile: logFile || null,
    shelf: await readShelfFile(process.env.SHELF_LOG || join(ROOT, "data/learning/shelf.jsonl")),
    gapPids: [...GAP_IMAGE],
    rewriteDir: join(ROOT, "data/learning/path-rewrites"),
    root: ROOT,
  });
  console.log(`feed catalogue ${feedResult.count} logged +${feedResult.logged.added}`);
} else {
  console.log("feed catalogue kept: build-feed.mjs already wrote reads.json and feed/");
}

const splitMovers = (kind) => {
  const rows = movers.filter((row) => row.kind === kind && row.price >= 20 && !heldIds.has(String(row.id || "").replace(/^(?:heating|cooling|mover|move)-/, ""))).map(moverRow);
  return {
    rising: rows.filter((row) => row.changePct > 0).slice(0, 40),
    falling: rows.filter((row) => row.changePct < 0 && !launchFalls.has(`move-${row.id}`)).slice(0, 40),
  };
};
const singleMove = splitMovers("single");
const sealedMove = splitMovers("sealed");
await writeFile(join(OUT, "movers.json"), JSON.stringify({
  asOf: catalog.asOf,
  updatedAt,
  note: MOVERS_NOTE,
  singles: singleMove.rising.concat(singleMove.falling).slice(0, 50),
  sealed: sealedMove.rising.concat(sealedMove.falling).slice(0, 50),
  singlesRising: singleMove.rising,
  singlesFalling: singleMove.falling,
  sealedRising: sealedMove.rising,
  sealedFalling: sealedMove.falling,
  slabs: [],
}, null, 1) + "\n");

const receiptPub = scoredReceipts;
let priorPublic = null;
try { priorPublic = JSON.parse(await readFile(join(OUT, "receipts.json"), "utf8")); } catch { priorPublic = null; }
let priorAccuracy = null;
try { priorAccuracy = JSON.parse(await readFile(join(OUT, "accuracy.json"), "utf8")); } catch { priorAccuracy = null; }
const scoredDoc = {
  asOf: catalog.asOf,
  updatedAt,
  note: "A hit means the next stored price moved the same way as the price we wrote down. A miss moved the other way. A hit rate stays hidden until 20 calls are scored. These are not sold prices.",
  hitRate: receiptPub.hitRate,
  scored: receiptPub.scored,
  hits: receiptPub.hits,
  misses: receiptPub.misses,
  rows: watchReads,
};
const accuracyRows = watchReads.filter((row) => row.result === "hit" || row.result === "miss").map((row) => ({
  name: row.name, result: row.result, date: row.asOf,
}));
const accuracyDoc = {
  asOf: catalog.asOf,
  updatedAt,
  scored: receiptPub.scored,
  hits: receiptPub.hits,
  misses: receiptPub.misses,
  hitRate: receiptPub.hitRate,
  note: "Scored only when a direction was written down first and a later price exists. A hit rate stays hidden until 20. Crowd votes are not in this file. No sold list is in this catalog.",
  rows: accuracyRows,
};
const stored = await storePrivateReceipts({
  root: ROOT,
  doc: scoredDoc,
  token: process.env.PRIVATE_DATA_TOKEN || "",
  priorPublic,
  accuracyDoc,
  priorAccuracy,
});
console.log(`private receipts: appended ${stored.appended} lines ${stored.lines} accuracy ${stored.accuracyLines} ${stored.reason || (stored.pushed ? "pushed" : "local")}`);
await writeFile(join(OUT, "receipts.json"), JSON.stringify({
  asOf: catalog.asOf,
  updatedAt,
  note: "Scored calls are kept in the private scorecard. This file has no rows.",
  hitRate: null,
  scored: 0,
  hits: 0,
  misses: 0,
  rows: [],
}, null, 1) + "\n");

const allItems = [...sets.values()].flatMap((set) => set.items);
await writeFile(join(OUT, "indexes.json"), JSON.stringify({
  asOf: catalog.asOf,
  updatedAt,
  source: "TCGplayer market, daily",
  note: "Chain-linked value-weighted index: each day is the sum of today's prices over the sum of the same cards' prices on the last real day. Singles and sealed are separate. Two days is not a month.",
  singles: indexLine(allItems.filter((it) => it.kind === "single" && it.priceStatus !== "checking")),
  sealed: indexLine(allItems.filter((it) => it.kind === "sealed")),
}, null, 1) + "\n");
const indexDoc = JSON.parse(await readFile(join(OUT, "indexes.json"), "utf8"));
if (!Array.isArray(indexDoc.singles) || !indexDoc.singles.length || !Array.isArray(indexDoc.sealed) || !indexDoc.sealed.length) {
  console.error("index wrote nothing");
  process.exit(1);
}

await writeFile(join(OUT, "redirects.json"), JSON.stringify(redirects));
await copyFile(new URL("./lib/collector-search.mjs", import.meta.url), join(OUT, "search-rank.mjs"));

await writeFile(join(OUT, "accuracy.json"), JSON.stringify({
  asOf: catalog.asOf,
  updatedAt,
  scored: 0,
  hits: 0,
  misses: 0,
  hitRate: null,
  note: "Scored calls are kept in the private scorecard. This file has no rows.",
  rows: [],
}, null, 1) + "\n");

for (const set of setIndex) {
  if (/sun & moon|^xy$|scarlet|sword|mega/i.test(set.era || "") && String(set.release || "").startsWith("1999")) {
    throw new Error(`${set.name} still shows ${set.release}`);
  }
}

const origin = "https://catchemtcg.com";
const chunks = [];
let buf = ["/", "/feed", "/feed/all", "/sets", "/board", "/artists", "/search", "/methodology"];
const pushUrl = (path) => {
  buf.push(path);
  if (buf.length >= 4500) { chunks.push(buf); buf = []; }
};
for (const set of setIndex) pushUrl(`/sets/${set.slug}`);
for (const artist of artistIndex) pushUrl(`/artists/${artist.slug}`);
for (const row of search) pushUrl(`${row[5] === "sealed" ? "/p/" : "/c/"}${row[0]}`);
if (buf.length) chunks.push(buf);
const files = [];
for (let i = 0; i < chunks.length; i++) {
  const name = `sitemap-${String(i).padStart(2, "0")}.xml`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${chunks[i].map((u) => `<url><loc>${origin}${u}</loc></url>`).join("\n")}\n</urlset>\n`;
  await writeFile(join(OUT, name), xml);
  files.push(name);
}
const indexXml = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.map((f) => `<sitemap><loc>${origin}/${f}</loc></sitemap>`).join("\n")}\n</sitemapindex>\n`;
await writeFile(join(OUT, "sitemap.xml"), indexXml);

const publishedReads = JSON.parse(await readFile(join(OUT, "reads.json"), "utf8")).reads || [];
console.log(`public bundle: ${counts.items} items, ${counts.single} singles, ${counts.sealed} sealed, ${counts.sets} sets, ${counts.artists} artists, ${artistMatches} artist links, prize-pack versions ${linkedPrize.size}, ${publishedReads.length} reads, redirects ${Object.keys(redirects.products).length}, sitemaps ${files.length}`);

const priceOf = new Map();
for (const set of sets.values()) {
  for (const it of set.items) if (it.price) priceOf.set(it.id, it.price);
}
const mismatches = [];
for (const read of publishedReads) {
  const id = String(read.href || "").split("/").pop();
  const want = priceOf.get(id);
  if (want != null && Math.abs(want - Number(read.price)) > 0.009) mismatches.push(`${id} read ${read.price} vs ${want}`);
  if (/ebayimg|ebay\.com|images\.ebay/i.test(read.image || "")) mismatches.push(`${id} ebay image`);
}
for (const row of [...(singleMove?.rising || []), ...(sealedMove?.rising || [])]) {
  const id = String(row.href || "").split("/").pop();
  const want = priceOf.get(id);
  if (want != null && Math.abs(want - Number(row.price)) > 0.009) mismatches.push(`${id} mover ${row.price} vs ${want}`);
}
if (mismatches.length) {
  console.error(mismatches.slice(0, 12).join("\n"));
  console.error(`price or image mismatch (${mismatches.length}) before the feed rebuild`);
}
const promoDoc = await writePromoFile(ROOT);
console.log(`promos: ${promoDoc.count} priced, as of ${promoDoc.asOf}`);
