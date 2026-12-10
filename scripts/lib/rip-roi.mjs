// Rip value: expected contents of opening a sealed product vs its market price.
// History-based estimates from dated pull rates and our singles prices.
// Copy label: "Rip value". No buy/sell/invest/play/target wording.
import { banGuard } from "./copy-rules.mjs";
import { pricesForPool } from "./pull-rate-pools.mjs";

export const SIMS = 100000;
export const BULK_CARDS_PER_PACK = 9; // 10-card modern pack minus the rare slot
export const RARE_SLOT = 1;

// A rip median is current only when its price day is the file day.
// An older priceAsOf is the same gate rip reads already use. It is not today's price.
export function ripPriceCurrent(row, asOf) {
  const day = String(row && row.priceAsOf || "").slice(0, 10);
  const page = String(asOf || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{4}-\d{2}-\d{2}$/.test(page)) return false;
  return day >= page;
}

// The history file is named for the newest sealed price date in this build.
// The singles bucket date can be older. Writing into that older name replaces a past snapshot.
export function historyFileDay(rows, singlesAsOf = "") {
  let newest = "";
  for (const row of rows || []) {
    const day = String(row && row.priceAsOf || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day > newest) newest = day;
  }
  const fallback = String(singlesAsOf || "").slice(0, 10);
  if (!newest) return /^\d{4}-\d{2}-\d{2}$/.test(fallback) ? fallback : "";
  return newest;
}

// The price commit used to publish a rip file scored before the catalog fetch.
// A catalog day ahead of the rip day is that lag. Fail closed. Do not guess a day.
export function ripLagsCatalog(catalogAsOf, ripDay) {
  const cat = String(catalogAsOf || "").slice(0, 10);
  const rip = String(ripDay || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cat) || !/^\d{4}-\d{2}-\d{2}$/.test(rip)) return true;
  return cat > rip;
}

export function productPacksOk(product) {
  if (/\bhalf\b|\bdisplay\b|\bset of \d|\(set of|enhanced booster box/i.test(product.name || "")) return false;
  return true;
}

// Packs in an Elite Trainer Box, from Bulbapedia's Elite Trainer Box (TCG) page:
// 8 in Sword & Shield main sets, 10 in the special sets Champion's Path, Shining
// Fates, Pokemon GO and Crown Zenith, 9 from Scarlet & Violet on. Pokemon Center
// boxes: 8 in Chilling Reign (a factory error), 10 from Evolving Skies to Silver
// Tempest, 12 in Crown Zenith and Pokemon GO, 11 from Scarlet & Violet on.
// A set not listed here has no count. Celebrations is left out.
const ETB_SPECIAL = new Set(["swsh35", "swsh45", "pgo", "swsh12pt5"]);
const PC_ETB_TWELVE = new Set(["pgo", "swsh12pt5"]);
const SV_ON_EXTRA = new Set(["rsv10pt5", "zsv10pt5"]);
export function etbPacks(subtype, setIdRaw) {
  const setId = String(setIdRaw || "");
  if (subtype !== "etb" && subtype !== "pc-etb") return null;
  if (setId === "cel25") return null;
  const svOn = /^(sv|me)\d/.test(setId) || SV_ON_EXTRA.has(setId);
  const swsh = setId.match(/^swsh(\d+)$/);
  if (subtype === "etb") {
    if (ETB_SPECIAL.has(setId)) return 10;
    if (svOn) return 9;
    if (swsh) return 8;
    return null;
  }
  if (PC_ETB_TWELVE.has(setId)) return 12;
  if (svOn) return 11;
  if (setId === "swsh6") return 8;
  if (swsh && Number(swsh[1]) >= 7 && Number(swsh[1]) <= 12) return 10;
  return null;
}

export function packsFor(product) {
  if (!productPacksOk(product)) return null;

  const setId = String(product.setId || "");
  if (setId === "cel25") return null;
  if (product.subtype === "booster-pack") return 1;
  if (product.subtype === "booster-box") return 36;
  if (product.subtype === "booster-bundle") return 6;
  if (product.subtype === "etb" || product.subtype === "pc-etb") return etbPacks(product.subtype, setId);
  if (Number(product.packs) > 0) return Number(product.packs);
  return null;
}

export function median(xs) {
  const s = xs.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// One card from the pool. The mean counts a chase card. The median does not.
export function poolMean(xs) {
  const s = xs.filter((x) => Number.isFinite(x) && x > 0);
  if (!s.length) return null;
  return s.reduce((sum, n) => sum + n, 0) / s.length;
}

// An active price hold stays out of rip value. Unverified and vintage holds
// both stay out, the same as headlines and reads. A catalog price enters
// only when no hold remains. A null price is not counted as zero.
export function resolvedMarket(published, catalogItem, holdReason = "") {
  if (holdReason) return null;
  const price = Number(catalogItem?.price);
  const asOf = String(catalogItem?.asOf || "").slice(0, 10);
  if (price > 0 && /^\d{4}-\d{2}-\d{2}$/.test(asOf)) return { price, asOf };
  const pub = Number(published?.price);
  const pubDay = String(published?.asOf || "").slice(0, 10);
  if (pub > 0 && /^\d{4}-\d{2}-\d{2}$/.test(pubDay)) return { price: pub, asOf: pubDay };
  return null;
}

export function priceSingles(rows, catalogById, holdReasons = {}) {
  const singles = [];
  let asOf = "";
  const reasonOf = (id) => (holdReasons instanceof Map ? holdReasons.get(id) : holdReasons?.[id]) || "";
  for (const row of rows || []) {
    if (!row || row.kind === "sealed" || !row.setSlug) continue;
    const market = resolvedMarket(row, catalogById?.get?.(row.id) || null, reasonOf(row.id));
    if (!market) continue;
    if (market.asOf > asOf) asOf = market.asOf;
    singles.push({
      id: row.id,
      name: row.name || "",
      setSlug: row.setSlug,
      rarity: row.rarity || "",
      tags: row.tags || [],
      price: market.price,
      asOf: market.asOf,
      printing: row.printing || "",
    });
  }
  return { singles, asOf };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash32(text) {
  let h = 2166136261;
  for (const ch of String(text || "")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function fold(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Map sealed setId / set name → pull-rates setSlug via public sets list.
export function buildSetMaps(setsPub, pullRows) {
  const bySlug = new Map((setsPub.sets || []).map((s) => [s.slug, s]));
  const byFold = new Map();
  for (const s of setsPub.sets || []) {
    byFold.set(fold(s.name), s);
    const bare = fold(String(s.name || "").replace(/^[a-z0-9]+:\s*/i, ""));
    if (bare) byFold.set(bare, s);
    // logo /img/sv8/logo.png → setId sv8
    const m = String(s.logo || "").match(/\/img\/([^/]+)\//);
    if (m) byFold.set(fold(m[1]), s);
  }
  const pullSlugs = new Set(pullRows.map((r) => r.setSlug));
  return { bySlug, byFold, pullSlugs };
}

export function resolveSetSlug(product, maps) {
  if (product.setSlug && maps.bySlug.has(product.setSlug)) return product.setSlug;
  const hit = maps.byFold.get(fold(product.set))
    || maps.byFold.get(fold(String(product.set || "").replace(/^[a-z0-9]+:\s*/i, "")))
    || maps.byFold.get(fold(product.setId));
  return hit?.slug || "";
}

export function rarityPool(singles, setSlug, rarity, tag) {
  const out = [];
  for (const c of singles) {
    if (c.setSlug !== setSlug) continue;
    if (c.rarity !== rarity) continue;
    if (tag) {
      const tags = c.tags || [];
      const name = String(c.name || "");
      const ok = tags.includes(tag) || name.toLowerCase().includes(String(tag).toLowerCase());
      if (!ok) continue;
    }
    if (!(c.price > 0)) continue;
    out.push(c.price);
  }
  return out;
}

export function trimmedMean(xs, trim = 0.1) {
  const s = xs.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  if (s.length < 20) return median(s);
  const k = Math.floor(s.length * trim);
  const mid = s.slice(k, s.length - k);
  if (!mid.length) return median(s);
  return mid.reduce((sum, n) => sum + n, 0) / mid.length;
}

export function isPatternParallel(name) {
  return /\bpattern\)/i.test(String(name || ""));
}

export function bulkFloorForSet(singles, setSlug) {
  const prices = [];
  for (const c of singles) {
    if (c.setSlug !== setSlug) continue;
    if (c.rarity !== "Common" && c.rarity !== "Uncommon") continue;
    // Reverse Holofoil printings of C/UC count toward the bulk floor.
    // A pattern parallel (Poke Ball, Master Ball, Energy Symbol) is a rare
    // reverse slot, not one of the 9 bulk cards. With no published rate it is left out.
    if (isPatternParallel(c.name)) continue;
    if (!(c.price > 0)) continue;
    prices.push(c.price);
  }
  const med = median(prices);
  const mean = trimmedMean(prices);
  const raised = med != null && mean != null && prices.length >= 20 && mean >= med * 1.25;
  const round = (n) => (n == null ? null : Math.round(n * 100) / 100);
  return {
    perCard: round(mean),
    median: round(med),
    n: prices.length,
    cardsPerPack: BULK_CARDS_PER_PACK,
    raised,
    basis: prices.length >= 20
      ? "Trimmed mean of Common and Uncommon TCGplayer market prices on asOf (lowest and highest 10% set aside). The median is kept beside it. When the median sits well under that mean, the mean is the bulk value."
      : "Median of Common and Uncommon TCGplayer market prices on asOf. Fewer than 20 prices, so the trimmed mean is not used.",
  };
}

export function rareSlotAvg(singles, setSlug) {
  const prices = [];
  for (const c of singles) {
    if (c.setSlug !== setSlug) continue;
    if (c.rarity !== "Rare" && c.rarity !== "Holo Rare" && c.rarity !== "Double Rare") continue;
    if (c.price > 0) prices.push(c.price);
  }
  return { avg: median(prices), n: prices.length };
}

export function buildSlots(pullRows, singles, setSlug) {
  const slots = [];
  const sources = new Map();
  const setCards = singles.filter((c) => c.setSlug === setSlug);
  for (const r of pullRows.filter((row) => row.setSlug === setSlug)) {
    if (r.rip === false) continue;
    const pool = r.pool ? pricesForPool(setCards, r.pool) : rarityPool(singles, setSlug, r.rarity, r.tag || null);
    const avg = poolMean(pool);
    if (!(avg > 0) || !(r.pct > 0)) continue;
    const rate = Math.round((r.pct / 100) * 1e8) / 1e8;
    slots.push({
      rarity: r.rarity,
      tag: r.tag || null,
      articleRarity: r.articleRarity || r.rarity,
      rate,
      avgPrice: Math.round(avg * 100) / 100,
      nCards: pool.length,
      ev: Math.round(rate * avg * 10000) / 10000,
      sourceUrl: r.sourceUrl,
      published: r.published || r.dataAsOf || null,
    });
    if (r.sourceUrl) sources.set(r.sourceUrl, { url: r.sourceUrl, published: r.published || r.dataAsOf || null });
  }
  return { slots, sources: [...sources.values()] };
}

export function packEV(slots, bulk, rare) {
  const hits = slots.reduce((s, x) => s + x.ev, 0);
  const bulkEV = (bulk.perCard > 0 ? bulk.perCard * bulk.cardsPerPack : 0);
  const rareEV = rare.avg > 0 ? rare.avg * RARE_SLOT : 0;
  return {
    hits: Math.round(hits * 100) / 100,
    bulk: Math.round(bulkEV * 100) / 100,
    rare: Math.round(rareEV * 100) / 100,
    total: Math.round((hits + bulkEV + rareEV) * 100) / 100,
  };
}

// Monte Carlo over independent Bernoulli draws per published rarity rate.
// Each sim draws whether each slot hits, then adds that slot's mean price.
export function monteCarlo({ slots, bulk, rare, packs, productPrice, sims = SIMS, seed }) {
  const rnd = mulberry32(seed >>> 0);
  const packBulk = (bulk.perCard > 0 ? bulk.perCard * bulk.cardsPerPack : 0) + (rare.avg > 0 ? rare.avg : 0);
  const outcomes = new Float64Array(sims);
  let beats = 0;
  for (let i = 0; i < sims; i += 1) {
    let one = packBulk;
    for (const s of slots) {
      if (rnd() < s.rate) one += s.avgPrice;
    }
    const total = one * packs;
    outcomes[i] = total;
    if (total > productPrice) beats += 1;
  }
  const sorted = Float64Array.from(outcomes).sort();
  const mid = sims >> 1;
  const med = sims % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return {
    sims,
    beatChance: Math.round((beats / sims) * 1000) / 10,
    median: Math.round(med * 100) / 100,
  };
}

export function scoreProduct({ product, price, packs, slots, bulk, rare, promo = 0, seed }) {
  const pev = packEV(slots, bulk, rare);
  const contentsEV = Math.round((pev.total * packs + promo) * 100) / 100;
  const ev = Math.round((contentsEV - price) * 100) / 100;
  const roiPct = price > 0 ? Math.round(((contentsEV / price) - 1) * 1000) / 10 : null;
  const mc = monteCarlo({ slots, bulk, rare, packs, productPrice: price, seed });
  return {
    id: product.id,
    name: product.name,
    set: product.set,
    setId: product.setId || "",
    setSlug: product.setSlug || "",
    subtype: product.subtype,
    price,
    packs,
    promo,
    packEV: pev,
    contentsEV,
    ev,
    roiPct,
    beatChance: mc.beatChance,
    median: mc.median,
    sims: mc.sims,
    bulk,
    rareSlot: rare,
    slots: slots.map((s) => ({
      rarity: s.rarity, tag: s.tag, rate: s.rate, avgPrice: s.avgPrice, nCards: s.nCards, ev: s.ev,
      sourceUrl: s.sourceUrl, published: s.published,
    })),
  };
}

const RIP_BAN = banGuard("rip value");
export function bannedCopy(text) {
  return RIP_BAN.test(String(text || ""));
}
