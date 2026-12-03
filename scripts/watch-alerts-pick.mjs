// Writes the frozen research watchlist. The rule is in docs/tools/WATCH-ALERTS-RULE.md and was
// written before any alert outcome existed. Nothing here reads an outcome or a forward price.
// Usage: node scripts/watch-alerts-pick.mjs --freeze 2026-12-03 --out data/watch-alerts/research-watchlist-2026-12-03.json
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { priceSteps, assessThin, addDays } from "./lib/thin-trading.mjs";
import { dailyDays, loadDaily, loadHeldIds, readJson } from "./lib/watch-data.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const PICK_SALT = "watch-alerts-v1";
export const PER_KIND = 40;
export const MIN_PRICE = 5;
export const MIN_PRINTS = 20;
export const MIN_CHANGES = 8;
export const SEALED_MIN_CHANGES = 5;
export const LINE_STEPS = [-10, -5, 5, 10];

export function pickOrder(kind, id) {
  return createHash("sha256").update(`${PICK_SALT}|${kind}|${id}`).digest("hex");
}

export function linesFor(price) {
  return LINE_STEPS.map((pct) => ({
    direction: pct > 0 ? "up" : "down",
    pct,
    line: Math.round(price * (1 + pct / 100) * 100) / 100,
  }));
}

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}

async function setNames(root) {
  const dir = join(root, "research/assets/public/sets");
  const names = new Map();
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".json")).sort()) {
    const doc = await readJson(join(dir, file));
    for (const item of doc?.items || []) {
      if (item?.kind === "single" && !names.has(item.id)) names.set(item.id, String(item.name || ""));
    }
  }
  return names;
}

export async function pick(root, freeze) {
  const days = (await dailyDays(root)).filter((d) => d <= freeze);
  const last = days[days.length - 1];
  if (last !== freeze) throw new Error(`no daily file for freeze day ${freeze}`);
  const start = addDays(freeze, -30);
  const windowDays = days.filter((d) => d >= start);
  const held = await loadHeldIds(root);
  const names = await setNames(root);

  const today = await loadDaily(root, freeze);
  const eligibleIds = new Set();
  const cand = new Map();
  for (const row of today?.prices || []) {
    const id = `tcgcsv-${row.id}`;
    if (!names.has(id) || held.ids.has(id)) continue;
    if (!(Number(row.market) >= MIN_PRICE)) continue;
    cand.set(id, Number(row.market));
    eligibleIds.add(id);
  }
  const series = new Map();
  for (const day of windowDays) {
    const doc = await loadDaily(root, day, eligibleIds);
    for (const row of doc?.prices || []) {
      const key = `tcgcsv-${row.id}`;
      if (!series.has(key)) series.set(key, []);
      series.get(key).push([day, Number(row.market)]);
    }
  }
  const singles = [];
  for (const [id, price] of cand) {
    const points = series.get(id) || [];
    const steps = priceSteps(points, freeze);
    if (steps.points < MIN_PRINTS || steps.changes < MIN_CHANGES) continue;
    if (assessThin(points, freeze, { market: price }).thin) continue;
    singles.push({ id, name: names.get(id), price });
  }

  const sealedDoc = await readJson(join(root, "data/sealed-prices.json"));
  const sealed = [];
  for (const product of sealedDoc?.products || []) {
    if (product?.dataStatus !== "live" || product?.publishBlock || held.ids.has(product.id)) continue;
    if (!product.priceDate || product.priceDate < addDays(freeze, -2)) continue;
    const points = (product.priceHistory || []).map((p) => [p.date, Number(p.price)]).filter((p) => p[1] > 0);
    const price = points.length ? points[points.length - 1][1] : 0;
    const steps = priceSteps(points, product.priceDate);
    if (!(price > 0) || steps.points < MIN_PRINTS || steps.changes < SEALED_MIN_CHANGES) continue;
    if (assessThin(points, product.priceDate, { market: price }).thin) continue;
    sealed.push({ id: product.id, name: String(product.name || ""), price });
  }

  const take = (list, kind) => list
    .map((x) => ({ ...x, order: pickOrder(kind, x.id) }))
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
    .slice(0, PER_KIND);
  const chosen = [...take(singles, "single").map((x) => ({ ...x, kind: "single" })), ...take(sealed, "sealed").map((x) => ({ ...x, kind: "sealed" }))];
  const items = [];
  for (const c of chosen) {
    for (const l of linesFor(c.price)) {
      items.push({ productId: c.id, name: c.name, kind: c.kind, direction: l.direction, line: l.line, basePct: l.pct, basePrice: c.price });
    }
  }
  return {
    note: "Frozen research watchlist. Real ids, picked by the hash rule in docs/tools/WATCH-ALERTS-RULE.md before any alert outcome existed. Do not edit. Lines are the freeze day price plus or minus 5 and 10 percent.",
    rule: "docs/tools/WATCH-ALERTS-RULE.md",
    freezeDay: freeze,
    eligible: { singles: singles.length, sealed: sealed.length },
    picked: { singles: chosen.filter((c) => c.kind === "single").length, sealed: chosen.filter((c) => c.kind === "sealed").length },
    items,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const freeze = arg("freeze");
  const out = arg("out");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(freeze) || !out) {
    console.error("usage: node scripts/watch-alerts-pick.mjs --freeze YYYY-MM-DD --out path.json");
    process.exit(2);
  }
  const doc = await pick(ROOT, freeze);
  await mkdir(dirname(join(ROOT, out)), { recursive: true });
  await writeFile(join(ROOT, out), `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`watch list ${out} freeze=${freeze} singles=${doc.picked.singles} sealed=${doc.picked.sealed} lines=${doc.items.length} eligible=${JSON.stringify(doc.eligible)}`);
}
