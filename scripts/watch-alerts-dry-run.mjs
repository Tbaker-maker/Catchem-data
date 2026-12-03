// Private preview of watch alerts. Reads committed files only.
// WATCH_ALERTS defaults off. This file does not email or post anywhere.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { flag } from "./flags.mjs";
import { loadSinglesSeries, sealedSeries } from "./lib/watch-data.mjs";
import {
  deliverWatchAlerts,
  sealedNightPair,
  singlesSnapshot,
  watchAlerts,
  watchDigest,
} from "./lib/watch-alerts.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "out", "watch-alerts-dry-run.json");

async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}

const enabled = flag("WATCH_ALERTS");
const daysDir = join(ROOT, "data/history/tcgcsv-daily");
let dayNames = [];
try {
  dayNames = (await readdir(daysDir)).filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort();
} catch { dayNames = []; }
const pair = dayNames.slice(-2);
const previousDaily = pair.length === 2 ? await readJson(join(daysDir, pair[0])) : null;
const currentDaily = pair.length === 2 ? await readJson(join(daysDir, pair[1])) : null;
const sealedDoc = await readJson(join(ROOT, "data/sealed-prices.json"));
const holdDoc = await readJson(join(ROOT, "research/assets/public/price-hold.json"));
const config = await readJson(join(ROOT, "config/watch-alerts-test.json"));
const watchlistPath = config?.watchlist || "scripts/tests/fixtures/watch-alerts.json";
const watchDoc = await readJson(join(ROOT, watchlistPath));
const watchIds = new Set((watchDoc?.items || []).map((item) => item.productId));
const series = new Map([
  ...await loadSinglesSeries(ROOT, dayNames.map((name) => name.slice(0, 10)), watchIds),
  ...sealedSeries(sealedDoc),
]);

const heldIds = Object.keys(holdDoc?.ids || {});
for (const product of sealedDoc?.products || []) {
  if (product?.publishBlock) heldIds.push(product.id);
}

const singlesPrev = previousDaily ? singlesSnapshot(previousDaily) : { date: "", source: "", rows: [] };
const singlesCur = currentDaily ? singlesSnapshot(currentDaily) : { date: "", source: "", rows: [] };
const sealed = sealedDoc ? sealedNightPair(sealedDoc) : { previous: { date: "", source: "", rows: [] }, current: { date: "", source: "", rows: [] } };

const result = watchAlerts({
  watchlist: watchDoc?.items || [],
  previous: { date: singlesPrev.date || sealed.previous.date, source: singlesPrev.source || sealed.previous.source, rows: [...singlesPrev.rows, ...sealed.previous.rows] },
  current: { date: singlesCur.date || sealed.current.date, source: singlesCur.source || sealed.current.source, rows: [...singlesCur.rows, ...sealed.current.rows] },
  heldIds,
  series,
});
const delivered = deliverWatchAlerts(result.alerts, enabled);
const digest = watchDigest(enabled ? delivered : []);
const wouldBeDigest = watchDigest(result.alerts);

const report = {
  flag: "WATCH_ALERTS",
  enabled,
  sent: false,
  note: "Private preview. Nothing is emailed or posted.",
  snapshots: {
    singles: {
      previous: singlesPrev.date,
      current: singlesCur.date,
      source: singlesCur.source,
      previousRows: singlesPrev.rows.length,
      currentRows: singlesCur.rows.length,
    },
    sealed: {
      previous: sealed.previous.date,
      current: sealed.current.date,
      source: sealed.current.source,
      previousRows: sealed.previous.rows.length,
      currentRows: sealed.current.rows.length,
    },
    holdFile: Boolean(holdDoc),
    holdIds: Object.keys(holdDoc?.ids || {}).length,
  },
  watchlist: watchlistPath,
  seriesIds: series.size,
  preview: result.alerts,
  skipped: result.skipped,
  delivered,
  digest: digest.text,
  digestFlags: digest.flags.length,
  wouldBeDigest: wouldBeDigest.text,
  wouldBeDigestFlags: wouldBeDigest.flags.length,
};

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(`watch alerts preview ${OUT} enabled=${enabled} sent=false preview=${result.alerts.length} skipped=${result.skipped.length}`);
