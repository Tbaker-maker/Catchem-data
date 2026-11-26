// Collect a failing main or nightly log into one catchem-alert issue, with a
// reproduce command. Scaffolding only: it does not fix, revert, merge, or
// dispatch a price run.

export const PR_TESTS = "pr-tests";
export const PRICE_RUN = "Update sealed prices";

export function shouldCollect({ workflowName, conclusion, headBranch, event } = {}) {
  if (conclusion !== "failure" && conclusion !== "timed_out") {
    return { collect: false, reason: conclusion || "not-failed" };
  }
  if (workflowName !== PR_TESTS && workflowName !== PRICE_RUN) {
    return { collect: false, reason: "not-watched" };
  }
  if (headBranch && headBranch !== "main") {
    return { collect: false, reason: "not-main" };
  }
  return { collect: true, reason: "red-on-main", fingerprint: fingerprintFor(workflowName) };
}

export function fingerprintFor(workflowName) {
  if (workflowName === PRICE_RUN) return "ci-red:update-sealed-prices";
  return "ci-red:pr-tests";
}

export function reproduceCommand({ workflowName, failedSteps = [] } = {}) {
  const names = failedSteps.map((s) => String(s || "").trim()).filter(Boolean);
  if (workflowName === PR_TESTS) {
    return "node scripts/tests/run-tests.mjs";
  }
  const first = names[0] || "";
  const map = {
    "Generate Morning Pulse": "node scripts/generate-pulse.mjs",
    "Generate The Board": "node scripts/generate-board.mjs",
    "Unit tests (fail-fast)": "node scripts/tests/run-tests.mjs",
    "Guard audit (fails the run if any safeguard is disconnected)": "node scripts/guard-audit.mjs",
    "Rebuild the public feed": "node scripts/build-feed.mjs",
    "Mint the share cards": "node scripts/mint-cards.mjs",
    "Rasterize cards to PNG (embeds images first)": "node scripts/rasterize-cards.mjs",
  };
  if (map[first]) return map[first];
  return names.length
    ? `Inspect the failed step "${first}" in the run log, then run the script that step calls.`
    : "gh run view --log-failed";
}

const SECRET_RE = /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]+|xox[baprs]-[A-Za-z0-9-]+|sk_live_[A-Za-z0-9]+|Bearer\s+[A-Za-z0-9._\-]+|(?:TOKEN|SECRET|KEY|PASSWORD|PRIVATE|AUTHORIZATION)=[^\s&]+/gi;

export function redactLog(text) {
  return String(text || "").replace(SECRET_RE, "[redacted]");
}

export function clipLog(text, limit = 6000) {
  const clean = redactLog(text);
  if (clean.length <= limit) return clean;
  return clean.slice(0, limit) + "\n...[truncated]";
}

export function alreadyRecorded(issueBody, runId) {
  if (!runId) return false;
  return String(issueBody || "").includes(`run ${runId}`) || String(issueBody || "").includes(`/actions/runs/${runId}`);
}

export function collectBody({ workflowName, runId, runUrl, failedSteps, log, sha } = {}) {
  const steps = (failedSteps || []).filter(Boolean);
  const repro = reproduceCommand({ workflowName, failedSteps: steps });
  const excerpt = clipLog(log);
  return [
    `What happened: ${workflowName} went red on main${sha ? ` at ${sha}` : ""}.`,
    `Impact: Main or the nightly is red. This workflow only collected the log; it did not fix, revert, merge, or start a price run.`,
    `What the system already did: Recorded the failing step${steps.length ? ` (${steps.join(", ")})` : ""} and a reproduce command.`,
    `Exact ask: Nothing needed. A fixer can reproduce with the command below.`,
    "",
    `Run: ${runUrl || runId || ""}`,
    steps.length ? `Failed steps: ${steps.join(", ")}` : "Failed steps: (not listed)",
    "",
    "Reproduce:",
    "```",
    repro,
    "```",
    "",
    "Failing log:",
    "```",
    excerpt || "No failed-step log was available.",
    "```",
  ].join("\n");
}
