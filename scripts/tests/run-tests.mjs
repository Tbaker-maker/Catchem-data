// scripts/tests/run-tests.mjs — fail-fast unit + contract tests.
// Runs FIRST in the daily workflow (before any fetch): pure-math tests import
// the same lib the engines ship, contract tests validate yesterday's committed
// artifacts. Any failure kills the run before API quota burns.
import "./hermetic-env.mjs";
import "./runner-tripwire.mjs";
import { readFile, stat } from "node:fs/promises";
import { runSlabTests } from "./ppt-slabs.test.mjs";
import { fileURLToPath } from "node:url";
import { runSearchShardTests } from "./search-shards.test.mjs";
import { dirname, join } from "node:path";
import { runIntradayTests } from "./ppt-intraday.test.mjs";
import { indexLevel, offTcgEra, sealedPremium, mergeByDate } from "../lib/instruments.mjs";
import { runTcgcsvCatalogTests } from "./tcgcsv-catalog.test.mjs";
import { runPptPlanTests } from "./ppt-plan.test.mjs";
import { runSealedIdTests } from "./sealed-id-match.test.mjs";
import { runCatalogueMapTests } from "./tcgcsv-catalogue-map.test.mjs";
import { runStressTests } from "./stress.test.mjs";
import { runPptPathTests } from "./ppt-paths.test.mjs";
import { enterIndex } from "../lib/index-baskets.mjs";
import { indexLine as publicIndexLine } from "../lib/public-index-line.mjs";
import { keepMarch31 } from "../compute-indexes.mjs";
import { searchItems } from "../lib/search-rank.mjs";
import { runPrivatePptTests } from "./private-ppt.test.mjs";
import { runSparkTests } from "./spark30.test.mjs";
import { runTcgcsvRawTests } from "./tcgcsv-raw.test.mjs";
import { runNoPptPublicTests } from "./no-ppt-public.test.mjs";
import { runNoPppRawPublicTests } from "./no-ppp-raw-public.test.mjs";
import { runPppRefreshTests } from "./ppp-refresh.test.mjs";
import { runPppCompareTests } from "./ppp-compare.test.mjs";
import { runPppReplaceTests } from "./ppp-replace.test.mjs";
import { runPptOffTests } from "./ppt-off.test.mjs";
import { runPrivatePppTests } from "./private-ppp.test.mjs";
import { runPppEnrichTests } from "./ppp-enrich.test.mjs";
import { runPppSealedHistoryTests } from "./ppp-sealed-history.test.mjs";
import { runVariantTagTests } from "./variant-tags.test.mjs";
import { runReadTagTests } from "./read-tags.test.mjs";
import { runHighValueSpikeTests } from "./high-value-spike.test.mjs";
import { runPriceTrustTests } from "./price-trust.test.mjs";
import { runListingSampleTests } from "./listing-sample.test.mjs";
import "./packs-ripped.test.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const J = async (p) => JSON.parse(await readFile(join(ROOT, p), "utf-8"));
let pass = 0, fail = 0;
const t = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
};

// Test files that end the process on failure (process.exit, a throw) run in
// their own process, so one failing file is named in the summary and can never
// kill the runner before its summary line. The reads tests moved first (Oct 23
// to 26). The other 12 stayed bare imports until run #435 (2026-12-09), when
// costco-exclusives.test.mjs exited at import, nothing ran after it, and the
// nightly issue could only say "the test runner stopped before its summary line".
// A new *.test.mjs that exits on failure goes in this list, never in a bare import.
const HERE = dirname(fileURLToPath(import.meta.url));
const runSubprocessTests = async (label, files) => {
  const { spawnSync } = await import("node:child_process");
  for (const f of files) {
    const r = spawnSync(process.execPath, [join(HERE, `${f}.test.mjs`)], { cwd: join(HERE, "..", ".."), encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 10 * 60 * 1000 });
    const out = `${r.stdout || ""}${r.stderr || ""}`;
    const lines = out.split("\n").filter((line) => /FAIL|✗/.test(line));
    for (const line of lines) console.error(`    ${line.trim()}`);
    // A file that threw or timed out may print no FAIL line. Name the cause anyway.
    if (r.status !== 0 && !lines.length) {
      const why = r.error ? String(r.error.message || r.error) : ((r.stderr || "").trim().split("\n").filter(Boolean).slice(-1)[0] || `exit ${r.status}`);
      console.error(`    FAIL ${f}.test.mjs did not finish: ${why.slice(0, 200)}`);
    }
    t(`${label}: ${f}.test.mjs`, r.status === 0, r.status === 0 ? "" : `exit ${r.status}`);
  }
};

console.log("── reads subprocess ──");
await runSubprocessTests("reads subprocess", ["read-facts", "item-reads", "read-thin-data", "price-jump", "reads-guard", "read-synthesis"]);

console.log("── subprocess tests ──");
await runSubprocessTests("subprocess", ["sealed-market-pulse", "singles-index", "price-sanity", "index-baskets", "tcgcsv-day-guard", "collector-search", "costco-exclusives", "listing-count-git-backfill", "premium-ratio", "premium-history", "publish-checks", "ebay-nonblocking"]);

console.log("── price trust ──");
{
  const n = await runPriceTrustTests();
  t("price trust suite", n === 0, `${n} failed`);
}
console.log("── listing sample ──");
{
  const n = await runListingSampleTests();
  t("listing sample suite", n === 0, `${n} failed`);
}

console.log("── index math ──");
{
  const ten = Array.from({ length: 10 }, () => ({ hist: [["2026-09-27", 10], ["2026-09-29", 11]] }));
  const line = publicIndexLine(ten);
  t("public index line: a day with no file is a gap, not a carried level", line.points[1].d === "2026-09-28" && line.points[1].v === null);
  t("public index line: the next real day moves from the last real day", line.points[2].v === 110 && line.cards === 10);
}
t("empty basket defaults to 100.0", indexLevel([]) === 100.0);
t("flat basket is exactly 100.0", indexLevel([1, 1, 1]) === 100.0);
t("symmetric moves cancel", indexLevel([1.1, 0.9]) === 100.0);
{
  const before = indexLevel([1.1, 0.9]);
  const afterAdd = indexLevel([1.1, 0.9, 1.0]); // entrant at its own baseline
  t("composition invariance: entrant at baseline never jumps the level", before === afterAdd,
    `${before} → ${afterAdd}`);
  t("known value: [1.2, 1.0] → 110.0", indexLevel([1.2, 1.0]) === 110.0);
}

console.log("── intraday ──");
{
  const n = await runIntradayTests();
  t("intraday suite", n === 0, `${n} failed`);
}

console.log("── venue gate (RT-4a) ──");
for (const id of ["sm1-etb", "sm35-etb", "base1-booster-box", "neo1-booster-box", "hgss1-booster-box", "xy12-etb", "bw1-booster-box", "det1-etb", "dp1-booster-box"])
  t(`${id} gated`, offTcgEra(id) === true);
for (const id of ["sv9-booster-box", "swsh7-pack", "me1-booster-box", "cel25-upc", "swsh12pt5-bb"])
  t(`${id} NOT gated`, offTcgEra(id) === false);

console.log("── slabs ──");
{
  const n = await runSlabTests();
  t("slab suite", n === 0, `${n} failed`);
}

console.log("── sealed premium (thin-n aware) ──");
{
  const p = sealedPremium(80.56, 54.95, 64);
  t("EvSkies math: +46.6%", p.pct === 46.6, String(p.pct));
  t("healthy n → not thin", p.thin === false);
  const thin = sealedPremium(9.19, 9.39, 7);
  t("me1 math: -2.1%", thin.pct === -2.1, String(thin.pct));
  t("n=7 → thin flag", thin.thin === true);
  t("no loose lane → null pct", sealedPremium(10, null, null).pct === null);
  t("null pct never thin", sealedPremium(10, null, null).thin === false);
}

console.log("── search shards ──");
{
  const n = await runSearchShardTests();
  t("search shard suite", n === 0, `${n} failed`);
}

console.log("── merge-by-date (8-vs-329 guard) ──");
{
  const existing = [];
  for (let d = 1; d <= 329; d++) existing.push({ date: `2026-07-${String((d % 28) + 1).padStart(2, "0")}`, id: "p" + d, v: d });
  const todays = Array.from({ length: 8 }, (_, i) => ({ date: "2026-08-19", id: "q" + i }));
  const merged = mergeByDate(existing, todays, "2026-08-19");
  t("8 fresh rows never replace 329", merged.length === 337, String(merged.length));
  const twice = mergeByDate(merged, todays, "2026-08-19");
  t("same-day rerun is idempotent", twice.length === 337, String(twice.length));
  t("prior history survives verbatim", twice.filter((e) => e.date !== "2026-08-19").length === 329);
}

console.log("── artifact contracts (yesterday's committed run) ──");
try {
  const div = await J("data/divergence-report.json");
  const gatedSignals = (div.rows || []).filter((r) => r.signal && offTcgEra(r.id));
  t("no gated era ever signals", gatedSignals.length === 0, gatedSignals.map((r) => r.id).join(","));
} catch (e) { t("divergence-report readable", false, e.message); }
try {
  const hh = await J("data/heat-history.json");
  const keys = new Set(hh.map((r) => r.date + "·" + r.id));
  t("heat-history has no duplicate date+id rows", keys.size === hh.length, `${keys.size} vs ${hh.length}`);
  t("heat-history is post-cut only", hh.every((r) => r.date >= "2026-08-18"));
} catch (e) { t("heat-history readable", false, e.message); }
try {
  const feed = await J("research/pulse/pulse-feed.json");
  t("feed carries the full catalog", (feed.products || []).length >= 150, String(feed.products?.length));
  t("feed history is arrays of [date,price,listings]", Object.values(feed.history || {}).every((h) => Array.isArray(h) && h.every((r) => Array.isArray(r))));
} catch (e) { t("pulse-feed readable", false, e.message); }

console.log("── share-card mint smoke ──");
// A CARD IS ONLY REQUIRED IF ITS DATA EXISTS. This asserted all four cards
// unconditionally, and on 2026-08-23 that killed the entire daily run: graded
// figures were withdrawn (deliberately - the source carries no window), so
// dailyThree.graded went falsy, so mint-cards stopped minting latest-graded.svg,
// so the committed fossil was deleted, so this assertion failed - and it runs in
// the FAIL-FAST gate, BEFORE the eBay fetch. A correct editorial decision took
// the whole pipeline down through a test that asserted a FILE rather than a
// BEHAVIOUR. The run fired at 04:38 UTC and died at step 6 of 23.
//
// Each card is now required exactly when mint-cards would mint it: when the
// matching dailyThree entry is present. A card whose data is withdrawn is not
// a missing card, it is an absent subject.
let t3 = {};
try { t3 = (await J("data/derived-insights.json")).dailyThree ?? {}; } catch {}
for (const name of ["index", "sealed", "graded", "raw"]) {
  const required = name === "index" ? true : !!t3[name];
  try {
    const s = await stat(join(ROOT, `research/pulse/cards/latest-${name}.svg`));
    t(`latest-${name}.svg exists nonzero`, s.size > 200, String(s.size));
  } catch {
    if (required) t(`latest-${name}.svg exists nonzero`, false, "missing");
    else console.log(`  - latest-${name}.svg absent, and dailyThree.${name} is absent too - not a failure`);
  }
}

console.log("── tcgcsv catalog ──");
{
  const n = runTcgcsvCatalogTests();
  t("tcgcsv catalog suite", n === 0, `${n} failed`);
}

console.log("── tcgcsv raw archive ──");
{
  const n = await runTcgcsvRawTests();
  t("tcgcsv raw archive suite", n === 0, `${n} failed`);
}

console.log("── ppt plan ──");
{
  const n = await runPptPlanTests();
  t("ppt plan suite", n === 0, `${n} failed`);
}

console.log("── sealed id match ──");
{
  const n = await runSealedIdTests();
  t("sealed id match suite", n === 0, `${n} failed`);
}

console.log("── tcgcsv catalogue map ──");
{
  const n = await runCatalogueMapTests();
  t("tcgcsv catalogue map suite", n === 0, `${n} failed`);
}

console.log("── 30-day sparks ──");
{
  const n = await runSparkTests();
  t("spark suite", n === 0, `${n} failed`);
}

console.log("── tile counts use every dated price on file ──");
{
  const { run } = await import("./price-days-on-file.suite.mjs");
  const n = await run();
  t("price days on file suite", n === 0, `${n} failed`);
}

console.log("── read pathways: fail closed, varied words, never back to back ──");
{
  const { run } = await import("./read-pathways.suite.mjs");
  const n = await run();
  t("read pathways suite", n === 0, `${n} failed`);
}

console.log("── stale data never blocks the refresh ──");
{
  const { run } = await import("./stale-never-blocks.suite.mjs");
  const n = await run();
  t("stale never blocks suite", n === 0, `${n} failed`);
}

console.log("── sealed prices are TCGplayer market ──");
{
  const { run } = await import("./sealed-tcg-price.suite.mjs");
  const n = await run();
  t("sealed TCGplayer price suite", n === 0, `${n} failed`);
}

console.log("── The Spread held when eBay is listings counted ──");
{
  const { run } = await import("./spread-held.suite.mjs");
  const n = await run();
  t("spread held suite", n === 0, `${n} failed`);
}

console.log("── sealed TCGplayer coverage and fake SKU removal ──");
{
  const { run } = await import("./sealed-tcg-coverage.suite.mjs");
  const n = await run();
  t("sealed TCGplayer coverage suite", n === 0, `${n} failed`);
}

console.log("── lock regression (LOCK.md gates) ──");
{
  const { run } = await import("./lock-regression.suite.mjs");
  const n = await run();
  t("lock regression suite", n === 0, `${n} failed`);
}

{
  console.log("── PkmnPrices read pathways ──");
  const { run } = await import("./ppp-reads.suite.mjs");
  const n = await run();
  t("ppp read pathways suite", n === 0, `${n} failed`);
}
console.log("── signal chips ──");
{
  const { run } = await import("./signal-chips.suite.mjs");
  const n = await run();
  t("signal chips suite", n === 0, `${n} failed`);
}

console.log("── seller tag and run stage ──");
{
  const { run } = await import("./seller-stage.suite.mjs");
  const n = await run();
  t("seller tag and run stage suite", n === 0, `${n} failed`);
}

console.log("── reads wording: history span, dated prices, one ratio direction ──");
{
  const { run } = await import("./reads-wording.suite.mjs");
  const n = await run();
  t("reads wording suite", n === 0, `${n} failed`);
}

console.log("── publish gate ──");
{
  const { run } = await import("./publish-gate.suite.mjs");
  const n = await run();
  t("publish gate suite", n === 0, `${n} failed`);
}

console.log("── grading reads ──");
{
  const { run } = await import("./grading-reads.suite.mjs");
  const n = await run();
  t("grading reads suite", n === 0, `${n} failed`);
}

console.log("── read substance layers ──");
{
  const { run } = await import("./read-substance.suite.mjs");
  const n = await run();
  t("read substance suite", n === 0, `${n} failed`);
}

console.log("── item substance layers ──");
{
  const { run } = await import("./item-substance.suite.mjs");
  const n = await run();
  t("item substance suite", n === 0, `${n} failed`);
}

console.log("── read numbers join ──");
{
  const { run } = await import("./read-numbers.suite.mjs");
  const n = await run();
  t("read numbers suite", n === 0, `${n} failed`);
}

console.log("── feed moves end near the catalogue day ──");
{
  const { run } = await import("./feed-stale-moves.suite.mjs");
  const n = await run();
  t("feed stale moves suite", n === 0, `${n} failed`);
}

console.log("── feed lead rank ──");
{
  const { run } = await import("./feed-rank.suite.mjs");
  const n = await run();
  t("feed lead rank suite", n === 0, `${n} failed`);
}

console.log("── custom reads ──");
{
  const a = await import("./custom-reads.suite.mjs");
  const b = await import("./custom-reads-pipe.suite.mjs");
  const n = (await a.run()) + (await b.run());
  t("custom reads suites", n === 0, `${n} failed`);
}

console.log("── face stamp keeps group subjects clean ──");
{
  const { run } = await import("./face-stamp-subject.suite.mjs");
  const n = await run();
  t("face stamp subject suite", n === 0, `${n} failed`);
}

console.log("── reads check Oct 28 regressions ──");
{
  const { run } = await import("./reads-check-oct28.suite.mjs");
  const n = await run();
  t("reads check Oct 28 suite", n === 0, `${n} failed`);
}

console.log("── reads check Nov 11 regressions ──");
{
  const { run } = await import("./reads-check-nov11.suite.mjs");
  const n = await run();
  t("reads check Nov 11 suite", n === 0, `${n} failed`);
}

console.log("── card links follow the written number (SL, promo codes) ──");
{
  const { run } = await import("./stamp-promo-numbers.suite.mjs");
  const n = await run();
  t("stamp promo numbers suite", n === 0, `${n} failed`);
}


console.log("── no PPT history in public outputs ──");
{
  const n = await runNoPptPublicTests();
  t("no-PPT public suite", n === 0, `${n} failed`);
}
console.log("── PkmnPrices: raw private, derived market-depth only ──");
{
  const n = await runNoPppRawPublicTests();
  t("no-PPP-raw public suite", n === 0, `${n} failed`);
}
console.log("── ppp dual-run ──");
{
  const n = await runPppRefreshTests();
  t("ppp refresh suite", n === 0, `${n} failed`);
}
{
  const n = await runPppCompareTests();
  t("ppp compare suite", n === 0, `${n} failed`);
}
{
  const n = await runPppReplaceTests();
  t("ppp replace suite", n === 0, `${n} failed`);
}
{
  const n = await runPptOffTests();
  t("ppt off suite", n === 0, `${n} failed`);
}
{
  const n = await runPrivatePppTests();
  t("private ppp suite", n === 0, `${n} failed`);
}
{
  const n = await runPppEnrichTests();
  t("ppp enrich lane caps suite", n === 0, `${n} failed`);
}
{
  const n = await runPppSealedHistoryTests();
  t("ppp sealed history suite", n === 0, `${n} failed`);
}
console.log("── movers name their own window ──");
{
  const { run } = await import("./movers-window.suite.mjs");
  const n = await run();
  t("movers window suite", n === 0, `${n} failed`);
}

console.log("── public index line (value-weighted) ──");
{
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, [join(ROOT, "scripts/tests/public-index-line.test.mjs")], { encoding: "utf8" });
  process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
  t("public index line suite", r.status === 0);
}
console.log("── long index history ──");
{
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, [join(ROOT, "scripts/tests/index-history.test.mjs")], { encoding: "utf8" });
  process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
  t("long index history suite", r.status === 0);
}
console.log("── chart fill sources ──");
{
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, [join(ROOT, "scripts/tests/fill-history.test.mjs")], { encoding: "utf8" });
  process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
  t("chart fill suite", r.status === 0);
}
console.log("── listings-led tracker ──");
{
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, [join(ROOT, "scripts/tests/tracker.test.mjs")], { encoding: "utf8" });
  process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");
  t("tracker suite", r.status === 0);
}
console.log("── high-value spike guard ──");
t("high-value spike suite", runHighValueSpikeTests() === 0);
runVariantTagTests(t);
runReadTagTests(t);

console.log("── index stress ──");
{
  const n = runStressTests();
  t("stress suite", n === 0, `${n} failed`);
}

console.log("── chain-linked entry ──");
{
  const prices = new Map([
    ["a", new Map([["2026-03-31", 100], ["2026-04-01", 110]])],
    ["b", new Map([["2026-04-01", 50]])],
  ]);
  const elig = new Map([["2026-03-31", new Set(["a"])], ["2026-04-01", new Set(["a", "b"])]]);
  const entered = enterIndex(["2026-03-31", "2026-04-01"], prices, elig, ["a", "b"]);
  t("new constituent does not jump a chain-linked index", entered.points[1].equal === 110 && entered.points[1].entered === 1, JSON.stringify(entered.points[1]));
  const kept = keepMarch31(
    { series: { backfill: { anchorUsed: "2026-09-25", points: [{ date: "2026-09-25", equal: 100 }] } } },
    { series: { backfill: { anchorUsed: "2026-03-31", points: [{ date: "2026-03-31", equal: 100 }] } } },
  );
  t("an earlier PPT-built series is not kept in a public build", kept.series.backfill.anchorUsed === "2026-09-25" && !kept.series.backfill.keptBecauseUnmounted);
}

console.log("── search rank ──");
{
  const rows = [
    { id: "a", name: "Umbreon VMAX", set: "Evolving Skies", number: "215", kind: "single", aliases: ["moonbreon"], price: 1 },
    { id: "b", name: "Krabby", set: "Base", kind: "single", aliases: [], price: 2 },
    { id: "c", name: "151 Elite Trainer Box", set: "151", kind: "sealed", subtype: "etb", aliases: ["etb", "151"], price: 3 },
  ];
  t("moonbreon alias", searchItems(rows, "moonbreon")[0]?.id === "a");
  t("bb is not inside Krabby", searchItems(rows, "bb").length === 0);
  t("151 etb is sealed", searchItems(rows, "151 etb")[0]?.id === "c");
}

console.log("── private ppt push ──");
{
  const n = await runPrivatePptTests();
  t("private ppt suite", n === 0, `${n} failed`);
}

console.log("── ppt paths ──");
{
  const n = await runPptPathTests();
  t("ppt path suite", n === 0, `${n} failed`);
}


console.log("── sealed cutouts ──");
{
  const { run } = await import("./sealed-cutouts.suite.mjs");
  const n = await run();
  t("sealed cutouts suite", n === 0, `${n} failed`);
}

console.log("── read images ──");
{
  const { run } = await import("./read-images.suite.mjs");
  const n = await run();
  t("read images suite", n === 0, `${n} failed`);
}

console.log("── feature suites ──");
{
  const { readdir } = await import("node:fs/promises");
  // A suite file with no run() used to count as "1 failed" and hide the cause.
  const missingRunDetail = (file, mod) => (typeof mod?.run === "function" ? "" : `missing run() export: ${file}`);
  const named = missingRunDetail("fixture.suite.mjs", {});
  t("a suite with no run() names the file", named === "missing run() export: fixture.suite.mjs", named);
  t("a suite with run() is not missing", missingRunDetail("fixture.suite.mjs", { run() { return 0; } }) === "");
  const names = (await readdir(new URL(".", import.meta.url))).filter((n) => n.endsWith(".suite.mjs")).sort();
  for (const name of names) {
    const mod = await import("./" + name);
    const gap = missingRunDetail(name, mod);
    if (gap) {
      t(gap, false);
      continue;
    }
    const n = await mod.run();
    t(name, n === 0, `${n} failed`);
  }
}

console.log("── set reads carry no card-only chips ──");
{
  const { run } = await import("./set-read-chips.suite.mjs");
  const n = await run();
  t("set read chips suite", n === 0, `${n} failed`);
}

console.log("── set source groups ──");
{
  const { auditGroups, foreignGroups } = await import("../lib/set-audit.mjs");
  const { eraOf } = await import("../lib/public-bundle.mjs");
  const { readdir } = await import("node:fs/promises");
  const here = join(dirname(fileURLToPath(import.meta.url)), "../..");
  const mk = (groupId, pid = groupId * 10) => ({ groupId, tcgplayerProductId: pid, set: `g${groupId}` });
  t("a fold in the allowlist stays one set", auditGroups([mk(24451), mk(24722), mk(24837, 1)]).sets.size === 2);
  const gidOf = new Map([[1, 24451], [2, 24451], [3, 24722]]);
  t("a set with a card from a second group fails", foreignGroups([{ pid: 1 }, { pid: 2 }, { pid: 3 }], gidOf).length === 1);
  t("a set with a folded group passes", foreignGroups([{ pid: 3 }, { pid: 3 }, { pid: 9 }], new Map([[3, 24722], [9, 24837]])).length === 0);
  const live = JSON.parse(await readFile(join(here, "data/catalog/tcgcsv-latest.json"), "utf8"));
  const pidGroup = new Map(live.items.map((i) => [Number(i.tcgplayerProductId), Number(i.groupId)]));
  const dir = join(here, "research/assets/public/sets");
  const bad = [];
  for (const f of (await readdir(dir)).filter((x) => x.endsWith(".json"))) {
    const doc = JSON.parse(await readFile(join(dir, f), "utf8"));
    const extra = foreignGroups(doc.items || [], pidGroup);
    if (extra.length) bad.push(`${f}: ${extra.slice(0, 3).join(",")}`);
  }
  t("every published set holds one source group, plus allowlisted folds", bad.length === 0, bad.slice(0, 5).join(" | ") + (bad.length ? " | files=" + bad.map((b) => b.split(":")[0]).join(",") : ""));
  const others = [...auditGroups(live.items).sets.values()].map((x) => x.items[0].set).filter((n) => eraOf(n) === "Other");
  t("every set from the catalog has a named era", others.length === 0, others.join(", "));
  t("vintage and POP sets sit in their era", eraOf("Skyridge") === "Original" && eraOf("POP Series 5") === "Promos and extras");
}

console.log("── catch-all group keeps the card's own tag ──");
{
  const { run } = await import("./misc-set-title.suite.mjs");
  const n = await run();
  t("misc set title suite", n === 0, `${n} failed`);
}

console.log("── supply shifts compare whole counts only ──");
{
  const { run } = await import("./supply-shifts.suite.mjs");
  const n = await run();
  t("supply shifts suite", n === 0, `${n} failed`);
}

console.log("── IR and SIR watch ──");
{
  const { run } = await import("./ir-sir-watch.suite.mjs");
  const n = await run();
  t("IR and SIR watch suite", n === 0, `${n} failed`);
}

console.log("── one printing count ──");
{
  const { run } = await import("./count-rule.suite.mjs");
  const n = await run();
  t("count rule suite", n === 0, `${n} failed`);
}

console.log("── feed mix cap ──");
{
  const { run } = await import("./feed-mix.suite.mjs");
  const n = await run();
  t("feed mix suite", n === 0, `${n} failed`);
}

console.log("── read type ──");
{
  const { run } = await import("./read-type.suite.mjs");
  const n = await run();
  t("read type suite", n === 0, `${n} failed`);
}

console.log("── discord sealed spread ──");
{
  const { run } = await import("./discord-spread.suite.mjs");
  const n = await run();
  t("discord sealed spread suite", n === 0, `${n} failed`);
}

console.log("── depth flow window ──");
{
  const { run } = await import("./depth-flow.suite.mjs");
  const n = await run();
  t("depth flow window suite", n === 0, `${n} failed`);
}

console.log(`\n${pass} passed · ${fail} failed`);
if (fail) process.exit(1);
