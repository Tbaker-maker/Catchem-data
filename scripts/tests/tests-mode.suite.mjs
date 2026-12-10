// Break-glass price-only mode: the flag, the runner selection, the retry rule,
// and that a price safety failure still blocks.
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveTestsMode, shouldRetry, PRICE_SAFETY_CHECKS, priceSafetyFiles } from "../lib/tests-mode.mjs";
import { triage } from "../lib/test-tiers.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");

export async function run() {
  let fail = 0;
  const t = (name, cond, detail = "") => {
    if (cond) console.log("  ok  " + name);
    else { fail++; console.error("  FAIL " + name + (detail ? ": " + detail : "")); }
  };

  // Flag: price-only only for a manual dispatch that picked it.
  t("scheduled run is full", resolveTestsMode("schedule", "") === "full");
  t("scheduled run stays full even if an input says price-only", resolveTestsMode("schedule", "price-only") === "full");
  t("manual run with no input is full", resolveTestsMode("workflow_dispatch", undefined) === "full");
  t("manual run with full is full", resolveTestsMode("workflow_dispatch", "full") === "full");
  t("manual run with price-only is price-only", resolveTestsMode("workflow_dispatch", "price-only") === "price-only");
  t("a pull request is full", resolveTestsMode("pull_request", "price-only") === "full");
  t("an unknown value is full", resolveTestsMode("workflow_dispatch", "prices") === "full");

  // Retry rule.
  const done = "  ok x\n\n3 passed · 1 failed\n";
  const crash = "FAIL something\n";
  t("full retries after a failure with a summary", shouldRetry({ mode: "full", firstExit: 1, firstLog: done }) === true);
  t("full retries after a crash with no summary (unchanged)", shouldRetry({ mode: "full", firstExit: 1, firstLog: crash }) === true);
  t("price-only retries a failure that printed its summary", shouldRetry({ mode: "price-only", firstExit: 1, firstLog: done }) === true);
  t("price-only does not retry a crash with no summary", shouldRetry({ mode: "price-only", firstExit: 1, firstLog: crash }) === false);
  t("no retry after a pass", shouldRetry({ mode: "price-only", firstExit: 0, firstLog: done }) === false);

  // The kept list names the checks Tyler listed, and never the known tripwires.
  const files = priceSafetyFiles();
  for (const must of ["price-trust.test.mjs", "price-sanity.test.mjs", "listing-sample.test.mjs", "tcgcsv-day-guard.test.mjs", "publish-checks.test.mjs"])
    t("price-only keeps " + must, files.includes(must));
  for (const trip of ["costco-exclusives.test.mjs", "feature-data.suite.mjs", "rip-roi.suite.mjs", "celebration-30.suite.mjs"])
    t("price-only skips " + trip, !files.includes(trip));
  const { existsSync } = await import("node:fs");
  for (const f of files) t("kept file exists: " + f, existsSync(join(HERE, f)));

  // Inline copies: every assertion in price-only-inline.mjs is still in run-tests.mjs.
  const inline = readFileSync(join(HERE, "price-only-inline.mjs"), "utf8");
  const runner = readFileSync(join(HERE, "run-tests.mjs"), "utf8");
  const assertions = inline.split("\n").map((l) => l.trim()).filter((l) => /^t\(|^(const|let) .* = |^for \(let/.test(l) && !/^const t =/.test(l));
  const drift = assertions.filter((l) => !runner.includes(l));
  t("inline price-only checks match run-tests.mjs line for line (" + assertions.length + " lines)", drift.length === 0, drift.slice(0, 3).join(" | "));

  // The workflow: default full, price-only only through the resolver.
  const wf = readFileSync(join(ROOT, ".github/workflows/update-sealed-prices.yml"), "utf8");
  t("workflow_dispatch offers tests_mode full and price-only, default full", /tests_mode:[\s\S]{0,400}options:\s*\n\s*- full\s*\n\s*- price-only\s*\n\s*default: full/.test(wf));
  t("the Unit tests step picks the runner through scripts/tests-mode.mjs", /MODE="\$\(node scripts\/tests-mode\.mjs\)"/.test(wf) && /RUNNER="scripts\/tests\/run-tests\.mjs"/.test(wf) && /RUNNER="scripts\/tests\/price-only-tests\.mjs"/.test(wf));
  t("the crash retry skip applies only in price-only", /elif \[ "\$MODE" = "price-only" \] && ! grep -Eq/.test(wf));

  // End to end: a failing price safety file makes price-only exit 1, name it,
  // print the summary line, and triage blocks it.
  const dir = mkdtempSync(join(tmpdir(), "price-only-"));
  const bad = join(dir, "bad-price.test.mjs");
  writeFileSync(bad, 'console.error("  FAIL a published price is wrong");\nprocess.exit(1);\n');
  const child = spawnSync(process.execPath, [join(HERE, "price-only-child.mjs"), bad], { cwd: ROOT, encoding: "utf8" });
  t("the child fails on a failing price check", child.status === 1 && /FAIL a published price is wrong/.test(child.stderr));
  const silent = join(dir, "silent.suite.mjs");
  writeFileSync(silent, "export async function run() { return 2; }\n");
  const c2 = spawnSync(process.execPath, [join(HERE, "price-only-child.mjs"), silent], { cwd: ROOT, encoding: "utf8" });
  t("the child fails an export-only suite whose run() returns failures", c2.status === 1 && /2 failed/.test(c2.stderr));
  const crashFile = join(dir, "crash.test.mjs");
  writeFileSync(crashFile, 'throw new Error("boom at load");\n');
  const c3 = spawnSync(process.execPath, [join(HERE, "price-only-child.mjs"), crashFile], { cwd: ROOT, encoding: "utf8" });
  t("the child fails a file that throws while loading", c3.status === 1 && /boom at load/.test(c3.stderr));

  const log = ["PRICE-ONLY BREAK-GLASS MODE", "── price-only: price safety checks ──", "    FAIL a published price is wrong", "  ✗ price-only: price-sanity.test.mjs", "", "40 passed · 1 failed"].join("\n");
  const tr = triage(log, "nightly");
  t("triage blocks a price safety failure in the price-only log", tr.finished && tr.blocked.length === 1);

  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("tests-mode.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
