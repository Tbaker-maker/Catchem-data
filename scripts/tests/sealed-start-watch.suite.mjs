// 07:00 UTC start watch. No GitHub calls. No price dispatch.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ISSUE_TITLE, startedBeforeCutoff, shouldAlarm } from "../lib/sealed-start-watch.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const DAY = "2026-12-07";

export async function run() {
  let fail = 0;
  const t = (name, cond) => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}`); }
  };

  const at = (hhmmss) => ({ run_started_at: `${DAY}T${hhmmss}Z` });
  t("a 06:59 start is not an alarm", shouldAlarm([at("06:59:00")], DAY) === false);
  t("a 07:00 start is not an alarm", startedBeforeCutoff([at("07:00:00.000")], DAY) === true && shouldAlarm([at("07:00:00.000")], DAY) === false);
  t("a 07:01 start is an alarm", shouldAlarm([at("07:01:00")], DAY) === true);
  t("a queued run with no start time is an alarm", shouldAlarm([{ run_started_at: null }], DAY) === true);
  t("yesterday's start does not count as today", shouldAlarm([{ run_started_at: "2026-12-06T04:00:00Z" }], DAY) === true);
  t("an earlier start still counts when a later run is only queued", shouldAlarm([at("04:02:00"), { run_started_at: null }], DAY) === false);
  t("an empty list is an alarm", shouldAlarm([], DAY) === true);
  t("the issue title is fixed", ISSUE_TITLE === "Update sealed prices did not start by 07:00 UTC");

  const wf = await readFile(join(ROOT, ".github/workflows/sealed-start-watch.yml"), "utf8");
  const script = await readFile(join(ROOT, "scripts/sealed-start-watch.mjs"), "utf8");
  const lib = await readFile(join(ROOT, "scripts/lib/sealed-start-watch.mjs"), "utf8");
  t("cron is 07:00 UTC", /cron:\s*"0 7 \* \* \*"/.test(wf));
  t("the job runs the watch script", wf.includes("node scripts/sealed-start-watch.mjs"));
  t("issues can be written and actions can be read", /issues:\s*write/.test(wf) && /actions:\s*read/.test(wf));
  t("the watch does not dispatch a price run", !wf.includes("createWorkflowDispatch") && !wf.includes("workflow_id:") && !script.includes("createWorkflowDispatch"));
  t("Discord uses the existing webhook env", script.includes("DISCORD_WEBHOOK_URL") && script.includes("Update sealed prices had not started by 07:00 UTC. This check does not start a run."));
  t("each fetch has a timeout", (script.match(/AbortSignal\.timeout\(20000\)/g) || []).length >= 2);
  t("new lines have no em dash or en dash", !/[\u2014\u2013]/.test([wf, script, lib, await readFile(new URL("./sealed-start-watch.suite.mjs", import.meta.url), "utf8")].join("\n")));

  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("sealed-start-watch.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
