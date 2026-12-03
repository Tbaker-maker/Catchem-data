// Watch alert ledger run. Dry run only. Reads committed files. No email, no Discord, no network.
// Appends each night since the clock start to ledger.json in --out, fills in 7 day outcomes,
// and writes ledger.csv, summary.json and summary.md next to it. The ledger can be rebuilt from
// the committed price history. --preview prints the newest night and writes nothing to the ledger.
// Usage: node scripts/watch-alerts-ledger.mjs [--data ROOT] [--out DIR] [--preview]
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { addDays } from "./lib/thin-trading.mjs";
import { sealedNightPair, singlesSnapshot, watchAlerts, watchDigest } from "./lib/watch-alerts.mjs";
import { dailyDays, loadDaily, loadHeldIds, loadSinglesSeries, mergedLookup, readJson, sealedListings, sealedSeries, sha256File } from "./lib/watch-data.mjs";
import { emptyLedger, mergeNight, nightEntry, ruleViolations, scoreLedger, summarize, summaryMarkdown, toCsv } from "./lib/watch-ledger.mjs";

const SELF = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SELF, "..");

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}

export async function runLedger({ root = ROOT, out = "", preview = false } = {}) {
  const config = await readJson(join(root, "config/watch-alerts-test.json"));
  if (!config) throw new Error("config/watch-alerts-test.json is missing");
  const ruleSha = await sha256File(join(root, config.rule));
  const listSha = await sha256File(join(root, config.watchlist));
  if (ruleSha !== config.ruleSha256) throw new Error("the frozen rule file does not match its pinned sha256");
  if (listSha !== config.watchlistSha256) throw new Error("the frozen watchlist does not match its pinned sha256");
  const watchDoc = await readJson(join(root, config.watchlist));
  const items = watchDoc?.items || [];
  const idSet = new Set(items.map((i) => i.productId));

  const days = await dailyDays(root);
  const sealedDoc = await readJson(join(root, "data/sealed-prices.json"));
  const singlesSer = await loadSinglesSeries(root, days, idSet);
  const sealedSer = sealedSeries(sealedDoc);
  const series = new Map([...singlesSer, ...sealedSer]);
  const listings = sealedListings(sealedDoc);
  const held = await loadHeldIds(root);

  const ledgerPath = out ? join(out, "ledger.json") : "";
  let ledger = null;
  if (ledgerPath && !preview) ledger = await readJson(ledgerPath);
  if (!ledger) ledger = emptyLedger({ clockStart: config.start, ruleSha256: ruleSha, watchlist: { file: config.watchlist, sha256: listSha, items: items.length, freezeDay: watchDoc?.freezeDay || "" } });
  if (ledger.ruleSha256 && ledger.ruleSha256 !== ruleSha) throw new Error("the ledger was started under a different rule");

  const nights = preview ? days.slice(-1) : days.filter((d) => d >= config.start);
  const previews = [];
  for (const day of nights) {
    const i = days.indexOf(day);
    const prevDay = i > 0 ? days[i - 1] : "";
    const gap = prevDay && day <= addDays(prevDay, 3);
    const prevDoc = gap ? await loadDaily(root, prevDay, idSet) : null;
    const curDoc = await loadDaily(root, day, idSet);
    const singlesPrev = prevDoc ? singlesSnapshot(prevDoc) : { date: "", source: "", rows: [] };
    const singlesCur = curDoc ? singlesSnapshot(curDoc) : { date: "", source: "", rows: [] };
    const sealed = sealedDoc ? sealedNightPair(sealedDoc, { asOf: day, maxGapDays: 3 }) : { previous: { date: "", source: "", rows: [] }, current: { date: "", source: "", rows: [] } };
    const result = watchAlerts({
      watchlist: items,
      previous: { date: singlesPrev.date || sealed.previous.date, source: singlesPrev.source || sealed.previous.source, rows: [...singlesPrev.rows, ...sealed.previous.rows] },
      current: { date: singlesCur.date || sealed.current.date, source: singlesCur.source || sealed.current.source, rows: [...singlesCur.rows, ...sealed.current.rows] },
      heldIds: [...held.ids],
      series,
    });
    const entry = nightEntry({ date: day, previous: prevDay, result, watched: items.length, listings });
    const digest = watchDigest(entry.alerts);
    entry.night.digest = digest.text;
    entry.night.digestFlags = digest.flags.length;
    if (preview) previews.push({ ...entry.night, alerts: entry.alerts, held: entry.held, skipped: result.skipped.filter((r) => r.reason !== "same-side").length });
    else mergeNight(ledger, entry);
  }
  if (preview) return { preview: previews[0] || null, days: days.length };

  const lastDay = days[days.length - 1] || "";
  scoreLedger(ledger, mergedLookup(series), lastDay);
  const violations = ruleViolations(ledger, {
    heldIds: held.ids,
    digests: ledger.nights.map((n) => ({ date: n.date, text: n.digest, flags: Array(n.digestFlags || 0).fill(1) })),
  });
  const summary = summarize(ledger, violations);
  if (out) {
    await mkdir(out, { recursive: true });
    await writeFile(join(out, "ledger.json"), `${JSON.stringify(ledger, null, 1)}\n`);
    await writeFile(join(out, "ledger.csv"), toCsv(ledger));
    await writeFile(join(out, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    await writeFile(join(out, "summary.md"), summaryMarkdown(ledger, summary));
  }
  return { ledger, summary };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = arg("out") ? resolve(arg("out")) : join(ROOT, "out", "watch-alerts-ledger");
  const data = arg("data") ? resolve(arg("data")) : ROOT;
  const preview = process.argv.includes("--preview");
  try {
    const res = await runLedger({ root: data, out, preview });
    if (preview) {
      const p = res.preview;
      console.log(`watch alerts ledger preview night=${p?.date || "none"} alerts=${p?.alerts.length ?? 0} heldCrossings=${p?.held.length ?? 0} skips=${JSON.stringify(p?.skipCounts || {})} sent=false`);
      console.log(JSON.stringify(res.preview, null, 1));
    } else {
      const s = res.summary;
      console.log(`watch alerts ledger out=${out} nights=${s.nights}/${s.nightsTarget} alerts=${s.alerts.n} scored=${s.alerts.scored} held=${s.heldCrossings.n} violations=${s.violations.length} verdict=${s.verdict} sent=false`);
    }
  } catch (err) {
    console.error(`watch alerts ledger stopped: ${err.message}`);
    process.exit(2);
  }
}
