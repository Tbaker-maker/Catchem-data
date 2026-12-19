// Builds data/derived/rip-roi.json (dated Rip value estimates) and a private ranking.
// Uses data/pull-rates.json when present; skips sets with no citable rate source.
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openPrivate } from "./lib/private-store.mjs";
import { productPriceState } from "./lib/price-trust.mjs";
import {
  buildSetMaps, resolveSetSlug, buildSlots, bulkFloorForSet, rareSlotAvg,
  packsFor, productPacksOk, scoreProduct, bannedCopy, historyFileDay, ripLagsCatalog, ripPriceCurrent, priceSingles, SIMS, BULK_CARDS_PER_PACK,
} from "./lib/rip-roi.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = async (p, d = null) => { try { return JSON.parse(await readFile(join(ROOT, p), "utf8")); } catch { return d; } };

const ALLOWED = new Set(["booster-pack", "booster-box", "booster-bundle", "etb", "pc-etb"]);

async function loadBucketRows() {
  const dir = join(ROOT, "research/assets/public/buckets");
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".json"));
  const rows = [];
  for (const f of files) {
    const doc = await J(`research/assets/public/buckets/${f}`, []);
    for (const r of doc || []) {
      if (r && r.kind !== "sealed" && r.setSlug) rows.push(r);
    }
  }
  return rows;
}

function productPrice(catalogByPid, sealedPrices, product) {
  const ceiling = product?.priceCeiling;
  const take = (price, asOf, source) => {
    if (!(Number(price) > 0)) return null;
    const state = productPriceState({ kind: "sealed", id: product.id, price, priceCeiling: ceiling });
    if (state.priceStatus === "checking") return { held: true, label: state.label };
    return { price, asOf, source };
  };
  const pid = Number(product.tcgPlayerId);
  if (pid > 0) {
    const cat = catalogByPid.get(pid);
    if (cat && cat.price > 0) return take(cat.price, String(cat.asOf || "").slice(0, 10), "TCGplayer market");
  }
  const sp = (sealedPrices.products || []).find((p) => p.id === product.id);
  if (sp?.priceMedian > 0) return take(sp.priceMedian, String(sp.asOf || sealedPrices.asOf || "").slice(0, 10), "sealed-prices median");
  return null;
}

const pull = await J("data/pull-rates.json", null);
if (!pull?.rows?.length) {
  console.error("rip-roi: data/pull-rates.json missing or empty");
  process.exit(1);
}
const prior = await J("data/derived/rip-roi.json", { rows: [] });
const priorIds = new Set((prior.rows || []).map((r) => r.id));

const setsPub = await J("research/assets/public/sets.json", { sets: [] });
const products = await J("data/sealed-products.json", []);
const sealedPrices = await J("data/sealed-prices.json", { products: [] });
const catalog = await J("data/catalog/tcgcsv-latest.json", { items: [] });
const catalogByPid = new Map();
const catalogById = new Map();
for (const item of catalog.items || []) {
  if (item?.id) catalogById.set(item.id, item);
  const pid = Number(item?.tcgplayerProductId);
  if (pid > 0) catalogByPid.set(pid, item);
}
const holdDoc = await J("research/assets/public/price-hold.json", { ids: {} });
const { singles, asOf: bucketAsOf } = priceSingles(await loadBucketRows(), catalogById, holdDoc.ids || {});
const maps = buildSetMaps(setsPub, pull.rows);
const ratesBySlug = new Map();
for (const r of pull.rows) {
  if (!ratesBySlug.has(r.setSlug)) ratesBySlug.set(r.setSlug, []);
  ratesBySlug.get(r.setSlug).push(r);
}

const skippedSets = [...(pull.noSource || [])];
const skippedNoMatch = [];
const skippedNoPacks = [];
const skippedNoPrice = [];
const skippedNoSlots = [];
const heldPriceIds = new Set();
const rows = [];
const sourceSet = new Map();

for (const product of products) {
  if (!ALLOWED.has(product.subtype)) continue;
  if (!productPacksOk(product)) continue;
  const setSlug = resolveSetSlug(product, maps);
  if (!setSlug || !ratesBySlug.has(setSlug)) {
    if (setSlug && maps.pullSlugs && !ratesBySlug.has(setSlug)) {
      // set known but no rates  -  already in noSource or not filled
    }
    if (!setSlug) skippedNoMatch.push({ id: product.id, set: product.set, setId: product.setId, note: "could not map to a pull-rate setSlug" });
    continue;
  }
  const packs = packsFor(product);
  if (!packs) {
    skippedNoPacks.push({ id: product.id, name: product.name, subtype: product.subtype, note: "no fixed pack count" });
    continue;
  }
  const priced = productPrice(catalogByPid, sealedPrices, product);
  if (priced?.held) {
    heldPriceIds.add(product.id);
    skippedNoPrice.push({ id: product.id, name: product.name, note: "Price being checked" });
    continue;
  }
  if (!priced) {
    skippedNoPrice.push({ id: product.id, name: product.name, note: "no market price" });
    continue;
  }
  // A product that was not already published needs a TCGplayer market price.
  // sealed-prices median is a different feed and is not labeled as TCGplayer.
  if (!priorIds.has(product.id) && priced.source !== "TCGplayer market") {
    skippedNoPrice.push({ id: product.id, name: product.name, note: "no TCGplayer market price" });
    continue;
  }
  const { slots, sources } = buildSlots(ratesBySlug.get(setSlug), singles, setSlug);
  if (!slots.length) {
    skippedNoSlots.push({ id: product.id, setSlug, note: "pull rows present but no priced rarity pool" });
    continue;
  }
  for (const s of sources) sourceSet.set(s.url, s);
  const bulk = bulkFloorForSet(singles, setSlug);
  if (!(bulk.perCard > 0)) {
    skippedNoSlots.push({ id: product.id, setSlug, note: "no Common/Uncommon prices for bulk floor" });
    continue;
  }
  const rare = rareSlotAvg(singles, setSlug);
  const scored = scoreProduct({
    product: { ...product, setSlug },
    price: priced.price,
    packs,
    slots,
    bulk,
    rare,
    promo: 0,
    seed: (product.id || "").split("").reduce((h, c) => ((h * 33) ^ c.charCodeAt(0)) >>> 0, 2166136261),
  });
  scored.priceAsOf = priced.asOf || bucketAsOf;
  scored.priceSource = priced.source;
  scored.label = "Rip value";
  scored.note = "History-based estimate from dated pull rates and TCGplayer market singles. Not a forecast.";
  if (bannedCopy(scored.note) || bannedCopy(scored.label)) throw new Error("banned copy in rip-roi row");
  rows.push(scored);
}

const dropPrior = (list) => list.filter((x) => !priorIds.has(x.id));

// Rescore products already in the file so a low bulk floor can move.
// A row that no longer scores stays as last published.
const freshById = new Map(rows.map((r) => [r.id, r]));
const seen = new Set();
const merged = [];
for (const old of prior.rows || []) {
  if (heldPriceIds.has(old.id)) continue;
  const next = freshById.get(old.id);
  merged.push(next || old);
  seen.add(old.id);
}
for (const row of rows) {
  if (!seen.has(row.id)) merged.push(row);
}

// A combined-arts parent beside its own art rows is the same physical
// product twice on /rip. The art rows carry the TCGplayer prices; the
// parent only ever gets the sealed-prices median. Drop the parent only
// when at least one of its art rows actually made the file, so a product
// whose arts do not score keeps its parent row exactly as today.
const artOfById = new Map(products.filter((p) => p.artOf).map((p) => [p.id, p.artOf]));
const parentsWithArtRows = new Set(
  merged.map((r) => artOfById.get(r.id)).filter(Boolean)
);
const deduped = merged.filter((r) => !parentsWithArtRows.has(r.id));
merged.length = 0;
merged.push(...deduped);
merged.sort((a, b) => (b.roiPct ?? -9999) - (a.roiPct ?? -9999) || (a.id < b.id ? -1 : 1));
rows.length = 0;
rows.push(...merged);

const asOf = bucketAsOf || pull.updated || pull.sourceDate || new Date().toISOString().slice(0, 10);
const stalePrice = rows.filter((row) => !ripPriceCurrent(row, asOf));
const currentRows = rows.filter((row) => ripPriceCurrent(row, asOf));
// A later sealed price date gets its own file. The singles date is left as it was.
const historyDay = historyFileDay(rows, asOf);
const catalogDay = String(catalog.asOf || "").slice(0, 10);
if (ripLagsCatalog(catalogDay, historyDay)) {
  console.error(`rip-roi: catalog day ${catalogDay || "missing"} is ahead of rip day ${historyDay || "missing"}. Not written.`);
  process.exit(1);
}
const doc = {
  asOf,
  label: "Rip value",
  note: "Expected contents of opening a pack or sealed product, minus the product price. History-based estimates from dated pull rates and our singles prices. Not advice.",
  method: {
    pullRates: "data/pull-rates.json. A row is written only when the source states the rate, with its link and date.",
    singles: "Catalog market price and day when no price hold is active. An unverified or vintage hold stays out. A card with no market price is left out. Names and pools come from the public buckets.",
    bulkFloor: `Trimmed mean of Common and Uncommon on asOf, times ${BULK_CARDS_PER_PACK} cards per pack. Under 20 prices, the median is used. The median is stored beside the mean.`,
    rareSlot: "Median Rare / Holo Rare / Double Rare in the set × 1 rare slot per pack.",
    hitSlot: "Mean of the priced cards in the published pool. The rate is any one of those cards. A card with no market price is left out. The median is not used.",
    packs: "booster-pack=1, booster-bundle=6, booster-box=36, ETB=9 (SWSH=8), PC-ETB same as ETB.",
    monteCarlo: `${SIMS} sims; each published rarity rate is an independent draw at that slot's mean price.`,
    promo: "Fixed promo/contents not yet in the sealed products file; promo=0 for this build.",
    copy: "Public label is Rip value. EV and ROI % are history-based estimates.",
    rerun: "Every product that still scores was rescored with the trimmed-mean bulk floor and a seeded Monte Carlo. A product that was not already in the file is included only when it has a TCGplayer market price. A daily history file is written beside this one.",
  },
  pullRatesUpdated: pull.updated || pull.sourceDate,
  count: currentRows.length,
  skipped: {
    noSourceCount: pull.noSourceCount ?? skippedSets.length,
    noSource: skippedSets,
    noSetMap: dropPrior(skippedNoMatch).slice(0, 200),
    noPacks: dropPrior(skippedNoPacks).slice(0, 100),
    noPrice: dropPrior(skippedNoPrice).slice(0, 100),
    noSlots: dropPrior(skippedNoSlots).slice(0, 100),
    stalePrice: stalePrice.slice(0, 100).map((row) => ({ id: row.id, priceAsOf: row.priceAsOf })),
  },
  sources: [...sourceSet.values()],
  ranking: currentRows.map((r, i) => ({
    rank: i + 1,
    id: r.id,
    name: r.name,
    set: r.set,
    subtype: r.subtype,
    price: r.price,
    packs: r.packs,
    contentsEV: r.contentsEV,
    ev: r.ev,
    roiPct: r.roiPct,
    beatChance: r.beatChance,
    median: r.median,
  })),
  rows: currentRows,
};

function scrub(v) {
  if (typeof v === "string") {
    if (v.includes("http://") || v.includes("https://")) return v.replaceAll("\u2014", "%E2%80%94");
    return v.replaceAll("\u2014", " - ");
  }
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, val] of Object.entries(v)) o[k] = scrub(val);
    return o;
  }
  return v;
}

await mkdir(join(ROOT, "data/derived/rip-history"), { recursive: true });
const publicDoc = scrub(doc);
await writeFile(join(ROOT, "data/derived/rip-roi.json"), JSON.stringify(publicDoc, null, 1) + "\n");
const history = {
  asOf: historyDay,
  label: "Rip value",
  count: publicDoc.rows.length,
  rows: publicDoc.rows.map((r) => ({
    id: r.id,
    contentsEV: r.contentsEV,
    price: r.price,
    priceAsOf: r.priceAsOf ?? null,
    bulkPerCard: r.bulk?.perCard ?? null,
    bulkMedian: r.bulk?.median ?? null,
    bulkRaised: r.bulk?.raised === true,
    packs: r.packs,
  })),
};
await writeFile(join(ROOT, "data/derived/rip-history", `${historyDay}.json`), JSON.stringify(history, null, 1) + "\n");

// Private ranking (full detail). Local data/private or catchem-data-private when token set.
const token = process.env.PRIVATE_DATA_TOKEN || "";
const store = await openPrivate({ root: ROOT, token });
await mkdir(join(store.dir, "rip-roi"), { recursive: true });
const privateDoc = {
  asOf,
  label: "Rip value (private ranking)",
  note: doc.note,
  top15: rows.slice(0, 15),
  bottom10: rows.slice(-10).reverse(),
  all: rows,
  skipped: doc.skipped,
  sources: doc.sources,
};
await writeFile(join(store.dir, "rip-roi", `${asOf}.json`), JSON.stringify(scrub(privateDoc), null, 1) + "\n");
await writeFile(join(store.dir, "rip-roi", "latest.json"), JSON.stringify(scrub(privateDoc), null, 1) + "\n");
const pushed = await store.close([`rip-roi/${asOf}.json`, "rip-roi/latest.json"], `rip-roi ${asOf}: ${rows.length} products`);

const top15 = rows.slice(0, 15).map((r) => `${r.id} roi=${r.roiPct}% ev=${r.ev}`);
const bottom10 = rows.slice(-10).reverse().map((r) => `${r.id} roi=${r.roiPct}% ev=${r.ev}`);
console.log(JSON.stringify({
  ripRoi: {
    asOf,
    count: rows.length,
    skippedNoSource: pull.noSourceCount,
    privatePushed: Boolean(pushed?.pushed),
    privateReason: pushed?.reason || null,
    top15,
    bottom10,
  },
}, null, 1));
