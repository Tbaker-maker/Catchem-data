// Writes data/derived/pack-math.json from the catalog already on disk.
// No network. No new price call. The nightly runs this beside build-rip-roi.mjs.
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir, homedir } from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { productPriceState } from "./lib/price-trust.mjs";
import { clonePrivate } from "./lib/private-clone.mjs";
import { buildSetMaps, resolveSetSlug } from "./lib/rip-roi.mjs";
import {
  packCountFor, pickLoosePack, buildPackMathRow, loadPackMathConfig, publicDoc,
} from "./lib/pack-math.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const J = async (p, d = null) => {
  try { return JSON.parse(await readFile(join(ROOT, p), "utf8")); } catch { return d; }
};

function dayOf(value) {
  const day = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
}

function takePrice(product, catalogByPid) {
  const pid = Number(product.tcgPlayerId);
  const item = pid > 0 ? catalogByPid.get(pid) : null;
  if (!item || !(Number(item.price) > 0) || !dayOf(item.asOf)) return null;
  const state = productPriceState({
    kind: "sealed",
    id: product.id,
    price: item.price,
    priceCeiling: product.priceCeiling,
  });
  if (state.priceStatus === "checking") return { held: true };
  return { price: item.price, asOf: dayOf(item.asOf), source: "TCGplayer market" };
}

function sampleFor(rates) {
  if (!rates || !rates.length) return null;
  let min = Infinity;
  for (const row of rates) {
    if (!(Number(row.samplePacks) > 0)) return null;
    if (Number(row.samplePacks) < min) min = Number(row.samplePacks);
  }
  return Number.isFinite(min) ? min : null;
}

function gitRun(cmd, args, env) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    let out = "";
    child.stderr.on("data", (b) => { err += b; });
    child.stdout.on("data", (b) => { out += b; });
    child.on("close", (code) => resolve({ code, err, out }));
  });
}

async function loadCfg(root) {
  const local = await loadPackMathConfig(root);
  if (local) return local;
  const token = process.env.PRIVATE_DATA_TOKEN || "";
  if (!token) return null;
  const netrc = join(homedir(), ".netrc");
  const dir = await mkdtemp(join(tmpdir(), "pack-math-cfg-"));
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  try {
    await writeFile(netrc, `machine github.com\nlogin x-access-token\npassword ${token}\n`, { mode: 0o600 });
    const cloned = await clonePrivate(gitRun, "https://github.com/Tbaker-maker/catchem-data-private.git", dir, env);
    if (cloned.code !== 0) return null;
    return JSON.parse(await readFile(join(dir, "config", "pack-math.json"), "utf8"));
  } catch {
    return null;
  } finally {
    await rm(netrc, { force: true }).catch(() => {});
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const products = await J("data/sealed-products.json", []);
const catalog = await J("data/catalog/tcgcsv-latest.json", { items: [] });
const sealedPrices = await J("data/sealed-prices.json", { products: [] });
const pull = await J("data/pull-rates.json", { rows: [] });
const setsPub = await J("research/assets/public/sets.json", { sets: [] });
const rip = await J("data/derived/rip-roi.json", { rows: [] });
const cfg = await loadCfg(ROOT);
if (!cfg) console.log("pack-math: private config is not on this machine. Net and flags stay off.");

const catalogByPid = new Map();
for (const item of catalog.items || []) {
  const pid = Number(item?.tcgplayerProductId);
  if (pid > 0) catalogByPid.set(pid, item);
}

const seen = new Set(products.map((p) => p.id));
const setIdByName = new Map();
for (const p of products) {
  if (p.setId && p.set) setIdByName.set(String(p.set).toLowerCase(), p.setId);
}
for (const item of catalog.items || []) {
  if (item?.kind !== "sealed" || !item.id || seen.has(item.id)) continue;
  if (!/build\s*(?:&|and)\s*battle/i.test(item.name || "")) continue;
  const setId = setIdByName.get(String(item.set || "").toLowerCase()) || "";
  products.push({
    id: item.id,
    name: item.name,
    set: item.set || "",
    setId,
    subtype: "build-and-battle",
    tcgPlayerId: item.tcgplayerProductId,
  });
  seen.add(item.id);
}

const looseBy = new Map();
function addLoose(key, product) {
  if (!key) return;
  if (!looseBy.has(key)) looseBy.set(key, []);
  looseBy.get(key).push(product);
}
for (const product of products) {
  addLoose(product.setId ? `id:${product.setId}` : "", product);
  addLoose(product.groupId ? `g:${product.groupId}` : "", product);
  addLoose(product.set ? `n:${String(product.set).toLowerCase()}` : "", product);
}
function looseCandidates(product) {
  const keys = [
    product.setId ? `id:${product.setId}` : "",
    product.groupId ? `g:${product.groupId}` : "",
    product.set ? `n:${String(product.set).toLowerCase()}` : "",
  ];
  const seenIds = new Set();
  const out = [];
  for (const key of keys) {
    for (const item of looseBy.get(key) || []) {
      if (!item || seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      out.push(item);
    }
  }
  return out;
}
const listingsById = new Map();
for (const p of sealedPrices.products || []) {
  if (p && p.id && Number(p.listingCount) >= 0) listingsById.set(p.id, Number(p.listingCount));
}
const ripById = new Map((rip.rows || []).filter((r) => r && r.id).map((r) => [r.id, r]));
const maps = buildSetMaps(setsPub, pull.rows || []);
const ratesBySlug = new Map();
for (const row of pull.rows || []) {
  if (!ratesBySlug.has(row.setSlug)) ratesBySlug.set(row.setSlug, []);
  ratesBySlug.get(row.setSlug).push(row);
}

const today = new Date().toISOString().slice(0, 10);
const rows = [];
const held = {};
const bump = (reason) => { held[reason] = (held[reason] || 0) + 1; };
let newest = "";

for (const product of products) {
  const named = !product.subtype && /build\s*(?:&|and)\s*battle/i.test(product.name || "")
    ? { ...product, subtype: "build-and-battle" }
    : product;
  const packs = packCountFor(named);
  if (!(packs > 0)) {
    bump("no pack count on file");
    continue;
  }
  const loose = pickLoosePack(looseCandidates(named));
  if (!loose || loose.id === product.id) {
    bump("no loose pack on file");
    continue;
  }
  const sealed = takePrice(named, catalogByPid);
  if (sealed?.held) {
    bump("sealed price is being checked");
    continue;
  }
  if (!sealed) {
    bump("sealed price is not on file");
    continue;
  }
  const loosePrice = takePrice(loose, catalogByPid);
  if (loosePrice?.held) {
    bump("loose pack price is being checked");
    continue;
  }
  if (!loosePrice) {
    bump("loose pack price is not on file");
    continue;
  }
  const setSlug = resolveSetSlug(named, maps);
  const samplePacks = sampleFor(setSlug ? ratesBySlug.get(setSlug) : null);
  const listings = listingsById.has(loose.id) ? listingsById.get(loose.id) : null;
  const built = buildPackMathRow({
    product: named,
    packs,
    sealed,
    loose: { ...loosePrice, id: loose.id, name: loose.name, listingsSource: "sealed-prices listingCount" },
    listings,
    rip: ripById.get(product.id) || null,
    samplePacks,
    cfg,
    today,
  });
  if (!built.row) {
    bump(built.held || "held");
    continue;
  }
  if (listings != null) {
    built.row.looseListings = listings;
    built.row.looseListingsSource = "sealed-prices listingCount";
  }
  if (built.row.sealedAsOf > newest) newest = built.row.sealedAsOf;
  rows.push(built.row);
}

rows.sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id)));
const doc = publicDoc({ asOf: newest || dayOf(catalog.asOf), rows, heldCounts: held });
const out = join(ROOT, "data/derived/pack-math.json");
await writeFile(out, JSON.stringify(doc, null, 1) + "\n");
console.log(`pack-math: ${rows.length} rows, catalog ${catalog.asOf || "no day"}, flags need the private config`);
