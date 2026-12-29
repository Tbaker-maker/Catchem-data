// ── ARTIFACT FRESHNESS — the sweep that found the radar ────────────────────
// Three times in one day a run reported success over an artifact it had not
// produced. Two were caught by reading the artifact; the third was caught by
// noticing a DATE that had not moved while the job that owns it ran green every
// morning for eight days.
//
// That last one is the cheapest check in this repo and nothing was running it.
// The method: take everything a scheduled job promises to write, ask git when
// each file last actually changed, and compare that against how often the job
// runs. A file whose job runs daily and whose content last moved six days ago
// is either genuinely quiet or completely dead, and the two look identical from
// outside — which is the whole point. This does not decide which. It NAMES the
// ones where the question is worth asking, so nobody has to notice on their own.
//
// NOW BLOCKING, AND THE REASON IS WHERE THE SIGNAL LANDS RATHER THAN HOW LOUD
// IT IS. The six failed price runs were VISIBLE the whole time — red ticks in
// the GitHub Actions tab, a place nobody on this project opens. Tyler checks
// the fleet. He does not check Actions. A signal delivered somewhere nobody
// looks is not a signal, it is a record for the post-mortem.
//
// The earlier version of this file printed and exited 0, on the reasoning that
// legitimate quiet exists and blocking on a slow news day is the same mistake
// inverted. That reasoning was right about the RADAR and wrong about the rest:
// a release radar can honestly go a week without moving, but a price feed that
// has not moved in three daily runs is not having a quiet week.
//
// So the threshold does the discriminating instead of the exit code. Two runs
// stale is the line, and anything that legitimately moves more slowly declares
// itself in SLOW below rather than being waved through by making the whole
// guard advisory.
import { readFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pulseFreshnessFails } from "./lib/sealed-market-pulse.mjs";
import { collectPromisedEntries } from "./lib/git-add-paths.mjs";
import { staticAssetExcuse } from "./lib/static-asset-freshness.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WF = join(ROOT, ".github", "workflows");

function publishedDoc(rel) {
  try {
    return JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
  } catch {
    return null;
  }
}

function publishedAsOf(rel) {
  const doc = publishedDoc(rel);
  return String((doc && doc.asOf) || "").slice(0, 10);
}

// crontab -> roughly how many hours between runs. Only the shapes this repo
// uses; anything else is reported as unknown rather than guessed at.
function cadenceHours(cron) {
  const [min, hour, dom, mon, dow] = cron.trim().split(/\s+/);
  if (dom === "*" && mon === "*" && dow === "*") {
    if (hour === "*") return 1;
    if (hour.includes("/")) return Number(hour.split("/")[1]) || 24;
    if (hour.includes(",")) return 24 / hour.split(",").length;
    return 24;
  }
  if (dow !== "*" && dom === "*") return 24 * 7;
  return null;
}

function invokedText(src) {
  const names = [...src.matchAll(/\bnode\s+(scripts\/[\w./-]+\.mjs)/g)].map((m) => m[1])
    .filter((rel) => !rel.includes("/tests/") && rel !== "scripts/tests/run-tests.mjs");
  const seen = new Set();
  const out = [];
  const readScript = (rel) => {
    const norm = rel.replace(/^\.\//, "");
    if (seen.has(norm)) return;
    seen.add(norm);
    let text = "";
    try { text = readFileSync(join(ROOT, norm), "utf8"); } catch { return; }
    out.push(text);
    const dir = dirname(norm);
    for (const match of text.matchAll(/["'](\.[^"']+\.mjs)["']/g)) {
      readScript(join(dir, match[1]));
    }
  };
  for (const rel of names) readScript(rel);
  return out.join("\n");
}

function isProduced(path, scripts, workflowSrc) {
  const bare = String(path || "").replace(/\/+$/, "");
  if (!bare) return false;
  if (scripts.includes(bare)) return true;
  const base = bare.split("/").pop() || "";
  if (base && scripts.includes(base)) return true;
  if (/^grades-\d{4}-\d{2}-\d{2}\.json$/.test(base) && scripts.includes("grades-") && scripts.includes("learning")) return true;
  // A glob is not one expanded file. `sitemap-*.xml` stays the glob. It is a
  // product when a writer in this workflow names that stem (`sitemap-`).
  if (/[*?\[]/.test(bare)) {
    const stem = base.split(/[*?\[]/)[0];
    if (stem.length >= 4 && scripts.includes(stem)) return true;
  }
  // A path written in the workflow itself (not only listed on git add) is a product.
  // Continuation lines under `git add` are arguments, not writers.
  const lines = String(workflowSrc || "").split("\n");
  if (lines.some((line) => line.includes(bare) && !/git add\b/.test(line) && /writeFile|>>/.test(line))) return true;
  return false;
}

const wfFiles = (await readdir(WF)).filter(f => f.endsWith(".yml") || f.endsWith(".yaml"));
const jobs = [];

for (const f of wfFiles) {
  const src = await readFile(join(WF, f), "utf-8");
  const crons = [...src.matchAll(/-\s*cron:\s*["']([^"']+)["']/g)].map(m => m[1]);
  if (!crons.length) continue;                    // not scheduled; not our business

  // Everything the job stages. This is the job's own promise about what it
  // produces — the write-vs-commit law in CLAUDE.md means an unlisted file
  // evaporates, so the git-add list IS the artifact list.
  // A shell word is not a path. `git add grades-*.json; fi` used to report
  // a file named "fi". `git add research/assets/img/*/logo.png || true`
  // used to report "||" and "true" as never committed, because both strings
  // occur inside the scripts that workflow runs. `git add "$p"` is a shell
  // variable. The promised files are the literal paths in that variable's
  // assignment. A glob stays a glob: it is not replaced by one expanded file.
  const scripts = invokedText(src);
  const paths = [];
  const unwired = [];
  for (const entry of collectPromisedEntries(src)) {
    if (isProduced(entry.path, scripts, src)) paths.push(entry);
    else unwired.push(entry);
  }

  const hours = Math.min(...crons.map(c => cadenceHours(c) ?? 24 * 365));
  jobs.push({ workflow: f, crons, hours, paths, unwired });
}

// git log is the honest record: mtime changes on checkout, commit dates do not.
const lastChanged = (p) => {
  try {
    const out = execFileSync("git", ["log", "-1", "--format=%cI", "--", p],
      { cwd: ROOT, encoding: "utf-8" }).trim();
    return out || null;
  } catch { return null; }
};

const now = Date.now();
const rows = [];

for (const job of jobs) {
  for (const entry of job.unwired || []) {
    rows.push({
      job, p: entry.path, days: null, line: entry.line,
      note: `git add at ${job.workflow}:${entry.line} but no step in that workflow runs a writer`,
      unwired: true,
    });
  }
  for (const entry of job.paths) {
    const p = entry.path;
    // A directory promise ("research/") is checked as a whole: the newest thing
    // inside it is what the job last managed to produce.
    const iso = lastChanged(p);
    if (!iso) { rows.push({ job, p, days: null, note: "never committed", line: entry.line }); continue; }
    const days = (now - Date.parse(iso)) / 86400000;
    // How many runs should have touched this since it last moved?
    const runsMissed = Math.floor(days * 24 / job.hours);
    rows.push({ job, p, days, iso, runsMissed, line: entry.line });
  }
}

rows.sort((a, b) => (b.runsMissed ?? 1e9) - (a.runsMissed ?? 1e9));

console.log("ARTIFACT FRESHNESS — what each scheduled job promised, and when it last delivered\n");
console.log(`  ${jobs.length} scheduled workflow(s) · ${rows.length} promised path(s)\n`);

// TWO RUNS. A daily job that has produced nothing twice running is either
// broken or has nothing to say, and it must be able to tell us which — the
// same rule already applied to the radar's checkedAt.
const SUSPECT = 2;

// Paths that legitimately move slowly, each with the reason it is allowed to.
// A file earns a place here by being genuinely event-driven; "it is often
// unchanged" is not a reason, it is the symptom this guard exists to catch.
const SLOW = {
  "data/raw/":
    "nightly eBay raw copy (data/raw/ebay-sealed/YYYY-MM-DD.json.gz, #145), added to the nightly git add on 2026-10-10; excused only until its first nightly commit — remove this line once git log shows data/raw/",
  "data/derived/listing-counts/":
    "listing-counts.yml was added on 2026-10-12 and has not had its first scheduled run yet; excused only until its first commit. Remove this line once git log shows data/derived/listing-counts/",
  "data/derived/status.json":
    "status.json is written at the end of listing-counts and the sealed run. Excused until those jobs have committed it on a schedule.",
  "data/release-radar.json":
    "confirmed release dates change when the world changes, not daily — but it now records checkedAt separately from updated, so a dead agent is still visible",
  "data/recovery-log.json":
    "written by the watchdog ONLY when the heartbeat goes red and a recovery is dispatched; never having fired is the healthy state",
  // The next three are rebuilt by "Build creator pages" on every nightly run
  // (the log prints ✓ Catch'em Creators / ✓ editor each night), and git only
  // records a change when the output differs. Their inputs are the card
  // catalogue, card attrs and the pairings list, whose only nightly change is
  // generatedAt, so the bytes match until the catalogue moves (2026-10-06 #84
  // moved it; build.html and card-index.json followed on 2026-10-07).
  "research/assets/creators.html":
    "rebuilt every night by build-creators-page.mjs; it changes only when the pairings or card catalogue change, and creators-smoke checks the page each run",
  "research/assets/build.html":
    "rebuilt every night by build-editor.mjs from data/card-catalogue.json and data/card-attrs.json; identical bytes until the catalogue changes",
  "research/assets/card-index.json":
    "written every night by build-editor.mjs from data/card-catalogue.json; identical bytes until the catalogue changes",
  "research/assets/public/rotation-status.json":
    "rebuilt every night by write-feature-data.mjs from data/card-attrs.json. Its asOf is the card-attrs generatedAt (2026-08-24) and its marks come from the same file, so the bytes stay the same until card-attrs changes. build.html and card-index.json are excused for the same input.",
  "research/assets/public/releases.json":
    "rebuilt every night by write-feature-data.mjs from data/release-radar.json. The file copies radar.updated and the first priced day of each product, so the bytes stay the same until a verified date or that first price changes. The radar checkedAt stamp is the separate record that the list was looked at.",
  "research/assets/public/price-hold.json":
    "written when a vintage listing sample publishes a price. The daily check is the vintage-sample line in the listing-counts log. A quiet file means nothing new was published.",
  "research/assets/public/condition-prices.json":
    "written when a vintage listing sample publishes a condition price. A quiet file means nothing new was published. The sample log is the daily check.",
  "research/assets/public/sitemap.xml":
    "rebuilt every night by build-public-bundle.mjs. The index lists shard file names only, so the bytes stay the same until the shard count changes.",
  "research/assets/public/sitemap-*.xml":
    "rebuilt every night by build-public-bundle.mjs. Each shard lists page and catalog URLs only, with no lastmod, so the bytes stay the same until a URL is added or removed.",
  "research/assets/public/redirects.json":
    "rebuilt every night by build-public-bundle.mjs. The file is an id-to-URL map with no date field, so the bytes stay the same until a product or set mapping changes.",
  "research/assets/public/search-rank.mjs":
    "copied every night by build-public-bundle.mjs from scripts/lib/collector-search.mjs. The bytes stay the same until that script changes.",
};

// A path the job writes, but that has never been committed because git add
// pointed at a different file. Excused only while git has no commit. Once a
// commit exists, a quiet file is a real miss. Do not use this for a file that
// is allowed to sit still.
const UNTIL_FIRST = {
  "data/era-index-history-tcg.json":
    "compute-derived.mjs writes this TCGplayer era series every sealed run. Git add listed the frozen eBay file data/era-index-history.json instead, so this series was never committed. Excused only until the first commit.",
};
let suspect = 0, excused = 0;

const stale = [];

for (const r of rows) {
  const label = `${r.p}`.padEnd(42);
  let excuse = SLOW[r.p] || staticAssetExcuse(r.p);
  // Give the legacy promo file 48 hours after the workflow starts saving it.
  // This applies only to the Dec 3 legacy version, so later staleness still fails.
  if (!excuse && r.p === "research/assets/public/promos.json" && r.iso &&
      Date.parse(r.iso) === Date.parse("2026-12-03T23:19:25Z")) {
    try {
      const introduced = execFileSync("git", ["log", "--format=%cI", "-S",
        'research/assets/public/promos.json"', "--", ".github/workflows/update-sealed-prices.yml"],
        { cwd: ROOT, encoding: "utf-8" }).trim().split("\n").filter(Boolean);
      const since = introduced.length ? now - Date.parse(introduced[introduced.length - 1]) : NaN;
      if (since >= 0 && since < 48 * 3600000) {
        excuse = "legacy promo file awaiting its first nightly commit, for at most 48 hours";
      }
    } catch {
      // Without readable history, keep the normal freshness failure.
    }
  }

  if (r.days === null) {
    if (r.unwired) {
      console.log(`  ·  ${label} not a product of ${r.job.workflow}:${r.line} — no step runs a writer. A workflow edit at that line would be required.`);
      excused++;
      continue;
    }
    if (excuse) { console.log(`  ·  ${label} never written — ${excuse}`); excused++; continue; }
    const first = UNTIL_FIRST[r.p];
    if (first) { console.log(`  ·  ${label} never written — ${first}`); excused++; continue; }
    console.log(`  ?  ${label} never committed — promised by ${r.job.workflow}`);
    suspect++; stale.push({ ...r, why: "never committed" });
    continue;
  }

  const over = r.runsMissed >= SUSPECT;
  if (over && excuse) {
    console.log(`  ·  ${label} ${r.days.toFixed(1)}d · ~${r.runsMissed} runs — allowed: ${excuse.slice(0, 60)}…`);
    excused++;
    continue;
  }
  if (over) { suspect++; stale.push(r); }
  console.log(`  ${over ? "!" : " "}  ${label} ${r.days.toFixed(1)}d ago · ~${r.runsMissed} run(s) since it last moved`);
}

console.log("");
if (suspect) {
  console.log(`✗ ARTIFACT FRESHNESS — ${suspect} promised artifact(s) more than ${SUSPECT} runs stale:`);
  for (const r of stale)
    console.log(`   ${r.p} — ${r.why ?? `~${r.runsMissed} runs, last moved ${r.days.toFixed(1)}d ago`} (${r.job.workflow})`);
  console.log("");
  console.log("A scheduled job that has produced nothing twice running is either broken or has");
  console.log("nothing to say, and it must be able to tell us WHICH. Six red price runs sat in");
  console.log("the Actions tab for three days because that is not a place anybody here looks.");
  console.log("");
  console.log("Either fix the job, or make it record that it CHECKED separately from whether it");
  console.log("CHANGED anything — the way release-radar now writes checkedAt. If the file");
  console.log("genuinely moves on events rather than on a schedule, add it to SLOW with the");
  console.log("reason, which is a decision somebody makes on purpose rather than a silence.");
  process.exit(1);
}
const pulseDay = publishedAsOf("research/assets/public/sealed-market-pulse.json");
const countsDay = publishedAsOf("research/assets/public/counts.json");
// The public heatmap is live. A stale asOf fails even when the private flag is off.
const pulseFeed = publishedDoc("data/sealed-market-pulse.json");
if (pulseFreshnessFails(pulseFeed, pulseDay, countsDay, 2)) {
  console.log(`✗ pulse asOf ${pulseDay || "missing"} is more than 2 days older than counts.json ${countsDay || "missing"}`);
  process.exit(1);
}
console.log(`✓ artifact freshness: every promised artifact moved within ${SUSPECT} runs` +
  (excused ? ` · ${excused} path(s) excused (slow on purpose, or not written by that workflow)` : ""));
