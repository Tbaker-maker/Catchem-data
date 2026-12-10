// scripts/tests/price-only-tests.mjs
// Break-glass: price safety checks only. Used ONLY when Update sealed prices is
// dispatched by hand with tests_mode: price-only. The full runner
// (scripts/tests/run-tests.mjs) is untouched and still runs on every scheduled
// run and every pull request.
//
// Each kept check runs in its own child process, so one crash is named and the
// summary line is always printed. Output uses the run-tests.mjs log format so
// scripts/triage-tests.mjs sorts it with the same tiers.
import "./hermetic-env.mjs";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PRICE_SAFETY_CHECKS } from "../lib/tests-mode.mjs";
import { runPriceOnlyInlineChecks } from "./price-only-inline.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
let pass = 0, fail = 0;
const t = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
};

console.log("PRICE-ONLY BREAK-GLASS MODE: only the price safety checks below ran.");

console.log("── price-only: price safety checks ──");
for (const check of PRICE_SAFETY_CHECKS.filter((c) => c.kind === "file")) {
  const r = spawnSync(process.execPath, [join(HERE, "price-only-child.mjs"), join(HERE, check.name)], {
    cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 10 * 60 * 1000,
  });
  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const lines = out.split("\n").filter((line) => /FAIL|✗/.test(line));
  for (const line of lines) console.error(`    ${line.trim()}`);
  if (r.status !== 0 && !lines.length) {
    const why = r.error ? String(r.error.message || r.error) : ((r.stderr || "").trim().split("\n").filter(Boolean).slice(-1)[0] || `exit ${r.status}`);
    console.error(`    FAIL ${check.name} did not finish: ${why.slice(0, 200)}`);
  }
  t(`price-only: ${check.name}`, r.status === 0, r.status === 0 ? "" : `exit ${r.status}`);
}

await runPriceOnlyInlineChecks(t);

// Skipped: every other test file in scripts/tests. Inline runner sections are
// listed apart, and an inline section whose checks price-only copied is left out.
const kept = new Set(PRICE_SAFETY_CHECKS.map((c) => c.name));
const files = readdirSync(HERE).filter((n) => /\.(test|suite)\.mjs$/.test(n) && !/^price-only-/.test(n)).sort();
const skippedFiles = files.filter((n) => !kept.has(n));
const inlineKept = new Set(PRICE_SAFETY_CHECKS.filter((c) => c.kind === "inline").map((c) => c.name.replace(/^inline: /, "")));
const INLINE_SECTIONS = ["index math", "venue gate (RT-4a)", "sealed premium (thin-n aware)", "merge-by-date (8-vs-329 guard)", "artifact contracts (yesterday's committed run)", "share-card mint smoke", "chain-linked entry", "search rank", "set source groups"];
const skippedInline = INLINE_SECTIONS.filter((s) => !inlineKept.has(s));

console.log("\n── price-only: skipped non-price checks ──");
console.log(`Skipped ${skippedFiles.length} test files and ${skippedInline.length} inline runner sections. They did not run and cannot block this run.`);
for (const s of skippedInline) console.log(`  skipped inline section: ${s}`);
for (const f of skippedFiles) console.log(`  skipped file: ${f}`);

console.log(`\n${pass} passed · ${fail} failed`);
if (fail) process.exit(1);
