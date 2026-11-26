import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CHECK_HOUR_UTC, FINGERPRINT, WORKFLOW_NAME, decideNightlyRan, shouldDispatch, windowFor,
} from "../lib/nightly-ran.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const NOW = new Date("2026-11-26T13:05:00Z");

function sample(over) {
  return {
    event: "schedule",
    status: "completed",
    conclusion: "success",
    createdAt: "2026-11-26T04:01:00Z",
    databaseId: 99,
    ...over,
  };
}

export async function run() {
  let fail = 0;
  const t = (name, cond, detail) => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}${detail ? ` (${detail})` : ""}`); }
  };

  const win = windowFor(NOW);
  t("the window starts at 04:00 UTC today", win.start.toISOString() === "2026-11-26T04:00:00.000Z");
  t("the check hour is 13:00 UTC", CHECK_HOUR_UTC === 13);
  t("the fingerprint is stable", FINGERPRINT === "nightly-ran:update-sealed-prices");
  t("the workflow name matches the price run", WORKFLOW_NAME === "Update sealed prices");
  t("the check never dispatches a price run", shouldDispatch() === false);

  const ok = decideNightlyRan([sample()], NOW);
  t("a scheduled success is ok and closes the alert", ok.ok === true && ok.fixed === true && ok.reason === "scheduled-success");

  const missing = decideNightlyRan([], NOW);
  t("no scheduled run is a P1 missing alert", missing.ok === false && missing.reason === "scheduled-missing" && missing.severity === "P1" && /did not dispatch/i.test(missing.alreadyDid));

  const failed = decideNightlyRan([sample({ conclusion: "failure" })], NOW);
  t("a scheduled failure is a P1 alert", failed.ok === false && failed.reason === "scheduled-failed" && failed.severity === "P1");

  const late = decideNightlyRan([sample({ status: "in_progress", conclusion: "" })], NOW);
  t("a still-running scheduled job is a late P2, not missing", late.ok === false && late.reason === "scheduled-late" && late.severity === "P2");

  const onlyManual = decideNightlyRan([sample({ event: "workflow_dispatch", conclusion: "success" })], NOW);
  t("a manual success does not count as the scheduled run", onlyManual.ok === false && onlyManual.reason === "scheduled-missing" && onlyManual.manualSuccess === true);

  const yesterday = decideNightlyRan([sample({ createdAt: "2026-11-25T04:01:00Z" })], NOW);
  t("yesterday's scheduled run does not count today", yesterday.ok === false && yesterday.reason === "scheduled-missing");

  const cancelled = decideNightlyRan([sample({ conclusion: "cancelled" })], NOW);
  t("a cancelled scheduled run did not succeed", cancelled.ok === false && cancelled.reason === "scheduled-failed");

  const lib = await readFile(join(ROOT, "scripts/lib/nightly-ran.mjs"), "utf8");
  const cli = await readFile(join(ROOT, "scripts/nightly-ran-check.mjs"), "utf8");
  const yml = await readFile(join(ROOT, ".github/workflows/nightly-ran.yml"), "utf8");
  t("the check and workflow never dispatch a price run", !/createWorkflowDispatch|workflow_dispatch:.*update-sealed|gh workflow run/.test(cli + yml) && /Did not dispatch|does not start another run|never dispatches/.test(lib));
  t("the workflow is scheduled at 13:00 UTC", /cron:\s*"0 13 \* \* \*"/.test(yml));
  t("the workflow can also be run by hand", /workflow_dispatch:/.test(yml));
  t("the workflow writes a catchem-alert issue", /nightly-ran-check|catchem-alert|FINGERPRINT/.test(yml + cli));
  t("the workflow name is Nightly ran check", /^name:\s*Nightly ran check\s*$/m.test(yml));

  return fail;
}
