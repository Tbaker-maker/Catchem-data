// Open or update the catchem-alert issue when today's scheduled price run
// did not succeed by about 13:00 UTC. Never dispatches a price run.
import { execFileSync } from "node:child_process";
import { WORKFLOW_NAME, decideNightlyRan } from "./lib/nightly-ran.mjs";
import { applyAlertFromEnv } from "./lib/alert-apply.mjs";

function listRuns() {
  const raw = execFileSync("gh", [
    "run", "list",
    "--workflow", "update-sealed-prices.yml",
    "--limit", "30",
    "--json", "databaseId,event,status,conclusion,createdAt,url,displayTitle,headBranch",
  ], { encoding: "utf8" });
  return JSON.parse(raw || "[]");
}

const fixture = process.argv.includes("--fixture");
const runs = fixture
  ? JSON.parse(process.argv[process.argv.indexOf("--fixture") + 1] || "[]")
  : listRuns();
const nowArg = process.argv.includes("--now") ? process.argv[process.argv.indexOf("--now") + 1] : "";
const now = nowArg ? new Date(nowArg) : new Date();
const decision = decideNightlyRan(runs, now);
console.log(JSON.stringify({ nightlyRan: { ok: decision.ok, reason: decision.reason } }));

if (decision.ok) {
  await applyAlertFromEnv({
    fingerprint: decision.fingerprint,
    severity: "P1",
    fixed: true,
    happened: "Today's scheduled price run succeeded.",
    impact: "Nothing needed.",
    alreadyDid: "Closed this alert.",
    ask: "Nothing needed",
  });
} else {
  await applyAlertFromEnv({
    fingerprint: decision.fingerprint,
    severity: decision.severity,
    happened: decision.happened,
    impact: decision.impact,
    alreadyDid: decision.alreadyDid,
    ask: decision.ask,
  });
}
process.exit(0);
