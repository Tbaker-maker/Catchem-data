// Decide whether a workflow_run may start the full suite on main.
// A short hook can finish while Update sealed prices or Listing counts is
// still committing. Testing that tip goes red, and heal then offers a restore.
// The price or listing completion still starts the suite once those writes stop.

import { appendFileSync } from "node:fs";

export const LONG_WRITES = ["Update sealed prices", "Listing counts"];

export function decideOverlap({ triggerName, triggerId, inProgressRuns }) {
  const running = [];
  for (const row of inProgressRuns || []) {
    if (!row || !LONG_WRITES.includes(row.name)) continue;
    if (row.status && row.status !== "in_progress") continue;
    if (triggerId != null && triggerId !== "" && String(row.id) === String(triggerId)) continue;
    running.push(row.name);
  }
  if (running.length) {
    return {
      skip: true,
      reason: `Not starting the suite. ${running.join(", ")} is still running. Trigger was ${triggerName || "unknown"}.`,
    };
  }
  return {
    skip: false,
    reason: `Running the suite. Trigger was ${triggerName || "unknown"}. No price or listing write is still running.`,
  };
}

function writeSkip(skip) {
  const line = `skip=${skip ? "true" : "false"}\n`;
  const file = process.env.GITHUB_OUTPUT;
  if (file) appendFileSync(file, line);
  else process.stdout.write(line);
}

async function inProgress(repo, token, file) {
  const url = `https://api.github.com/repos/${repo}/actions/workflows/${file}/runs?status=in_progress&per_page=20`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "catchem-pr-tests-overlap",
    },
  });
  if (!res.ok) throw new Error(`runs ${file} HTTP ${res.status}`);
  const body = await res.json();
  return (body.workflow_runs || []).map((row) => ({ name: row.name, id: row.id, status: row.status }));
}

export async function overlapFromApi({ repo, token, triggerName, triggerId }) {
  let runs = [];
  let note = "";
  try {
    if (!token) throw new Error("no token");
    runs = [
      ...await inProgress(repo, token, "update-sealed-prices.yml"),
      ...await inProgress(repo, token, "listing-counts.yml"),
    ];
  } catch (err) {
    note = err.message || "lookup failed";
    if (!LONG_WRITES.includes(triggerName)) {
      return {
        skip: true,
        reason: `Not starting the suite. Could not read in-progress runs (${note}). Trigger was ${triggerName || "unknown"}.`,
      };
    }
    return {
      skip: false,
      reason: `Running the suite. Could not read other runs (${note}). Trigger was ${triggerName || "unknown"}.`,
    };
  }
  return decideOverlap({ triggerName, triggerId, inProgressRuns: runs });
}

async function main() {
  const decision = await overlapFromApi({
    repo: process.env.REPO || "Tbaker-maker/Catchem-data",
    token: process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "",
    triggerName: process.env.TRIGGER_NAME || "",
    triggerId: process.env.TRIGGER_ID || "",
  });
  console.log(decision.reason);
  writeSkip(decision.skip);
}

if (process.argv[1] && process.argv[1].endsWith("pr-tests-overlap.mjs")) {
  main().catch((err) => {
    const triggerName = process.env.TRIGGER_NAME || "";
    const skip = !LONG_WRITES.includes(triggerName);
    console.log(`${skip ? "Not starting" : "Running"} the suite. Overlap check error: ${err.message || "unknown"}. Trigger was ${triggerName || "unknown"}.`);
    writeSkip(skip);
  });
}
