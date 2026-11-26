// Pull the failing step log for a red main or nightly run and write it to
// the matching catchem-alert issue, with a reproduce command.
import { execFileSync } from "node:child_process";
import { applyAlertFromEnv } from "./lib/alert-apply.mjs";
import {
  alreadyRecorded, collectBody, fingerprintFor, redactLog, shouldCollect,
} from "./lib/self-repair.mjs";

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8" });
}

const fixture = process.argv.includes("--fixture");
const input = fixture
  ? JSON.parse(process.argv[process.argv.indexOf("--fixture") + 1] || "{}")
  : {
      workflowName: process.env.CATCHEM_WORKFLOW_NAME,
      conclusion: process.env.CATCHEM_CONCLUSION,
      headBranch: process.env.CATCHEM_HEAD_BRANCH,
      runId: process.env.CATCHEM_RUN_ID,
      runUrl: process.env.CATCHEM_RUN_URL,
      sha: process.env.CATCHEM_SHA,
    };

const gate = shouldCollect(input);
console.log(JSON.stringify({ selfRepair: gate }));
if (!gate.collect) process.exit(0);

let failedSteps = input.failedSteps || [];
let log = input.log || "";
if (!fixture && input.runId) {
  try {
    const jobs = JSON.parse(gh([
      "api",
      `repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${input.runId}/jobs`,
    ]));
    failedSteps = (jobs.jobs || []).flatMap((job) =>
      (job.steps || []).filter((s) => s.conclusion === "failure").map((s) => s.name)
    );
  } catch { /* keep any provided list */ }
  try {
    log = gh(["run", "view", String(input.runId), "--log-failed"]);
  } catch { log = log || ""; }
}

const body = collectBody({
  workflowName: input.workflowName,
  runId: input.runId,
  runUrl: input.runUrl || `${process.env.GITHUB_SERVER_URL || "https://github.com"}/${process.env.GITHUB_REPOSITORY || ""}/actions/runs/${input.runId || ""}`,
  failedSteps,
  log: redactLog(log),
  sha: input.sha,
});

if (input.priorBody && alreadyRecorded(input.priorBody, input.runId)) {
  console.log("already recorded this run");
  process.exit(0);
}

const head = body.split("\n");
await applyAlertFromEnv({
  fingerprint: fingerprintFor(input.workflowName),
  severity: "P1",
  happened: head[0].replace(/^What happened:\s*/, ""),
  impact: head[1].replace(/^Impact:\s*/, ""),
  alreadyDid: head[2].replace(/^What the system already did:\s*/, ""),
  ask: head[3].replace(/^Exact ask:\s*/, ""),
  detail: head.slice(5).join("\n"),
});
console.log(body);
process.exit(0);
