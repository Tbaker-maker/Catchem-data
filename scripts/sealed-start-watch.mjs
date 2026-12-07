// If Update sealed prices has not started by 07:00 UTC, open or comment on
// one issue and post the ops Discord alert. This does not start a price run.
import { ISSUE_TITLE, shouldAlarm } from "./lib/sealed-start-watch.mjs";

const UA = "catchem-sealed-start-watch";

function apiBase() {
  return (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
}

async function gh(url, token, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    signal: AbortSignal.timeout(20000),
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": UA,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(opts.headers || {}),
    },
  });
  return res;
}

function todayUtc(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

function prevUtc(day) {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) - 86400000).toISOString().slice(0, 10);
}

export async function listPriceRuns(repo, token, day) {
  const url = new URL(`${apiBase()}/repos/${repo}/actions/workflows/update-sealed-prices.yml/runs`);
  url.searchParams.set("per_page", "30");
  url.searchParams.set("created", `>=${prevUtc(day)}`);
  const res = await gh(url, token);
  if (!res.ok) {
    const err = new Error(`GitHub API ${res.status} listing sealed price runs`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const runs = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
  return runs.map((run) => ({ run_started_at: run && run.run_started_at ? run.run_started_at : null }));
}

async function findOpenIssue(repo, token) {
  for (let page = 1; page <= 3; page++) {
    const url = new URL(`${apiBase()}/repos/${repo}/issues`);
    url.searchParams.set("state", "open");
    url.searchParams.set("per_page", "100");
    url.searchParams.set("page", String(page));
    const res = await gh(url, token);
    if (!res.ok) {
      const err = new Error(`GitHub API ${res.status} listing open issues`);
      err.status = res.status;
      throw err;
    }
    const items = await res.json();
    if (!Array.isArray(items)) throw new Error("GitHub API issue list was not a list");
    const hit = items.find((item) => item && item.title === ISSUE_TITLE && !item.pull_request);
    if (hit) return hit;
    if (items.length < 100) return null;
  }
  return null;
}

function alarmBody(day) {
  return [
    `Update sealed prices had not started by 07:00 UTC on ${day}.`,
    "",
    "This check does not start a run. A person has to say yes before one is dispatched.",
  ].join("\n");
}

async function openOrUpdateIssue(repo, token, day) {
  const existing = await findOpenIssue(repo, token);
  const body = alarmBody(day);
  if (existing && existing.number) {
    const url = `${apiBase()}/repos/${repo}/issues/${existing.number}/comments`;
    const res = await gh(url, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    });
    if (!res.ok) {
      const err = new Error(`GitHub API ${res.status} commenting on the issue`);
      err.status = res.status;
      throw err;
    }
    return existing.html_url || `https://github.com/${repo}/issues/${existing.number}`;
  }
  const res = await gh(`${apiBase()}/repos/${repo}/issues`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: ISSUE_TITLE, body }),
  });
  if (!res.ok) {
    const err = new Error(`GitHub API ${res.status} opening the issue`);
    err.status = res.status;
    throw err;
  }
  const created = await res.json();
  return created.html_url || `https://github.com/${repo}/issues/${created.number}`;
}

async function postDiscord(issueUrl) {
  const hook = process.env.DISCORD_WEBHOOK_URL || "";
  if (!hook) {
    console.log("No DISCORD_WEBHOOK_URL, skipping Discord.");
    return;
  }
  const content = `Update sealed prices had not started by 07:00 UTC. This check does not start a run. ${issueUrl}`;
  try {
    const res = await fetch(hook, {
      method: "POST",
      signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) console.log(`Discord alert did not send (${res.status}). The issue is the signal.`);
    else console.log("Discord alert sent.");
  } catch {
    console.log("Discord alert did not send. The issue is the signal.");
  }
}

export async function main() {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
  const repo = process.env.REPO || process.env.GITHUB_REPOSITORY || "";
  if (!token || !repo) {
    console.error("GH_TOKEN and REPO are required");
    process.exitCode = 1;
    return;
  }
  const day = todayUtc();
  let runs;
  try {
    runs = await listPriceRuns(repo, token, day);
  } catch (err) {
    console.error(String(err && err.message || err).split("\n")[0]);
    process.exitCode = 1;
    return;
  }
  if (!shouldAlarm(runs, day)) {
    console.log("Update sealed prices started by 07:00 UTC.");
    return;
  }
  let issueUrl;
  try {
    issueUrl = await openOrUpdateIssue(repo, token, day);
  } catch (err) {
    console.error(String(err && err.message || err).split("\n")[0]);
    process.exitCode = 1;
    return;
  }
  console.log(issueUrl);
  await postDiscord(issueUrl);
}

const isMain = process.argv[1] && process.argv[1].endsWith("sealed-start-watch.mjs");
if (isMain) {
  await main();
  if (process.exitCode) process.exit(process.exitCode);
}
