// depth-flow.suite.mjs — depthReads flowFor uses a bounded 30-day window and
// minimum starting base, falling back to calibrating rather than clamping.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { computeDepthFlow, FLOW_WINDOW_DAYS, MIN_FLOW_BASE } from "../lib/depth-flow.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

export async function run() {
  let fail = 0;
  const t = (name, cond, detail = "") => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}${detail ? ": " + detail : ""}`); }
  };

  // 1. Reproduces the Mega Forces Tin 3467% failure: early Sep snapshot at 3,
  //    recent 30-day window starts at 40 and ends at 107 -> +168%, not +3467%.
  const tinRows = [
    { id: "mega-forces-tin", date: "2026-09-21", listingCount: 3 },
    { id: "mega-forces-tin", date: "2026-11-18", listingCount: 40 },
    { id: "mega-forces-tin", date: "2026-12-04", listingCount: 120 },
    { id: "mega-forces-tin", date: "2026-12-18", listingCount: 107 },
  ];
  const tin = computeDepthFlow(tinRows);
  t("bounded window ignores tiny early snapshot outside 30 days", tin.state === "building" && tin.pct === 168 && tin.days === 3, JSON.stringify(tin));

  // 2. Small starting base inside the window falls back to calibrating (no clamp).
  const smallBase = computeDepthFlow([
    { id: "small", date: "2026-12-10", listingCount: MIN_FLOW_BASE - 1 },
    { id: "small", date: "2026-12-14", listingCount: 50 },
    { id: "small", date: "2026-12-18", listingCount: 107 },
  ]);
  t("base below floor falls back to calibrating with no pct", smallBase.state === "calibrating" && smallBase.pct === undefined, JSON.stringify(smallBase));

  // 3. Fewer than 3 snapshots in the window falls back to calibrating.
  const sparse = computeDepthFlow([
    { id: "sparse", date: "2026-09-01", listingCount: 50 },
    { id: "sparse", date: "2026-12-15", listingCount: 55 },
    { id: "sparse", date: "2026-12-18", listingCount: 60 },
  ]);
  t("fewer than 3 snapshots inside window calibrates", sparse.state === "calibrating" && sparse.days === 2, JSON.stringify(sparse));

  // 4. Draining, flat, and building states work as expected inside the window.
  const draining = computeDepthFlow([
    { id: "d", date: "2026-12-01", listingCount: 100 },
    { id: "d", date: "2026-12-10", listingCount: 95 },
    { id: "d", date: "2026-12-18", listingCount: 90 },
  ]);
  t("draining flow computes negative pct", draining.state === "draining" && draining.pct === -10, JSON.stringify(draining));

  const flat = computeDepthFlow([
    { id: "f", date: "2026-12-01", listingCount: 100 },
    { id: "f", date: "2026-12-10", listingCount: 101 },
    { id: "f", date: "2026-12-18", listingCount: 102 },
  ]);
  t("flat flow within 5% stays flat", flat.state === "flat" && flat.pct === 2, JSON.stringify(flat));

  // 5. Real committed heat-history produces no >1000% flowPct on any product.
  const hh = JSON.parse(await readFile(join(ROOT, "data/heat-history.json"), "utf8"));
  const byId = new Map();
  for (const r of hh) {
    if (!r?.id) continue;
    if (!byId.has(r.id)) byId.set(r.id, []);
    byId.get(r.id).push(r);
  }
  const impossible = [];
  for (const [id, rows] of byId) {
    const f = computeDepthFlow(rows);
    if (f.pct != null && Math.abs(f.pct) > 1000) impossible.push(`${id}=${f.pct}%`);
  }
  t(`no product in heat-history exceeds 1000% over ${FLOW_WINDOW_DAYS}d window`, impossible.length === 0, impossible.join(", "));

  return fail;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const n = await run();
  process.exit(n === 0 ? 0 : 1);
}
