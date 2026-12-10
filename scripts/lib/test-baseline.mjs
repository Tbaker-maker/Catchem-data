// Pull request tests against main's own result. A PR is red only for a failing
// test that is not already failing on the base commit. Main's stale committed
// outputs (a missed nightly) then stop turning every PR red, while anything the
// PR breaks still blocks.
//
// A base log that stopped before its summary line (or names a runner crash) is a
// truncated baseline: it only knows the failures that came before the crash. A PR
// that fixes that crash then surfaces every failure the base never reached, and
// all of them would count as new (run #435 and PR #700, 2026-12-09 and 10). So a
// truncated base falls back to a second baseline: the PR's own test files run on
// the base commit's tree (fallbackText), which finishes because the PR fixed the
// runner. With no usable fallback it still fails closed.
import { parseLog, triage } from "./test-tiers.mjs";

/** One key per failing leaf test: "suite › test", or the suite name alone. */
export function failureKeys(failure) {
  const inner = failure.inner || [];
  return inner.length ? inner.map((name) => `${failure.name} › ${name}`) : [failure.name];
}

const CRASH = /^the test runner stopped early/;

/** True when the base log cannot be trusted as a full baseline. */
export function baseIsTruncated(baseText) {
  const base = parseLog(baseText || "");
  return !base.finished || base.failures.some((f) => CRASH.test(f.name));
}

/**
 * prText: run-tests.mjs log of the PR. baseText: the same suite on the base commit.
 * Returns the PR's failures split into new (blocks) and known (already red on base).
 * Withhold-tier failures are judged the same way as blocking ones: triage
 * reports them as named groups in pr mode, and only a group failure the
 * base does not already have blocks the pull request.
 */
export function compareToBase(prText, baseText, fallbackText = "") {
  const pr = triage(prText, "pr");
  const base = parseLog(baseText || "");
  const truncated = baseIsTruncated(baseText);
  const fallback = parseLog(fallbackText || "");
  const fallbackUsable = truncated && fallback.finished && !fallback.failures.some((f) => CRASH.test(f.name));
  const out = { prFinished: pr.finished, baseFinished: !truncated, baseSource: truncated ? (fallbackUsable ? "pr-tests-on-base-tree" : "none") : "base", fresh: [], known: [] };
  // Failures a truncated base did print are real base failures, so they always count.
  const baseKeys = new Set([...base.failures.flatMap(failureKeys), ...(fallbackUsable ? fallback.failures.flatMap(failureKeys) : [])]);
  const candidates = [...pr.blocked, ...pr.withheld.flatMap((g) => g.tests)];
  for (const failure of candidates) {
    const keys = pr.finished ? failureKeys(failure) : ["the test runner stopped before its summary line"];
    for (const key of keys) (baseKeys.has(key) ? out.known : out.fresh).push(key);
  }
  return out;
}

export function describeBaseline(result) {
  const lines = [];
  if (!result.baseFinished && result.baseSource === "pr-tests-on-base-tree") lines.push("The base commit's own run stopped before its summary line. The baseline is this pull request's test files run on the base commit's tree.");
  else if (!result.baseFinished) lines.push("No finished test log for the base commit, and no fallback run, so every failure counts.");
  if (result.fresh.length) {
    lines.push(`New failures in this pull request (${result.fresh.length}):`);
    for (const key of result.fresh) lines.push(`- ${key}`);
  } else {
    lines.push("No new failures. Every failing test also fails on the base commit.");
  }
  if (result.known.length) {
    lines.push(`Already failing on the base commit, not this pull request (${result.known.length}):`);
    for (const key of result.known) lines.push(`- ${key}`);
  }
  return lines.join("\n");
}
