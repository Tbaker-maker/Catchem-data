// Writes public signal chips. Rules come from catchem-data-private.
// The public file has the chip words and the as-of date only.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openPrivate } from "./lib/private-store.mjs";
import { readSignals } from "./lib/signal-chips.mjs";
import { mergeHistory } from "./lib/read-facts.mjs";
import { bucketPrintings, pidOf, priceDaysOnFile } from "./lib/price-days-on-file.mjs";
import { loadFillGuard, loadFillRows, selectFill, usableFill } from "./lib/fill-history.mjs";
import { likeForLikePoints } from "./lib/real-listing.mjs";
import { dropHeldChips, loadHeldIds, mentionsHeld } from "./lib/price-hold-skip.mjs";
import { loadListingIndex, loadReadFlags, loadReadThinData, thinReadBlock, withoutFlaggedReads, writeReadFlags } from "./lib/read-thin-data.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC = join(ROOT, "research/assets/public");

// Hist-long and the nightly spark are one series. The longer file alone is
// not "today": a September point must not be called today while the headline
// uses the October price. A step over 2.5x where the two files meet is a
// different printing, so those points are not joined.
export const JOIN_RATIO = 2.5;
export function pricePointsForChip(older, spark, asOf) {
  const long = Array.isArray(older) ? older : [];
  const night = Array.isArray(spark) ? spark : [];
  const end = String(asOf || "").slice(0, 10);
  const reaches = (pts) => pts.length && pts[pts.length - 1][0] === end;
  if (long.length && night.length) {
    const a = long[long.length - 1][1];
    const b = night[0][1];
    if (!(a > 0) || !(b > 0) || b / a > JOIN_RATIO || a / b > JOIN_RATIO) return reaches(night) ? night : [];
  }
  const joined = mergeHistory(long, night);
  return joined.length ? joined : (reaches(night) ? night : long);
}

// Every real dated series on file for one product, oldest layer first (hist-long,
// then the daily archive, then the nightly spark). A newer layer wins a shared
// day. A step over JOIN_RATIO where a layer starts means the older layers are a
// different printing, so they are dropped, and the points must still reach asOf.
export function layeredPricePoints(layers, asOf) {
  const end = String(asOf || "").slice(0, 10);
  let acc = [];
  let cut = false;
  for (const layer of layers) {
    const next = Array.isArray(layer) ? layer.filter((p) => Array.isArray(p) && p[1] > 0) : [];
    if (!next.length) continue;
    const before = acc.filter((p) => p[0] < next[0][0]);
    if (before.length) {
      const a = before[before.length - 1][1];
      const b = next[0][1];
      if (b / a > JOIN_RATIO || a / b > JOIN_RATIO) { acc = []; cut = true; }
    }
    acc = mergeHistory(acc, next);
  }
  if (cut && (!acc.length || acc[acc.length - 1][0] !== end)) return [];
  return acc;
}

async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}

export async function loadRules(opts = {}) {
  const env = opts.env || process.env;
  const direct = env.SIGNAL_RULES || "";
  if (direct) {
    const doc = await readJson(direct);
    if (!doc) throw new Error("signal rules file was not readable");
    const extra = env.SIGNAL_STRENGTH ? await readJson(env.SIGNAL_STRENGTH) : null;
    if (extra) doc.strength = extra;
    return doc;
  }
  const store = opts.store || await openPrivate({ root: opts.root || ROOT, token: env.PRIVATE_DATA_TOKEN || "" });
  try {
    const doc = await readJson(join(store.dir, "signal-chips/thresholds.json"));
    if (!doc) {
      if (env.DRESS_REHEARSAL === "1") {
        console.log("signal chips: rules file is missing. Dress rehearsal is on, so private cuts are not applied.");
        return {};
      }
      console.log("signal chips: rules file is missing, so chips are not stamped.");
      return null;
    }
    const extra = await readJson(join(store.dir, "signal-chips/strength.json"));
    if (extra) doc.strength = extra;
    return doc;
  } finally {
    if (store.remote) await store.close(["signal-chips/thresholds.json", "signal-chips/strength.json"], "signal chip rules");
  }
}

function skuOf(read) {
  const sku = String(read?.sku || "");
  if (/^tcgcsv-\d+$/.test(sku)) return sku;
  const href = String(read?.href || "");
  const fromHref = href.match(/\/(?:c|p)\/(tcgcsv-\d+)/);
  if (fromHref) return fromHref[1];
  const fromId = String(read?.id || "").match(/(tcgcsv-\d+)/);
  return fromId ? fromId[1] : "";
}

function parseSpark(packed, asOf) {
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(end) || !packed) return [];
  const out = [];
  for (const bit of String(packed).split(",")) {
    const m = bit.match(/^(\d+):(\d+(?:\.\d+)?)$/);
    if (!m) continue;
    const off = Number(m[1]);
    const price = Number(m[2]);
    if (off < 0 || off > 120 || !(price > 0)) continue;
    out.push([new Date(end - off * 86400000).toISOString().slice(0, 10), price]);
  }
  return out;
}

function parseHist(packed) {
  const epoch = Date.parse("1970-01-01T00:00:00Z");
  const out = [];
  for (const bit of String(packed || "").split(",")) {
    const m = bit.match(/^(\d+):(\d+(?:\.\d+)?)$/);
    if (!m) continue;
    const price = Number(m[2]);
    if (!(price > 0)) continue;
    out.push([new Date(epoch + Number(m[1]) * 86400000).toISOString().slice(0, 10), price]);
  }
  return out;
}

async function indexPacked(dir, wanted, parse) {
  const hit = new Map();
  let names = [];
  try { names = await readdir(dir); } catch { return hit; }
  for (const name of names) {
    if (!name.endsWith(".json") || name === "summary.json") continue;
    if (hit.size >= wanted.size) break;
    const doc = await readJson(join(dir, name));
    const rows = doc?.rows;
    if (!rows || typeof rows !== "object") continue;
    for (const id of wanted) {
      if (hit.has(id) || rows[id] == null) continue;
      hit.set(id, parse(rows[id]));
    }
  }
  return hit;
}

export const FEED_PARTS = Object.freeze(["today", "up", "down", "watch", "cook", "cool", "heat"]);

// A published dollar still gets tiles. The hold list only blocks a row whose
// page is still "Price being checked", so a priced vintage mover is not left blank.
export function stampSkipped(read, holds) {
  const sku = skuOf(read);
  const blocked = mentionsHeld(read, holds) || (sku && holds.has(sku));
  if (!blocked) return false;
  const price = Number(read?.price);
  const checking = /price being checked/i.test(String(read?.headline || ""));
  return !(price > 0) || checking;
}

async function feedReads(root) {
  const out = [];
  for (const part of FEED_PARTS) {
    const dir = join(root, "research/assets/public/feed", part);
    let names = [];
    try { names = await readdir(dir); } catch { continue; }
    for (const name of names.filter((n) => n.endsWith(".json")).sort()) {
      const doc = await readJson(join(dir, name));
      const rows = Array.isArray(doc) ? doc : (Array.isArray(doc?.reads) ? doc.reads : []);
      for (const row of rows) if (row && row.id) out.push(row);
    }
  }
  return out;
}

// How many prices are on file and since when. Counts only. Every layer of real
// dated prices counts: hist-long, the daily archive and sealed market files,
// the spark, and approved fill days we do not already have.
export function priceCounts(older, spark, asOf, archive = [], fill = [], fillKey = "") {
  const own = new Set();
  const dates = new Set();
  for (const p of older || []) { dates.add(p[0]); own.add(p[0]); }
  for (const p of archive || []) { dates.add(p[0]); own.add(p[0]); }
  for (const p of spark || []) { dates.add(p[0]); own.add(p[0]); }
  for (const p of fill || []) dates.add(p[0]);
  if (!dates.size) return null;
  const sorted = [...dates].sort();
  const cut = new Date(Date.parse(`${String(asOf).slice(0, 10)}T00:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
  const fillN = [...dates].filter((d) => !own.has(d)).length;
  return {
    prices: sorted.length,
    recent: sorted.filter((d) => d >= cut).length,
    since: sorted[0],
    own: own.size,
    fill: fillN,
    fillKey: fillN > 0 ? String(fillKey || "") : "",
  };
}

function norm(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function listingsFor(read, byId, byName) {
  const keys = [read?.sku, skuOf(read), String(read?.href || "").split("/").pop()];
  for (const key of keys) {
    if (key && byId.has(key)) return byId.get(key);
  }
  const name = norm(read?.name);
  return name && byName.has(name) ? byName.get(name) : null;
}

function setFor(read, sets) {
  const slug = String(read?.setSlug || read?.receipt?.slug || "").toLowerCase();
  const name = norm(read?.set || read?.name);
  return sets.find((row) => (slug && row.slug === slug) || (name && norm(row.name) === name)) || null;
}

function monthsUntil(status, asOf) {
  const m = String(status || "").match(/([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{4})/);
  if (!m) return null;
  const months = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
  const idx = months[m[1].toLowerCase()];
  if (idx == null) return null;
  const when = Date.UTC(Number(m[3]), idx, Number(m[2]));
  const now = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(when) || !Number.isFinite(now) || when <= now) return null;
  return (when - now) / (86400000 * 30.44);
}

async function dropFeedIds(root, ids) {
  if (!ids || !ids.size) return 0;
  let n = 0;
  for (const part of FEED_PARTS) {
    const dir = join(root, "research/assets/public/feed", part);
    let names = [];
    try { names = await readdir(dir); } catch { continue; }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const path = join(dir, name);
      const doc = await readJson(path);
      if (!Array.isArray(doc)) continue;
      const next = doc.filter((row) => row && !ids.has(row.id));
      if (next.length === doc.length) continue;
      n += doc.length - next.length;
      await writeFile(path, JSON.stringify(next));
    }
  }
  return n;
}

async function dropHeldFeed(root, held) {
  if (!held || !held.size) return 0;
  let n = 0;
  for (const part of FEED_PARTS) {
    const dir = join(root, "research/assets/public/feed", part);
    let names = [];
    try { names = await readdir(dir); } catch { continue; }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const path = join(dir, name);
      const doc = await readJson(path);
      if (!Array.isArray(doc)) continue;
      const next = doc.filter((row) => row && !mentionsHeld(row, held));
      if (next.length === doc.length) continue;
      n += doc.length - next.length;
      await writeFile(path, JSON.stringify(next));
    }
  }
  return n;
}

export async function stampSignalChips({ root = ROOT, rules, writeReads = false } = {}) {
  const readsPath = join(root, "research/assets/public/reads.json");
  const bundle = await readJson(readsPath);
  const reads = Array.isArray(bundle?.reads) ? bundle.reads : [];
  if (!rules || !reads.length) return { count: 0, wrote: false };
  const asOf = String(bundle.asOf || reads.find((row) => row?.asOf)?.asOf || "").slice(0, 10);
  const holdDoc = await readJson(join(root, "research/assets/public/price-hold.json"));
  const holds = new Set(Object.keys(holdDoc?.ids || {}));
  const listed = await readJson(join(root, "research/assets/public/listings-counted.json"));
  const sealed = await readJson(join(root, "data/sealed-prices.json"));
  const byId = new Map();
  const byName = new Map();
  const put = (id, name, item) => {
    if (id) byId.set(id, item);
    const key = norm(name);
    if (key) byName.set(key, item);
  };
  for (const row of listed?.products || []) {
    const box = row?.listingsCounted || {};
    const prev = box.prev || {};
    put(row.id, row.name, { n: box.n, prev: prev.n, prevDate: prev.date || "", date: box.date || listed.asOf || "" });
  }
  // Top 2 seller share of every sealed product on its latest night, grouped by
  // kind and era, so a product is judged against similar products.
  const peerKey = (product) => `${product?.subtype || ""}|${product?.vintage ? "v" : "m"}`;
  const shareOf = (point) => {
    const two = Number(point?.top2Share);
    if (Number.isFinite(two) && two >= 0 && two <= 1) return two;
    const one = Number(point?.topShare);
    return Number.isFinite(one) && one >= 0 && one <= 1 ? one : null;
  };
  const peerShares = new Map();
  for (const product of sealed?.products || []) {
    const hist = product?.priceHistory || [];
    const share = shareOf(hist[hist.length - 1]);
    if (share == null) continue;
    const key = peerKey(product);
    if (!peerShares.has(key)) peerShares.set(key, []);
    peerShares.get(key).push({ id: product.id, share });
  }
  for (const product of sealed?.products || []) {
    const series = [];
    for (const point of product?.priceHistory || []) {
      if (!point || !/^\d{4}-\d{2}-\d{2}$/.test(String(point.date || "").slice(0, 10))) continue;
      if (!Number.isInteger(point.filteredTotal) || point.filteredTotal < 0) continue;
      series.push({ date: String(point.date).slice(0, 10), n: point.filteredTotal });
    }
    if (!series.length) continue;
    const last = series[series.length - 1];
    const prev = series.length > 1 ? series[series.length - 2] : null;
    const night = (product.priceHistory || [])[product.priceHistory.length - 1] || {};
    const item = byId.get(product.id) || { n: last.n, prev: prev ? prev.n : null, prevDate: prev ? prev.date : "", date: last.date };
    item.series = series;
    item.nights = [];
    item.prices = likeForLikePoints(product.priceHistory || []).map((row) => [row.date, row.price]);
    for (const point of product.priceHistory || []) {
      const date = String(point?.date || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const share = shareOf(point);
      if (share != null && Number.isInteger(point.sellers) && Number.isInteger(point.filteredTotal)) {
        item.nights.push({ date, n: point.filteredTotal, sellers: point.sellers, share });
      }
    }
    item.peers = (peerShares.get(peerKey(product)) || []).filter((row) => row.id !== product.id).map((row) => row.share);
    if (Number.isInteger(night.sellers) && night.sellers >= 0) item.sellers = night.sellers;
    if (Number.isFinite(Number(night.topShare)) && Number(night.topShare) >= 0 && Number(night.topShare) <= 1) item.topShare = Number(night.topShare);
    put(product.id, product.name || "", item);
  }
  const setsDoc = await readJson(join(root, "research/assets/public/sets.json"));
  const sets = Array.isArray(setsDoc?.sets) ? setsDoc.sets : [];
  const rotDoc = await readJson(join(root, "research/assets/public/rotation-status.json"));
  const rotBy = new Map((rotDoc?.sets || []).map((row) => [row.slug, row]));
  const feedRows = await feedReads(root);
  const skus = new Set([...reads, ...feedRows].map(skuOf).filter(Boolean));
  const sparks = await indexPacked(join(root, "research/assets/public/sparks"), skus, (packed) => parseSpark(packed, asOf));
  const hist = await indexPacked(join(root, "research/assets/public/hist-long"), skus, parseHist);
  const archive = await priceDaysOnFile(root, skus);
  const fillRows = loadFillRows(root);
  const fillGuard = await loadFillGuard(root, rules.fillGuard);
  const printings = await bucketPrintings(root, skus);

  const byRead = {};
  const bySku = {};
  let count = 0;
  let feedCount = 0;
  const build = (read) => {
    const sku = skuOf(read);
    if (stampSkipped(read, holds)) return null;
    const set = setFor(read, sets);
    const rot = set ? rotBy.get(set.slug) : null;
    const spark = sparks.get(sku) || [];
    const older = hist.get(sku) || [];
    const days = archive.get(sku) || [];
    const points = layeredPricePoints([older, days, spark], read.asOf || asOf);
    const own = mergeHistory(mergeHistory(older, days), spark);
    const productPrinting = printings.get(sku) || "";
    const fill = selectFill(fillRows.get(pidOf(sku)), productPrinting);
    const used = usableFill(own, fill, productPrinting, fillGuard);
    const promo = (read.tags || []).includes("Promo") || /promo/i.test(String(read.set || "")) || /promo/i.test(String(set?.name || ""));
    const built = readSignals(read, {
      asOf: read.asOf || asOf,
      points,
      daily: spark || [],
      counts: priceCounts(older, spark, read.asOf || asOf, days, used.points, used.key),
      listings: listingsFor(read, byId, byName),
      held: stampSkipped(read, holds),
      release: set?.release || "",
      cardRelease: String(read.release || read.receipt?.release || "").slice(0, 10),
      promo,
      art: read.art || "",
      rotationMonths: monthsUntil(rot?.status, read.asOf || asOf),
    }, rules);
    if (!built.signals.length && !built.tiles) return null;
    const entry = { name: read.name || "", sku, signals: built.signals, blurb: built.blurb || "" };
    if (built.tiles) entry.tiles = built.tiles;
    if (built.strength) entry.strength = built.strength;
    return { sku, entry, built, points };
  };
  // bySku points at a byId key, so each entry is written once.
  const keep = (read, sku, entry) => {
    byRead[read.id] = entry;
    const lead = entry.signals.some((chip) => chip.kind === "listings");
    for (const key of [sku, String(read.href || "").split("/").pop()]) {
      if (!key || key === read.id) continue;
      const prev = bySku[key] ? byRead[bySku[key]] : null;
      if (!prev || (lead && !(prev.signals || []).some((chip) => chip.kind === "listings"))) bySku[key] = read.id;
    }
  };
  const thinCfg = await loadReadThinData(root);
  const listingIndex = thinCfg ? await loadListingIndex(root) : new Map();
  const heldBack = [];
  const blockedIds = new Set();
  const thinView = (read, made) => {
    const sku = made.sku;
    const listed = listingIndex.get(String(read?.sku || "")) || listingIndex.get(sku) || listingIndex.get(String(read?.id || ""));
    const sealedRow = listingsFor(read, byId, byName);
    const count = listed && Number.isFinite(listed.n) ? listed.n : (Number.isFinite(Number(sealedRow?.n)) ? Number(sealedRow.n) : null);
    const setRow = setFor(read, sets);
    const claim = read?.deep === "slump" || read?.deep === "recovery";
    const view = {
      id: read.id,
      name: read.name || "",
      headline: read.headline || "",
      path: read.path || "",
      set: read.set || setRow?.name || "",
      sku: read.sku || sku || "",
      price: read.price,
      changePct: read.changePct,
      deep: read.deep || "",
      lane: read.lane || "",
      readKind: read.readKind || read.kind || "",
      kind: read.kind || "",
      receipt: read.receipt,
      asOf: read.asOf || asOf,
      endDate: read.endDate || "",
      release: String(setRow?.release || read.release || "").slice(0, 10),
      signals: made.built?.signals || [],
      tiles: made.built?.tiles || null,
    };
    if (Number.isInteger(read.priceDays) && read.priceDays >= 0) view.priceDays = read.priceDays;
    if (claim && Array.isArray(made.points) && made.points.length) view.chart = { points: made.points };
    if (count != null) view.thin = { listingsCounted: count };
    return view;
  };
  const consider = (read, made) => {
    if (!read?.id) return false;
    if (thinCfg && !made) return false;
    const block = thinReadBlock(thinCfg && made ? thinView(read, made) : read, thinCfg);
    if (!block) return false;
    blockedIds.add(read.id);
    heldBack.push({ read, made, block });
    return true;
  };
  const publishRead = (read, made) => {
    if (!made || !made.built.signals.length) {
      delete read.signals;
      delete read.blurb;
      if (made?.built?.tiles) read.tiles = made.built.tiles;
      else delete read.tiles;
      if (made) keep(read, made.sku, made.entry);
      return false;
    }
    const { sku, entry, built } = made;
    keep(read, sku, entry);
    read.signals = built.signals;
    if (built.blurb) read.blurb = built.blurb;
    else delete read.blurb;
    if (built.strength) read.strength = built.strength;
    else delete read.strength;
    if (built.tiles) read.tiles = built.tiles;
    else delete read.tiles;
    return true;
  };
  for (const read of reads) {
    if (!read || !read.id) continue;
    const made = build(read);
    if (consider(read, made)) continue;
    if (publishRead(read, made)) count += 1;
  }
  // Feed rows (today, up, down, watch, cook, cool, heat) get the same chips and tiles,
  // keyed by id and sku. The feed files themselves are not rewritten.
  for (const read of feedRows) {
    if (!read || !read.id || byRead[read.id] || blockedIds.has(read.id)) continue;
    const made = build(read);
    if (consider(read, made)) continue;
    if (!made) continue;
    publishRead(read, made);
    feedCount += 1;
  }
  let dropIds = new Set();
  if (heldBack.length) {
    const flags = heldBack.map(({ read, block }) => ({
      id: read.id || "",
      name: read.name || "",
      rule: block.rule,
      reason: block.reason,
      read: {
        id: read.id || "",
        name: read.name || "",
        headline: read.headline || "",
        set: read.set || "",
        sku: read.sku || "",
        readKind: read.readKind || read.kind || "",
        deep: read.deep || "",
      },
    }));
    try {
      const wrote = await writeReadFlags(root, asOf, flags);
      if (wrote) dropIds = new Set(heldBack.map((row) => row.read.id));
    } catch { /* no flag file, so the read stays */ }
  }
  if (!dropIds.size) {
    for (const { read, made } of heldBack) {
      if (!read?.id || byRead[read.id]) continue;
      const onBoard = reads.some((row) => row && row.id === read.id);
      if (onBoard) {
        if (publishRead(read, made)) count += 1;
      } else {
        publishRead(read, made);
        feedCount += 1;
      }
    }
  } else if (writeReads) {
    bundle.reads = reads.filter((row) => row && !dropIds.has(row.id));
    bundle.count = bundle.reads.length;
  }
  if (dropIds.size) await dropFeedIds(root, dropIds);
  const samples = [];
  const take = (pred) => {
    for (const read of reads) {
      const row = byRead[read.id];
      if (!row || samples.some((item) => item.id === read.id)) continue;
      if (!pred(row, read)) continue;
      samples.push({ id: read.id, name: read.name || "", signals: row.signals, blurb: row.blurb || "", ...(row.strength ? { strength: row.strength } : {}) });
      return;
    }
  };
  take((row) => row.signals.some((chip) => chip.kind === "move" && (chip.dir === "up" || chip.dir === "down")));
  take((row, read) => String(read.href || "").startsWith("/p/") && row.signals.some((chip) => chip.kind === "listings"));
  take((row) => row.signals.some((chip) => chip.dir === "dash"));
  const out = {
    asOf,
    source: "TCGplayer market, eBay listings counted",
    count,
    byId: byRead,
    bySku,
    preview: samples[0] || null,
    samples,
  };
  const scored = Object.values(byRead).filter((row) => row.strength).length;
  const heldNow = await loadHeldIds(root);
  const cleaned = dropHeldChips(out, heldNow);
  if (cleaned.dropped) console.log(`signal chips: ${cleaned.dropped} held chip(s) left out`);
  const heldFeed = await dropHeldFeed(root, heldNow);
  if (heldFeed) console.log(`signal chips: ${heldFeed} held feed row(s) left out`);
  await writeFile(join(root, "research/assets/public/signal-chips.json"), `${JSON.stringify(cleaned.doc)}\n`);
  if (writeReads) {
    const prior = await loadReadFlags(root, asOf);
    const next = withoutFlaggedReads((bundle.reads || []).filter((row) => row && !dropIds.has(row.id)), prior);
    bundle.reads = next;
    bundle.count = next.length;
    await writeFile(readsPath, `${JSON.stringify(bundle, null, 1)}\n`);
  }
  console.log(`signal chips: ${count} reads, ${feedCount} feed rows, ${scored} with a score`);
  return { count, wrote: true, asOf };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const rules = await loadRules();
  if (rules) {
    await stampSignalChips({ rules, writeReads: process.env.SIGNAL_STAMP_READS === "1" });
  }
}
