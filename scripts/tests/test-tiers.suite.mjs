// The nightly degrades instead of dying: a reads failure withholds reads and
// prices still publish; a price safety failure still stops the run.
import { triage, parseLog, describe, precheckWouldBlock, precheckWouldWithhold } from "../lib/test-tiers.mjs";
import { readFile } from "node:fs/promises";

const log = (...body) => ["── price trust ──", "  ✓ price trust suite", ...body, "", "200 passed · 1 failed"].join("\n");

export async function run() {
  let fail = 0;
  const t = (name, cond, detail = "") => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}${detail ? " " + detail : ""}`); }
  };

  const reads = triage(log("── feature suites ──", "  FAIL price reads are at most one third", "  ✗ deep-reads.suite.mjs — 1 failed"));
  t("a reads test failure does not block prices", reads.blocked.length === 0, JSON.stringify(reads.blocked));
  t("a reads test failure withholds the reads files", reads.withheld.length === 1 && reads.withheld[0].key === "reads" && reads.paths.includes("research/assets/public/reads.json"));
  t("the withheld reads never include the price files", !reads.paths.some((p) => /sealed-prices|^data\//.test(p)));
  t("the summary says plainly what was withheld", /Prices fetch, commit and publish/.test(describe(reads)) && /Withheld: reads/.test(describe(reads)));

  const price = triage(log("── price trust ──", "  ✗ price trust suite — 2 failed"));
  t("a price safety failure still blocks", price.blocked.length === 1 && price.withheld.length === 0);
  t("the summary says prices did not publish", /Prices did not publish/.test(describe(price)));

  const copy = triage(log("── feature suites ──", "  FAIL published reads have no em dash and no banned word", "  ✗ rd6.suite.mjs — 1 failed"));
  t("a copy rule failure inside a reads suite still blocks", copy.blocked.length === 1);
  const nm = triage(log("── feature suites ──", "  FAIL sealed never shows a condition label", "  ✗ deep-reads.suite.mjs — 1 failed"));
  t("a sealed condition label failure blocks", nm.blocked.length === 1);

  const unknown = triage(log("── feature suites ──", "  ✗ brand-new-thing.suite.mjs — 1 failed"));
  t("a test in no group blocks (fail closed)", unknown.blocked.length === 1);

  const crashed = triage("── reads subprocess ──\n  ✓ reads subprocess: read-facts.test.mjs\nTypeError: boom\n");
  t("a runner that never printed its summary blocks", crashed.blocked.length === 1 && !crashed.finished);

  const stale = triage(log("── feature suites ──", "  FAIL reader files are within 2 days of the nightly date on counts.json", "  ✗ health-status.suite.mjs — 1 failed"));
  t("main's freshness never blocks the nightly that refreshes it", stale.blocked.length === 0 && stale.monitor.length === 1);
  const stalePr = triage(log("── feature suites ──", "  FAIL reader files are within 2 days of the nightly date on counts.json", "  ✗ health-status.suite.mjs — 1 failed"), "pr");
  t("main's freshness never blocks a pull request", stalePr.blocked.length === 0);
  const mixed = triage(log("── feature suites ──", "  FAIL reader files are within 2 days of the nightly date on counts.json", "  FAIL images.tcgplayer defaults on", "  ✗ health-status.suite.mjs — 2 failed"));
  t("a real failure next to a freshness one still blocks", mixed.blocked.length === 1);
  const readsPr = triage(log("── feature suites ──", "  ✗ deep-reads.suite.mjs — 1 failed"), "pr");
  t("on a pull request a reads failure is a named withheld group, not a block", readsPr.blocked.length === 0 && readsPr.withheld.length === 1 && readsPr.withheld[0].key === "reads");
  t("the pull request summary names the withheld group", /Withheld: reads/.test(describe(readsPr)));

  const sub = parseLog(log("── reads subprocess ──", "    FAIL the same high window", "  ✗ reads subprocess: read-facts.test.mjs — exit 1"));
  t("a reads subprocess failure keeps its inner test name", sub.failures[0]?.inner[0] === "the same high window");
  t("a reads subprocess failure withholds reads", triage(log("── reads subprocess ──", "  ✗ reads subprocess: reads-guard.test.mjs — exit 1")).withheld[0]?.key === "reads");

  const sv = triage(log("── feature suites ──", "  FAIL set value counts match priced singles", "  ✗ feature-data.suite.mjs — 1 failed"));
  t("a set value failure withholds only set value files", sv.blocked.length === 0 && sv.paths.every((p) => /set-value/.test(p)));

  const logo = triage(log("── feature suites ──", "  FAIL every set on /sets has a logo file mcdonald-s-promos-2026", "  ✗ image-coverage.suite.mjs — 1 failed"));
  t("a missing logo is a warning and does not block prices", logo.blocked.length === 0 && logo.warning.length === 1 && /Warning only/.test(describe(logo)));
  const logoPr = triage(log("── feature suites ──", "  FAIL every set on /sets has a logo file mcdonald-s-promos-2026", "  ✗ image-coverage.suite.mjs — 1 failed"), "pr");
  t("a missing logo does not block a pull request", logoPr.blocked.length === 0 && logoPr.warning.length === 1);
  const thin = triage(log("── feature suites ──", "  FAIL no thin item in the first three", "  ✗ public-bundle.suite.mjs — 1 failed"));
  t("a thin lead is a warning, not a price block", thin.blocked.length === 0 && thin.warning.length === 1);
  const mixedLogo = triage(log("── feature suites ──", "  FAIL every set on /sets has a logo file x", "  FAIL prices disagree with the file", "  ✗ image-coverage.suite.mjs — 2 failed"));
  t("a real failure next to a logo warning still blocks", mixedLogo.blocked.length === 1 && mixedLogo.warning.length === 0);
  const nmLogo = triage(log("── feature suites ──", "  FAIL every set on /sets has a logo file and shows NM", "  ✗ image-coverage.suite.mjs — 1 failed"));
  t("a condition label next to a logo line still blocks", nmLogo.blocked.length === 1);

  const lateValue = triage(log("── feature suites ──", "  FAIL set value is built from one of the two newest daily files", "  ✗ feature-data.suite.mjs — 1 failed"), "pr");
  t("a late set-value file does not block a pull request", lateValue.blocked.length === 0 && lateValue.monitor.length === 1);
  const invented = triage(log("── feature suites ──", "  FAIL set value is built from one of the two newest daily files", "  FAIL top 10 prices are today's market and nothing is invented", "  ✗ feature-data.suite.mjs — 2 failed"), "pr");
  t("an invented price still blocks beside a late file", invented.blocked.length === 1);
  const stamp = triage(log("── feature suites ──", "  FAIL release checked dates match the radar file", "  ✗ feature-data.suite.mjs — 1 failed"), "pr");
  t("a radar stamp lag does not block a pull request", stamp.blocked.length === 0 && stamp.monitor.length === 1);
  const mapLag = triage(log("── feature suites ──", "  FAIL the committed map is caught up to the catalog", "  ✗ tcgcsv catalogue map suite — 1 failed"), "pr");
  t("a catalogue map that lags a new set does not block a pull request", mapLag.blocked.length === 0 && mapLag.monitor.length === 1);
  const mapHole = triage(log("── feature suites ──", "  FAIL mapped plus skipped is every single", "  ✗ tcgcsv catalogue map suite — 1 failed"), "pr");
  t("a mapper that drops a single still blocks", mapHole.blocked.length === 1);
  const ripBox = triage(log("── feature suites ──", "  FAIL published Evolving Skies box uses the catalog mean", "  ✗ rip-roi.suite.mjs — 1 failed"), "pr");
  t("a wrong Evolving Skies box price or mean still blocks", ripBox.blocked.length === 1 && ripBox.monitor.length === 0 && ripBox.warning.length === 0);

  const rb = (line) => ["── rebuild ──", line, "", "9 passed · 1 failed"].join("\n");
  const two = triage([log("── price trust ──", "  ✓ ok"), rb("  ✗ rebuild: build-feed.mjs")]);
  t("a feed builder failure withholds reads, prices still publish", two.blocked.length === 0 && two.withheld[0]?.key === "reads");
  t("a price page builder failure blocks", triage([log(), rb("  ✗ rebuild: build-public-bundle.mjs")]).blocked.length === 1);
  t("a missing rebuild log blocks", triage([log(), ""]).blocked.length === 1);

  // The workflow wiring: tests are triaged, withheld files are put back before
  // the feed commit, and one issue is opened or updated.
  const wf = await readFile(new URL("../../.github/workflows/update-sealed-prices.yml", import.meta.url), "utf8");
  const at = (s) => wf.indexOf(s);
  t("the nightly triages its tests", at("scripts/triage-tests.mjs") > 0);
  t("withheld files are put back before the feed commit", at("scripts/withhold-artifacts.mjs") > 0 && at("scripts/withhold-artifacts.mjs") < at("- name: Commit the rebuilt feed"));
  t("withheld files are put back before the publish", at("scripts/withhold-artifacts.mjs") < at("publish-public-data.mjs --push"));
  t("a failed or degraded nightly updates one issue", at("scripts/nightly-issue.mjs") > 0);
  t("a later failure names the step on that issue", at("--failed-step") > at("- name: Failure summary"));
  t("stale prices open one issue and do not dispatch a second run", at("scripts/prices-stale-issue.mjs") > at("- name: Failure summary") && !wf.includes("createWorkflowDispatch"));
  t("a red price run opens one fix branch", /open-price-fix\.mjs/.test(wf) && /pull-requests: write/.test(wf));
  const dog = await readFile(new URL("../../.github/workflows/watchdog.yml", import.meta.url), "utf8");
  t("the watchdog alarms on stale prices and does not gain a new dispatch", /prices-stale-issue\.mjs/.test(dog) && dog.split("createWorkflowDispatch").length === 2);
  t("the nightly checks out the branch tip, not the queued commit", /uses: actions\/checkout@v4\n\s+with:\n\s+ref: \$\{\{ github\.ref_name \}\}/.test(wf));
  t("a later feed crash withholds reads instead of stopping the publish", /build-feed\.mjs \|\| node scripts\/withhold-group\.mjs reads/.test(wf));

  const cutoutQa = triage(log("── feature suites ──", "  FAIL every showable product has a cutout or a review reason: tcgcsv-709095", "  ✗ sealed-cutout-qa.suite.mjs — 1 failed"));
  t("a sealed-cutout-qa failure does not block price steps", cutoutQa.blocked.length === 0, JSON.stringify(cutoutQa.blocked));
  t("a sealed-cutout-qa failure withholds cutout photos", cutoutQa.withheld.length === 1 && cutoutQa.withheld[0].key === "cutouts" && cutoutQa.paths.includes("research/assets/public/cutouts") && cutoutQa.paths.includes("research/assets/public/sealed-cutouts.json"));
  t("withheld cutouts never include the price files", !cutoutQa.paths.some((p) => /sealed-prices|^data\//.test(p)));
  const detExits = triage(log("── feature suites ──", "  ✗ build-feed run 1 exits 0 : pulse-feed.json is 13 days behind 2026-11-12", "  ✗ board-determinism.suite.mjs — 1 failed"));
  t("an inner build-feed run exits line withholds reads, not price safety", detExits.blocked.length === 0 && detExits.withheld.length === 1 && detExits.withheld[0].key === "reads");

  const pre = await readFile(new URL("../../.github/workflows/nightly-precheck.yml", import.meta.url), "utf8");
  t("the pre-check uses the same tiers", /triage-tests\.mjs[^\n]*--mode nightly/.test(pre));
  t("the pre-check warns on stale feed freshness, like the nightly test step", /FEED_FRESHNESS_WARN_ONLY:\s*"1"/.test(pre));
  const decideAt = pre.indexOf("scripts/precheck-decision.mjs");
  const exitAt = pre.indexOf('echo "exit=$code"');
  const failAt = pre.indexOf("steps.tests.outputs.exit != '0'");
  // Dec 11, 2026: the pre-check tested main without the rebuild, so the reads break
  // only showed in the price run. It now rebuilds first and fails on a withheld group.
  const rebuildAt = pre.indexOf("scripts/nightly-rebuild.sh");
  const testsAt = pre.indexOf("scripts/tests/run-tests.mjs");
  t("the pre-check rebuilds tonight's files before it runs the tests", rebuildAt > 0 && rebuildAt < testsAt && /triage-tests\.mjs[^\n]*\/tmp\/rebuild\.log/.test(pre));
  t("the pre-check fails when rebuilt files would be withheld", /precheck-decision\.mjs[^\n]*--fail-on-withheld/.test(pre));
  t("the pre-check has room to finish the rebuild", Number((pre.match(/timeout-minutes:\s*(\d+)/) || [])[1]) >= 150);
  t("the pre-check fail step keys off the decision exit", decideAt > 0 && decideAt < exitAt && exitAt < failAt && !pre.includes('[ "$guard" != 0 ] && code=1'));

  // Run 45983980128. Names are the inner FAIL lines from that dry-run summary.
  // Guard audit on that commit exits 0 (its log was redirected, not printed).
  const sep = "\u2014";
  const nov27 = [
    "── feature suites ──",
    "  FAIL the listing sentence is the footer, not every card",
    "  FAIL every price lead read has a price, a window, and a clean headline",
    "  FAIL the lead is not only small 7-day moves",
    `  ✗ public-bundle.suite.mjs ${sep} 3 failed`,
    "  FAIL current reads, search, and index wrote",
    `  ✗ publish-writes.suite.mjs ${sep} 1 failed`,
    "  FAIL board is 200 to 400 reads",
    "  FAIL deep reads exist",
    "  FAIL every set dive total covers the cards it names",
    "  FAIL the published Mega Evolution rarity line does not say did best on a down year",
    "  FAIL new deep types are on the board",
    "  FAIL year-range, year-ago, and season reads are on the board",
    `  ✗ deep-reads.suite.mjs ${sep} 6 failed`,
    "",
    "294 passed · 3 failed",
  ].join("\n");
  const nov = triage(nov27, "nightly");
  const novDecision = precheckWouldBlock(nov, 0);
  t("the Nov 27 dry run does not block tonight's prices", novDecision.block === false && nov.blocked.length === 0, JSON.stringify(nov.blocked.map((f) => f.name)));
  t("the Nov 27 dry run still withholds reads", nov.withheld.length === 1 && nov.withheld[0].key === "reads" && nov.withheld[0].tests.length === 3);
  t("a red guard audit still blocks the pre-check", precheckWouldBlock(nov, 1).block === true);
  t("the pre-check names a withheld reads group so it can fail loudly", precheckWouldWithhold(nov).withhold === true && precheckWouldWithhold(nov).groups.includes("reads"));
  t("a clean pre-check withholds nothing", precheckWouldWithhold({ blocked: [], withheld: [] }).withhold === false);

  const safety = triage(log("── feature suites ──", "  FAIL sealed never shows a condition label", `  ✗ public-bundle.suite.mjs ${sep} 1 failed`));
  t("a sealed condition label inside the same suite still blocks", safety.blocked.length === 1 && precheckWouldBlock(safety, 0).block === true);
  const sold = triage(log("── feature suites ──", "  FAIL the public line says sold", `  ✗ publish-writes.suite.mjs ${sep} 1 failed`));
  t("sold wording still blocks", sold.blocked.length === 1 && precheckWouldBlock(sold, 0).block === true);
  const leak = triage(log("── feature suites ──", "  FAIL a private value is on the page", `  ✗ public-bundle.suite.mjs ${sep} 1 failed`));
  t("a private leak still blocks", leak.blocked.length === 1 && precheckWouldBlock(leak, 0).block === true);
  const copyStill = triage(log("── feature suites ──", "  FAIL published reads have no em dash and no banned word", `  ✗ rd6.suite.mjs ${sep} 1 failed`));
  t("a copy rule still blocks beside the Nov 27 names", copyStill.blocked.length === 1);
  const mixedBoard = triage([
    "── feature suites ──",
    "  FAIL the listing sentence is the footer, not every card",
    "  FAIL counts add up and slabs stay at zero",
    `  ✗ public-bundle.suite.mjs ${sep} 2 failed`,
    "",
    "10 passed · 1 failed",
  ].join("\n"));
  t("a real counts failure next to a board check still blocks", mixedBoard.blocked.length === 1 && mixedBoard.withheld.length === 0);

  // Upstream shape checks (run #435, 2026-12-09 and 10): a TCGplayer drop or regroup
  // must withhold one group, never stop the price commit. Price checks stay in block.
  const subLog = (name, ...inner) => ["── subprocess tests ──", ...inner.map((n) => `    FAIL ${n}`), `  ✗ ${name} ${sep} exit 1`];
  const costcoDrop = triage(log(...subLog("subprocess: costco-exclusives.test.mjs", "tcgcsv-610741 is in the catalog, or TCGplayer no longer prices it on 2026-12-10")));
  t("a Costco catalog drop withholds and does not block prices", costcoDrop.blocked.length === 0 && costcoDrop.withheld.length === 1 && costcoDrop.withheld[0].key === "costco-registry" && costcoDrop.paths.length === 0);
  t("the summary says no file is held back", /Prices fetch, commit and publish/.test(describe(costcoDrop)) && /no file held back: Costco/.test(describe(costcoDrop)));
  const costcoCount = triage(log(...subLog("subprocess: costco-exclusives.test.mjs", "18 sealed Costco products", "every product is priced or checking")));
  t("the Costco row count is a registry check", costcoCount.blocked.length === 0 && costcoCount.withheld.length === 1);
  const costcoPrice = triage(log(...subLog("subprocess: costco-exclusives.test.mjs", "tcgcsv-610741 catalog price is the TCGCSV market price on 2026-12-10")));
  t("a Costco catalog price that is not the TCGCSV market price still blocks", costcoPrice.blocked.length === 1 && costcoPrice.withheld.length === 0);
  const costcoMixed = triage(log(...subLog("subprocess: costco-exclusives.test.mjs", "tcgcsv-610741 is in the catalog, or TCGplayer no longer prices it on 2026-12-10", "tcgcsv-1 has no price because TCGCSV has none on 2026-12-10")));
  t("one price check among registry checks keeps the whole file blocking", costcoMixed.blocked.length === 1 && costcoMixed.withheld.length === 0);
  const costcoInvented = triage(log(...subLog("subprocess: costco-exclusives.test.mjs", "no invented release date")));
  t("a copy and date rule inside the Costco file still blocks", costcoInvented.blocked.length === 1);
  const costcoBare = triage(log(...subLog("subprocess: costco-exclusives.test.mjs")));
  t("a Costco runnerCrash with no named test still blocks", costcoBare.blocked.length === 1);
  const otherSub = triage(log(...subLog("subprocess: price-sanity.test.mjs", "a price outside its band is held")));
  t("any other subprocess test still blocks", otherSub.blocked.length === 1 && otherSub.withheld.length === 0);
  const regroup = triage(log("── set source groups ──", `  ✗ every published set holds one source group, plus allowlisted folds ${sep} sv-scarlet-and-violet-151.json: 2374 | files=sv-scarlet-and-violet-151.json,other-set.json`));
  t("a TCGplayer regroup withholds only the set pages it touched", regroup.blocked.length === 0 && regroup.withheld.length === 1 && regroup.withheld[0].key === "set-source-groups" && regroup.paths.join() === "research/assets/public/sets/sv-scarlet-and-violet-151.json,research/assets/public/sets/other-set.json", regroup.paths.join());
  const badFile = triage(log("── set source groups ──", `  ✗ every published set holds one source group, plus allowlisted folds ${sep} x | files=../../data/sealed-prices.json,ok.json`));
  t("a set file name that climbs out of the sets folder is never withheld", badFile.paths.join() === "research/assets/public/sets/ok.json", badFile.paths.join());
  const noEra = triage(log("── set source groups ──", "  ✗ every set from the catalog has a named era " + sep + " New Set"));
  t("a set with no named era is reported and prices still publish", noEra.blocked.length === 0 && noEra.withheld.length === 1);
  const prRegroup = triage(log("── set source groups ──", "  ✗ every published set holds one source group, plus allowlisted folds " + sep + " a.json: 1 | files=a.json"), "pr");
  t("on a pull request a regroup is a named withheld group, not a block", prRegroup.blocked.length === 0 && prRegroup.withheld.length === 1 && prRegroup.withheld[0].key === "set-source-groups");
  const prCostco = triage(log(...subLog("subprocess: costco-exclusives.test.mjs", "18 sealed Costco products")), "pr");
  t("on a pull request the Costco registry is a named withheld group, not a block", prCostco.blocked.length === 0 && prCostco.withheld.length === 1 && prCostco.withheld[0].key === "costco-registry");
  const runnerCrash = triage("── reads ──\n  ✓ a\n  ✗ the test runner stopped early in \"reads\" " + sep + " uncaught error: x\n\n1 passed · 1 failed");
  t("a runner runnerCrash is finished, named, and blocks", runnerCrash.finished === true && runnerCrash.blocked.length === 1 && /stopped early in \"reads\"/.test(describe(runnerCrash)));

  const thinNews = "    ✗ with PokeBeach and Bulbagarden blocked, the last 14 days still have 3+ card stories 1";
  const newsLog = (...lines) => log("── feature suites ──", ...lines, "  ✗ news-sources-gh.suite.mjs — 1 failed");
  for (const mode of ["nightly", "pr"]) {
    const result = triage(newsLog(thinNews), mode);
    t("thin card news is a warning in " + mode + " and lets prices continue", !precheckWouldBlock(result).block && result.warning.length === 1, JSON.stringify(result));
  }
  for (const line of [
    "    ✗ PokeBeach and Bulbagarden are never title-only fallbacks",
    "    ✗ ICv2 keeps no body text",
    "    ✗ published news has no em dash and no banned word",
  ]) {
    t("news source failure still blocks: " + line.slice(6), triage(newsLog(line)).blocked.length === 1);
    t("thin news mixed with another news failure still blocks: " + line.slice(6), triage(newsLog(thinNews, line)).blocked.length === 1);
  }
  t("a news suite failure without details still blocks", triage(newsLog()).blocked.length === 1);
  const thinNewsAndPrice = triage(log(thinNews, "  ✗ news-sources-gh.suite.mjs — 1 failed", "  ✗ price trust suite — 1 failed"));
  t("a separate price failure still blocks alongside thin news", thinNewsAndPrice.blocked.some((f) => f.name === "price trust suite"));

  const pr = await readFile(new URL("../../.github/workflows/pr-tests.yml", import.meta.url), "utf8");
  t("PR CI triages in pr mode", /triage-tests\.mjs[^\n]*--mode pr/.test(pr));
  t("main's artifact freshness runs only on main, not on PRs", /Artifact freshness[\s\S]{0,500}github\.event_name != 'pull_request'/.test(pr));
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("test-tiers.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
