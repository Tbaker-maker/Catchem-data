// Checks around the public-data publish. Every limit lives in catchem-data-private
// (config/publish-checks.json). This file stores no numbers. No limits, no push:
// the site keeps last night's data and the job goes red.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const KEYS = ["maxDroppedFiles", "minReads", "maxReads", "maxAgeDays", "liveWaitSec"];
// Files the site cannot work without. Each must be present and not empty.
export const REQUIRED = ["reads.json", "counts.json", "today.json", "movers.json", "signal-chips.json", "releases.json"];
// Folders rebuilt from scratch every night. A vanished shard, a shorter page
// list, or a renamed rating key is not a missing page. minReads and maxReads
// guard volume. These paths do not count toward maxDroppedFiles.
// Rating shards (feed/rating/NN.json) and feed/rating/index-list.json are not
// in this list. A stable file still counts.
export const ROTATING = [
  "feed/facts/",
  "feed/item-reads/",
  "feed/watch/",
  "feed/cool/",
  "feed/heat/",
  "feed/today/",
  "feed/up/",
  "feed/down/",
  "feed/rating/index/",
  "feed/rating/peers/",
];
// Files whose day must be fresh, and where the day is kept.
const DATED = { "reads.json": "asOf", "counts.json": "asOf", "today.json": "asOf", "movers.json": "asOf" };

export function validChecks(cfg) {
  if (!cfg || typeof cfg !== "object") return null;
  const out = {};
  for (const key of KEYS) {
    const n = Number(cfg[key]);
    if (cfg[key] == null || cfg[key] === "" || !Number.isFinite(n)) return null;
    out[key] = n;
  }
  return out;
}

export async function loadChecks(root) {
  const paths = [process.env.PUBLISH_CHECKS_FILE, join(root, "..", "catchem-data-private", "config", "publish-checks.json")].filter(Boolean);
  for (const path of paths) {
    try { const got = validChecks(JSON.parse(await readFile(path, "utf8"))); if (got) return got; } catch { /* next */ }
  }
  const token = process.env.PRIVATE_DATA_TOKEN || "";
  if (!token) return null;
  try {
    const res = await fetch("https://api.github.com/repos/Tbaker-maker/catchem-data-private/contents/config/publish-checks.json", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw", "User-Agent": "catchem-publish-checks" },
      signal: AbortSignal.timeout(20000),
    });
    return res.ok ? validChecks(await res.json()) : null;
  } catch { return null; }
}

function dayDiff(a, b) {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
}

// A reads-group withhold puts last committed reads.json and today.json back.
// Those copies can be older than maxAgeDays. Prices (counts, movers) still
// have to be fresh. Only those two names are excused, and only when the
// nightly triage says the reads group was withheld and lists the path.
const HELD_DATED = new Set(["reads.json", "today.json"]);

export function datedNamesHeldBack(doc) {
  const withheld = Array.isArray(doc?.withheld) ? doc.withheld : [];
  if (!withheld.some((row) => row && row.key === "reads")) return new Set();
  const names = new Set();
  const prefix = "research/assets/public/";
  for (const p of Array.isArray(doc?.paths) ? doc.paths : []) {
    if (typeof p !== "string" || p.includes("..") || !p.startsWith(prefix)) continue;
    const rel = p.slice(prefix.length);
    if (HELD_DATED.has(rel)) names.add(rel);
  }
  return names;
}

function heldDatedNames(explicit) {
  if (explicit instanceof Set) return explicit;
  if (Array.isArray(explicit)) return new Set(explicit);
  if (process.env.CATCHEM_NIGHTLY_WITHHOLD !== "1") return new Set();
  try {
    const path = process.env.CATCHEM_TRIAGE_FILE || "data/derived/test-triage.json";
    return datedNamesHeldBack(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return new Set();
  }
}

// A long nightly job can start on one UTC day and reach publish on the next.
// Age is dated against the run's start day in that case, not the wall clock
// at the publish step, so a 11-12 run that slips to 11-13 UTC is not refused
// for yesterday's asOf. Only one midnight crossing is excused; a run two UTC
// days late still uses the clock. runDay, CATCHEM_PUBLISH_DAY, or
// GITHUB_RUN_STARTED_AT (YYYY-MM-DD prefix) supply the start day.
export function effectivePublishDay(today, runDay) {
  const raw = String(runDay ?? process.env.CATCHEM_PUBLISH_DAY ?? process.env.GITHUB_RUN_STARTED_AT ?? "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(today) && /^\d{4}-\d{2}-\d{2}$/.test(raw) && dayDiff(today, raw) === 1) return raw;
  return today;
}

// One problem string: the count, then a count per folder, then every path.
// The next refusal can be read from the log without a tree diff.
export function disappearNote(gone) {
  const byFolder = new Map();
  for (const name of gone) {
    const cut = name.lastIndexOf("/");
    const folder = cut === -1 ? "(root)" : name.slice(0, cut);
    if (!byFolder.has(folder)) byFolder.set(folder, []);
    byFolder.get(folder).push(name);
  }
  const folders = [...byFolder.keys()].sort();
  const lines = [`${gone.length} files would disappear from the site`];
  for (const folder of folders) lines.push(`${folder}: ${byFolder.get(folder).length}`);
  for (const folder of folders) {
    for (const name of byFolder.get(folder).sort()) lines.push(name);
  }
  return lines.join("\n");
}

// files: Map name -> { size, text? } for the new build (names relative to research/assets/public).
// before: array of names on the current public-data tip (same relative form), or null.
export function checkBuild({ files, before, cfg, today, runDay, withheldDated }) {
  const problems = [];
  if (!cfg) return ["publish limits not loaded from catchem-data-private"];
  for (const name of REQUIRED) {
    const f = files.get(name);
    if (!f) problems.push(`${name} is missing`);
    else if (!(f.size > 0)) problems.push(`${name} is empty`);
  }
  for (const [name, f] of files) if (!(f.size > 0)) problems.push(`${name} is empty`);
  if (Array.isArray(before) && before.length) {
    const now = new Set(files.keys());
    const gone = before.filter((n) => !now.has(n) && !ROTATING.some((d) => n.startsWith(d)));
    if (gone.length > cfg.maxDroppedFiles) problems.push(disappearNote(gone));
  }
  const publishDay = effectivePublishDay(today, runDay);
  const heldDated = heldDatedNames(withheldDated);
  for (const [name, key] of Object.entries(DATED)) {
    const f = files.get(name);
    if (!f?.text) continue;
    let doc;
    try { doc = JSON.parse(f.text); } catch { problems.push(`${name} is not valid JSON`); continue; }
    const day = String(doc?.[key] || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) problems.push(`${name} has no day`);
    else if (dayDiff(publishDay, day) > cfg.maxAgeDays && !heldDated.has(name)) problems.push(`${name} is dated ${day}, too old`);
    if (name === "reads.json") {
      const n = Array.isArray(doc?.reads) ? doc.reads.length : 0;
      if (n < cfg.minReads || n > cfg.maxReads) problems.push(`reads.json has ${n} reads, outside the expected range`);
    }
  }
  return [...new Set(problems)];
}

// The branch API is not the ref the push just updated. Run 43710618279
// force-pushed 3b5a34c8, waited liveWaitSec, then the API check disagreed
// and the restore push still showed the remote tip as 3b5a34c8
// (`+ 3b5a34c8...d6f9f32e`). git ls-remote is the same read the restore uses.
// A non-ok API response is a failed read, not a different tip. An empty
// read does not pass.
export function judgeTip({ pushed, httpOk, httpSha, gitSha }) {
  const git = String(gitSha || "").trim();
  const http = httpOk ? String(httpSha || "").trim() : "";
  const got = git || http;
  if (!got) return "public-data tip could not be read";
  if (got !== pushed) return "public-data tip is not the commit just pushed";
  return "";
}

function defaultRemoteTip() {
  return new Promise((resolve) => {
    execFile("git", ["ls-remote", "origin", "refs/heads/public-data"], { timeout: 20000, encoding: "utf8" }, (err, stdout) => {
      if (err) return resolve("");
      resolve(String(stdout || "").split(/\s+/)[0] || "");
    });
  });
}

// Live check after the push: the site must serve tonight's reads day and the
// public-data tip must be the commit just pushed.
//
// Dec 28, 2026 (issue #730): the publish went out, then one homepage fetch
// threw once and the whole publish rolled back to the previous day, while
// /feed and /reads passed and the site loaded fine right after. A single
// transient fetch failure must not undo a good publish, so each page gets
// a few attempts before it counts as a problem. A page that fails every
// attempt still fails the check and still rolls back, with the same
// problem strings as before.
export async function checkLive({ sha, asOf, fetchImpl = fetch, remoteTip, attempts = 3, delayMs = 5000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const problems = [];
  let gitSha = "";
  if (typeof remoteTip === "function") gitSha = String((await remoteTip()) || "");
  else if (fetchImpl === fetch) gitSha = await defaultRemoteTip();
  let httpOk = false;
  let httpSha = "";
  try {
    const tip = await fetchImpl("https://api.github.com/repos/Tbaker-maker/Catchem-data/branches/public-data", { headers: { "User-Agent": "catchem-publish-checks", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(20000) });
    httpOk = Boolean(tip.ok);
    if (tip.ok) httpSha = String((await tip.json())?.commit?.sha || "");
  } catch { /* judgeTip records the failed read */ }
  const tipProblem = judgeTip({ pushed: sha, httpOk, httpSha, gitSha });
  if (tipProblem) problems.push(tipProblem);
  try {
    const res = await fetchImpl(`https://raw.githubusercontent.com/Tbaker-maker/Catchem-data/${sha}/research/assets/public/reads.json`, { signal: AbortSignal.timeout(30000) });
    const doc = res.ok ? await res.json() : null;
    if (String(doc?.asOf || "") !== asOf) problems.push("published reads.json is not tonight's day");
  } catch { problems.push("published reads.json could not be read"); }
  for (const path of ["/", "/feed", "/reads"]) {
    let problem = "";
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const res = await fetchImpl(`https://catchemtcg.com${path}?publish-check=${Date.now()}`, { signal: AbortSignal.timeout(30000) });
        if (res.status !== 200) problem = `catchemtcg.com${path} returned ${res.status}`;
        else {
          const text = await res.text();
          problem = text.length < 2000 ? `catchemtcg.com${path} is nearly empty` : "";
        }
      } catch { problem = `catchemtcg.com${path} did not load`; }
      if (!problem) break;
      if (attempt < attempts) await sleep(delayMs);
    }
    if (problem) problems.push(problem);
  }
  return problems;
}
