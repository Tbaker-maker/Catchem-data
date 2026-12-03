// Price jump gate. Fixture limits only. The live limits stay in the private repo.
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { flagLine } from "../lib/copy-rules.mjs";
import { chartSeries, feedWindow } from "../lib/public-bundle.mjs";
import { windowRead } from "../lib/history-reads.mjs";
import { mixedReads } from "../lib/rich-reads.mjs";
import { thinReadHits } from "../lib/read-thin-data.mjs";
import {
  THIN_JUMP_REASON, applyStableStart, clearJumpCache, loadJump, loadJumpSync, stableMovePct, stableStartIndex, thinJumpDates,
} from "../lib/price-jump.mjs";

let fail = 0;
const t = (name, ok) => { if (ok) console.log("  ok  " + name); else { fail += 1; console.error("  FAIL " + name); } };

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const JUMP = JSON.parse(readFileSync(join(HERE, "fixtures/price-jump.json"), "utf8"));
const THIN = JSON.parse(readFileSync(join(HERE, "fixtures/read-thin-limits.json"), "utf8"));
process.env.PRICE_JUMP_FILE = join(HERE, "fixtures/price-jump.json");
clearJumpCache();

function daysEnding(end, n, price) {
  const out = [];
  let t0 = Date.parse(`${end}T00:00:00Z`) - (n - 1) * 86400000;
  for (let i = 0; i < n; i += 1) {
    out.push([new Date(t0).toISOString().slice(0, 10), price]);
    t0 += 86400000;
  }
  return out;
}

const gapped = daysEnding("2026-11-23", 8, 10).concat([["2026-11-30", 40]]);
const climb = [["2026-09-01", 10], ["2026-09-02", 12], ["2026-09-03", 14], ["2026-09-04", 16], ["2026-09-05", 18], ["2026-09-06", 20]];
const two = daysEnding("2026-11-23", 8, 10).concat([["2026-11-24", 40], ["2026-11-25", 40]]);
const down = daysEnding("2026-11-23", 8, 40).concat([["2026-11-30", 10]]);
const low = [["2026-09-01", 3.63], ["2026-09-08", 18], ["2026-09-15", 18.2], ["2026-09-22", 18.1], ["2026-09-29", 18.4]];
const lined = [["2026-09-01", 18], ["2026-09-08", 18.2], ["2026-09-15", 18.4], ["2026-09-22", 19]];
const realClimb = [["2026-09-01", 938], ["2026-09-08", 1200], ["2026-09-15", 1800], ["2026-09-22", 2500], ["2026-09-29", 3010]];
const highFirst = [["2026-09-01", 100], ["2026-09-08", 18], ["2026-09-15", 18.2], ["2026-09-22", 18.1], ["2026-09-29", 18.4]];

t("fixture note is not the live limits", /not the live limits/.test(JUMP.note) && loadJumpSync());
t("a lone gapped spike is held", thinJumpDates(gapped, JUMP).has("2026-11-30"));
const gappedChart = chartSeries(gapped);
t("a lone gapped spike is left off the chart", !gappedChart.some((p) => p[0] === "2026-11-30"));
t("a steady climb is not held", thinJumpDates(climb, JUMP).size === 0);
t("a steady climb stays on the chart", chartSeries(climb).length === climb.length);
t("two points at the new level are not held", thinJumpDates(two, JUMP).size === 0);
const twoChart = chartSeries(two);
t("two points at the new level keep the last price", twoChart.length > 0 && twoChart[twoChart.length - 1][1] === 40);
t("a down spike is held", thinJumpDates(down, JUMP).has("2026-11-30"));

const rawLow = Math.round(((18.4 - 3.63) / 3.63) * 1000) / 10;
const stableLow = stableMovePct(low, JUMP);
t("a low first point does not set the percent", rawLow > 100 && stableLow != null && stableLow > 0 && stableLow < 20);
const linedPct = Math.round(((19 - 18) / 18) * 1000) / 10;
t("a window that already starts in line is unchanged", stableStartIndex(lined, JUMP) === 0 && stableMovePct(lined, JUMP) === linedPct && stableMovePct(lined, null) === linedPct);
t("a real climb is not dropped", stableStartIndex(realClimb, JUMP) === 0);
t("a high first point is not dropped", stableStartIndex(highFirst, JUMP) === 0);

const asOf = "2026-10-12";
const lowWindow = [["2026-09-12", 3.63], ["2026-09-19", 18], ["2026-09-26", 18.2], ["2026-10-04", 18.1], [asOf, 18.5]];
const card = (pts) => ({ id: "tcgcsv-1", name: "Test Card", set: "SV09: Journey Together", rarity: "Special Illustration Rare", printing: "Holofoil", pts });
const plain = windowRead(card(lowWindow), asOf, { days: 30, minPct: 1, minUsd: 0.01, kind: "plain" });
t("plain window on a low first series is the smaller percent", !!plain && plain.changePct > 0 && plain.changePct < 20 && plain.startDate !== "2026-09-12");
t("a year window does not move its start", windowRead(card(lowWindow), asOf, { days: 30, minPct: 1, minUsd: 0.01, kind: "year" }) === null);

const hits = thinReadHits({ id: "spike-card", headline: "A price moved.", chart: { points: gapped } }, THIN);
const jumpHit = hits.find((row) => row.rule === "thin-jump");
t("thin jump rule flags the lone spike", !!jumpHit && jumpHit.reason === THIN_JUMP_REASON);
t("thin jump reason is clean", !!jumpHit && flagLine(jumpHit.reason).length === 0 && !/[\u2013\u2014]/.test(jumpHit.reason) && !/\b(sold|sales|buy|sell|hold|invest)\b/i.test(jumpHit.reason));

const asOf2 = "2026-12-02";
const spikePts = daysEnding("2026-11-25", 20, 5).concat([[asOf2, 33.5]]);
const calmPts = daysEnding("2026-11-25", 20, 10).concat([[asOf2, 12]]);
const mixed = mixedReads({
  cards: [
    { id: "tcgcsv-85025", name: "Dusclops", pts: spikePts },
    { id: "tcgcsv-2", name: "Calm Card", pts: calmPts },
  ],
  asOf: asOf2,
});
t("a gapped mixed read does not publish the spike price", !mixed.some((row) => row.sku === "tcgcsv-85025" || String(row.headline).includes("33.5")));
t("a steady mixed read still publishes", mixed.some((row) => row.sku === "tcgcsv-2"));

const steady = [];
for (let i = 0; i <= 30; i += 1) {
  const iso = new Date(Date.parse("2026-09-12T00:00:00Z") + i * 86400000).toISOString().slice(0, 10);
  steady.push([iso, Math.round((10 + i * 0.2) * 100) / 100]);
}
const steadyWindow = feedWindow(steady, 30);
t("a steady 30 day feed window still counts", !!steadyWindow && steadyWindow.window === 30 && Math.abs(steadyWindow.pct) >= 3);

const prove = [];
for (let i = 0; i <= 30; i += 1) {
  const iso = new Date(Date.parse("2026-09-12T00:00:00Z") + i * 86400000).toISOString().slice(0, 10);
  const price = i <= 20 ? 10 + i * 2 : (i < 30 ? 50 : 90);
  prove.push([iso, price]);
}
t("the prove series is one unconfirmed last point", thinJumpDates(prove, JUMP).has("2026-10-12"));
const proveOff = feedWindow(prove, 30, { jumpCfg: null });
const proveOn = feedWindow(prove, 30);
if (!proveOff) console.error("prove gate off returned null");
t("the same series still counts when the gate is off", !!proveOff && Math.abs(proveOff.pct) >= 3);
t("a last point far from the middle is not a feed window", proveOn === null);

const bad = join(tmpdir(), "price-jump-bad.json");
writeFileSync(bad, "{}\n");
process.env.PRICE_JUMP_FILE = bad;
clearJumpCache();
const closed = loadJumpSync();
t("a bad limits file fails closed", !!closed && closed.closed === true);
t("a bad limits file blanks the chart", chartSeries(steady).length === 0);
t("a bad limits file blanks the feed window", feedWindow(steady, 30) === null);
const closedHits = thinReadHits({ id: "quiet", headline: "Quiet.", chart: { points: steady } }, THIN);
t("a bad limits file fails the thin check closed", closedHits.some((row) => row.rule === "limits-missing" && row.reason === "Price jump limits did not load."));
t("a closed file does not publish a percent", stableMovePct(lined, closed) === null);

delete process.env.PRICE_JUMP_FILE;
clearJumpCache();
t("no limits file loads nothing", loadJumpSync() === null);
const bare = chartSeries(gapped);
t("no limits file leaves the lone spike on the chart", bare.some((p) => p[0] === "2026-11-30" && p[1] === 40));
const noToken = await loadJump(ROOT);
t("no token and no file leaves the old path", noToken === null);

const bundle = readFileSync(join(ROOT, "scripts/build-public-bundle.mjs"), "utf8");
const board = readFileSync(join(ROOT, "scripts/lib/board-mix.mjs"), "utf8");
const feed = readFileSync(join(ROOT, "scripts/lib/feed-catalogue.mjs"), "utf8");
const runner = readFileSync(join(ROOT, "scripts/tests/run-tests.mjs"), "utf8");
const thinSrc = readFileSync(join(ROOT, "scripts/lib/read-thin-data.mjs"), "utf8");
const jumpSrc = readFileSync(join(ROOT, "scripts/lib/price-jump.mjs"), "utf8");
const keyLine = thinSrc.slice(thinSrc.indexOf("const LIMIT_KEYS"), thinSrc.indexOf(";", thinSrc.indexOf("const LIMIT_KEYS")));
t("bundle preloads jump limits", bundle.includes("await loadJump(ROOT)"));
t("board preloads jump limits", board.includes("await loadJump(root)"));
t("feed preloads jump limits", feed.includes("await loadJump(root)"));
t("runner includes the price jump test", runner.includes('"price-jump"'));
t("jump limits are not required thin keys", !keyLine.includes("thinJump"));
t("module stores no live limit numbers", !/0\.35/.test(jumpSrc) && !/thinJumpMinPrior": 8/.test(jumpSrc));
t("stable helper keeps the later run", applyStableStart(low, JUMP)[0][1] === 18);

if (fail) { console.log(fail + " failed"); process.exit(1); }
console.log("price jump ok");
