// A rejected day push warns and the run continues. A retry that lands pushes once.
// The nightly day commit and the price commits call scripts/git-push-retry.sh.
import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(ROOT, "scripts/git-push-retry.sh");

function runScript(bin, extraEnv = {}) {
  return new Promise((resolve) => {
    const child = spawn("sh", [SCRIPT], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GIT_PUSH_RETRY_NO_SLEEP: "1", ...extraEnv },
    });
    let out = "";
    child.stdout.on("data", (buf) => { out += buf; });
    child.stderr.on("data", (buf) => { out += buf; });
    child.on("close", (code) => resolve({ code, out }));
  });
}

async function fakeGit(dir, body) {
  const bin = join(dir, "bin");
  await mkdir(bin);
  const path = join(bin, "git");
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
  return bin;
}

export async function run() {
  let fail = 0;
  const t = (name, cond) => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}`); }
  };

  const wf = await readFile(join(ROOT, ".github/workflows/update-sealed-prices.yml"), "utf8");
  t("the nightly comment fills a date when the archive has it", wf.includes("Fill a date when the archive has it.") && wf.includes("Do not invent a day the archive does not have.") && !wf.includes("Those five days stay gaps.") && !wf.includes("Do not backfill them."));
  const dayAt = wf.indexOf("- name: Commit today's TCGCSV day");
  const dayStep = wf.slice(dayAt, wf.indexOf("- name:", dayAt + 10));
  const priceAt = wf.indexOf("- name: Commit price data (before anything reports on it)");
  const priceStep = wf.slice(priceAt, wf.indexOf("- name:", priceAt + 10));
  t("the day commit is not continue-on-error", dayAt > 0 && !dayStep.includes("continue-on-error"));
  t("the day commit warns through the retry script", dayStep.includes("GIT_PUSH_RETRY_MODE=day") && dayStep.includes("GIT_PUSH_RETRY_DAY="));
  t("the price commit warns and continues through the retry script", priceStep.includes("GIT_PUSH_RETRY_MODE=price"));
  const calls = wf.match(/sh scripts\/git-push-retry\.sh/g) || [];
  t("the day commit and both price commits use the retry script", calls.length === 3 && wf.includes("- name: Commit today's TCGCSV day") && wf.includes("- name: Commit price data (before anything reports on it)") && wf.includes("- name: Commit updated prices"));
  t("a failed day push is not only a warning", !wf.includes("not pushed after 3 tries"));

  const failDir = await mkdtemp(join(tmpdir(), "push-retry-fail-"));
  const failBin = await fakeGit(failDir, `echo "$@" >> "${failDir}/log"
if [ "$1" = "push" ]; then exit 1; fi
exit 0`);
  const summary = join(failDir, "summary.txt");
  const failed = await runScript(failBin, { GIT_PUSH_RETRY_MODE: "day", GIT_PUSH_RETRY_DAY: "2026-10-04", GITHUB_STEP_SUMMARY: summary });
  const failLog = await readFile(join(failDir, "log"), "utf8");
  const failSummary = await readFile(summary, "utf8");
  t("a rejected day push gives a warning and the run continues", failed.code === 0 && failed.out.includes("::warning::") && failed.out.includes("2026-10-04") && failed.out.includes("Reason:") && failSummary.includes("2026-10-04") && failLog.split("\n").filter((line) => line === "push").length === 3);
  await rm(failDir, { recursive: true, force: true });

  const priceDir = await mkdtemp(join(tmpdir(), "push-retry-price-"));
  const priceBin = await fakeGit(priceDir, `echo "$@" >> "${priceDir}/log"
if [ "$1" = "push" ]; then exit 1; fi
exit 0`);
  const priceSummary = join(priceDir, "summary.txt");
  const price = await runScript(priceBin, { GIT_PUSH_RETRY_MODE: "price", GITHUB_STEP_SUMMARY: priceSummary });
  const priceNote = await readFile(priceSummary, "utf8");
  t("a rejected price push warns in the run summary and continues", price.code === 0 && price.out.includes("::warning::") && priceNote.includes("Price data push was still rejected after 3 tries.") && priceNote.includes("Reason:"));
  await rm(priceDir, { recursive: true, force: true });

  const okDir = await mkdtemp(join(tmpdir(), "push-retry-ok-"));
  const okBin = await fakeGit(okDir, `echo "$@" >> "${okDir}/log"
exit 0`);
  const ok = await runScript(okBin);
  const okLog = await readFile(join(okDir, "log"), "utf8");
  t("a push that lands exits 0", ok.code === 0 && okLog.trim() === "push");
  await rm(okDir, { recursive: true, force: true });

  const retryDir = await mkdtemp(join(tmpdir(), "push-retry-retry-"));
  const retryBin = await fakeGit(retryDir, `echo "$@" >> "${retryDir}/log"
if [ "$1" = "push" ]; then
  n=$(grep -c '^push$' "${retryDir}/log" || true)
  if [ "$n" = "1" ]; then exit 1; fi
fi
exit 0`);
  const retried = await runScript(retryBin);
  const retryLog = await readFile(join(retryDir, "log"), "utf8");
  t("a successful retry pushes once", retried.code === 0 && retryLog.split("\n").filter((line) => line === "push").length === 2 && retryLog.includes("pull --rebase --autostash origin main"));
  await rm(retryDir, { recursive: true, force: true });

  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("git-push-retry.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
