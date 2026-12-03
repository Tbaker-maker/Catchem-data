import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listingsDrift } from "../lib/feature-data.mjs";
import { freshnessBlocks, stalePromisedPaths } from "../lib/static-asset-freshness.mjs";
import { LONG_WRITES, decideOverlap } from "../pr-tests-overlap.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

export async function run() {
  let fail = 0;
  const t = (name, cond) => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}`); }
  };

  const priceOpen = [{ name: "Update sealed prices", id: 100, status: "in_progress" }];
  const hooks = decideOverlap({ triggerName: "BUILD1 hooks", triggerId: 200, inProgressRuns: priceOpen });
  t("BUILD1 hooks while Update sealed prices is in progress does not start the suite", hooks.skip === true && hooks.reason.includes("Update sealed prices"));
  const otherShort = decideOverlap({
    triggerName: "eBay link check",
    triggerId: 201,
    inProgressRuns: [{ name: "Listing counts", id: 300, status: "in_progress" }],
  });
  t("another short hook waits while Listing counts is still running", otherShort.skip === true);
  const finished = decideOverlap({ triggerName: "Update sealed prices", triggerId: 100, inProgressRuns: priceOpen });
  t("Update sealed prices with no overlapping run still starts the suite", finished.skip === false && finished.reason.includes("Running the suite"));
  const both = decideOverlap({
    triggerName: "Update sealed prices",
    triggerId: 100,
    inProgressRuns: [...priceOpen, { name: "Listing counts", id: 301, status: "in_progress" }],
  });
  t("a finished price run still waits if Listing counts is open", both.skip === true && both.reason.includes("Listing counts"));
  const queued = decideOverlap({
    triggerName: "BUILD1 hooks",
    triggerId: 202,
    inProgressRuns: [{ name: "Update sealed prices", id: 101, status: "queued" }],
  });
  t("a queued price run has not started writing, so the suite may run", queued.skip === false);
  t("the long writes are the price run and listing counts", LONG_WRITES.join("|") === "Update sealed prices|Listing counts");

  const yml = await readFile(join(ROOT, ".github/workflows/pr-tests.yml"), "utf8");
  t("BUILD1 hooks still completes into pr-tests", yml.includes('- "BUILD1 hooks"'));
  t("Update sealed prices still completes into pr-tests", yml.includes('- "Update sealed prices"'));
  t("the suite job does not run when the overlap skip is true", yml.includes("needs: overlap") && yml.includes("needs.overlap.outputs.skip != 'true'"));
  t("a workflow_run still checks out main", yml.includes("ref: main"));
  t("artifact freshness and the full suite stay in the test job", yml.includes("node scripts/artifact-freshness.mjs") && yml.includes("node scripts/tests/run-tests.mjs"));
  const gate = (yml.match(/^    if: (.*)$/gm) || []).find((l) => l.includes("needs.overlap.outputs.skip")) || "";
  t("the suite job uses !cancelled(), not always()", gate.includes("!cancelled()") && !yml.includes("always()"));
  t("a failed overlap job still starts the suite job so the failure shows there", gate.includes("needs.overlap.result == 'failure'"));
  t("a failed overlap job fails the suite job on its first step before the suite", /steps:\n      - name: Overlap check failed\n(?:        #.*\n)+        if: needs\.overlap\.result == 'failure'\n        run: \|\n(?:.*\n)*?          exit 1\n      - uses: actions\/checkout@v4/.test(yml));

  const products = [{ id: "box-1", priceHistory: [{ date: "2026-12-01", filteredTotal: 4 }, { date: "2026-12-02", price: 3 }, { date: "2026-12-03", filteredTotal: 9 }] }];
  const miss = [{ id: "box-1", listingsCounted: { n: 8, date: "2026-12-03", prev: { n: 4, date: "2026-12-01" } } }];
  const match = [{ id: "box-1", listingsCounted: { n: 9, date: "2026-12-03", prev: { n: 4, date: "2026-12-01" } } }];
  t("a mismatched listings fixture fails the listings compare", listingsDrift(products, miss) > 0);
  t("a matched listings fixture does not fail that compare", listingsDrift(products, match) === 0);
  const feature = await readFile(join(ROOT, "scripts/tests/feature-data.suite.mjs"), "utf8");
  t("feature-data still checks listing counts against filteredTotal", feature.includes('t("listing counts match filteredTotal and skip empty nights"') && feature.includes("listingsDrift("));

  const nowMs = Date.parse("2026-12-02T12:00:00.000Z");
  const stale = stalePromisedPaths(["data/sealed-prices.json"], {
    lastChanged: { "data/sealed-prices.json": "2026-11-28T00:00:00.000Z" },
    nowMs,
    hours: 24,
  });
  t("a stale promised artifact still fails freshness", stale.length === 1 && stale[0].path === "data/sealed-prices.json" && freshnessBlocks("data/sealed-prices.json", 3, "") === true);
  const freshSrc = await readFile(join(ROOT, "scripts/artifact-freshness.mjs"), "utf8");
  t("artifact-freshness.mjs still exits when a promise is stale", freshSrc.includes("process.exit(1)") && freshSrc.includes("promised artifact"));

  const added = [
    await readFile(join(ROOT, "scripts/pr-tests-overlap.mjs"), "utf8"),
    await readFile(join(ROOT, "scripts/tests/pr-tests-overlap.suite.mjs"), "utf8"),
    yml,
  ].join("\n");
  t("the GitHub runs lookup times out", added.includes("AbortSignal.timeout"));
  t("the overlap gate has no em or en dash", !/[\u2013\u2014]/.test(added));
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("pr-tests-overlap.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
