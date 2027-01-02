// Test tiers for the nightly. Decides what a failing test does to the run.
//
//   block    price safety: price data, copy rules, sealed has no condition
//            label, nothing private published. Stops the run before anything
//            is committed. Every test not named below lands here (fail closed).
//   withhold a reads or feature test. Prices still fetch, commit and publish.
//            Only that group's public files are put back to the last committed
//            copy, so a file that failed its own test is never published.
//   monitor  main's own artifact freshness. The nightly is what fixes a stale
//            main, so a stale main must never stop the nightly (the Oct 23 to
//            Oct 26 deadlock) or any pull request.
//   warning  cosmetic. A missing logo or a thin lead. Does not stop the nightly
//            or a pull request. A price or a copy rule stays in block.
//
// No limits or cutoffs live here. This file only names tests and paths.

const PUB = "research/assets/public/";

// Any failing test whose own name says it guards one of these is price safety,
// whatever group it sits in. Copy rules never degrade to a withhold.
export const SAFETY_WORDS = /em dash|en dash|banned|condition label|\bNM\b|private|creator|collectr|\bsold\b|advice|PPT history|invented/i;

export const MONITOR_TESTS = [
  /reader files are within \d+ days of the nightly date/i,
  /files? (are |is )?more than \d+ runs? stale/i,
  /^artifact freshness/i,
  /set value is built from one of the two newest daily files/i,
  /release checked dates match the radar file/i,
  /the committed map is caught up to the catalog/i,
];

// Cosmetic. A missing logo or a thin lead must not stop the price commit.
// A price that is wrong, or a copy rule, stays in block via SAFETY_WORDS.
//
// News coverage depth sits here too. On 2027-01-01 runs #517 and #518 both
// died at this gate on this one leaf: with PokeBeach and Bulbagarden blocked
// upstream, the last 14 days held fewer than 3 card stories over the holiday
// stretch, so no prices published and the board stayed on Dec 31. How many
// card stories outside sources published is not price safety. The failure
// still reports by name in the run summary and the nightly issue, and any
// leaf in the same suite that matches SAFETY_WORDS still blocks.
export const WARNING_TESTS = [
  /every set on \/sets has a logo file/i,
  /no thin item in the first three/i,
  /no logo or tile/i,
  /^with PokeBeach and Bulbagarden blocked, the last 14 days still have 3\+ card stories/i,
];

// Committed reads board checks. On 2026-11-27 the pre-check (run 45983980128)
// tested main's reads.json while it was an empty board (count 0 since the
// 01:29 public feed commit). The nightly rebuilds that board before the same
// tests, and the empty-write gate after the price commit is the red X when
// reads, search, or the index wrote nothing. These names withhold reads.
// They are not price safety. Copy rules, sold wording, private leaks, and
// condition labels still block via SAFETY_WORDS, including when they sit in
// the same suite.
export const READS_BOARD_TESTS = [
  /^the listing sentence is the footer, not every card$/i,
  /^every price lead read has a price, a window, and a clean headline$/i,
  /^the lead is not only small 7-day moves$/i,
  /^current reads, search, and index wrote$/i,
];

// Checks that watch what TCGplayer lists, groups or counts, not what a price is.
// A drop, add or regroup upstream fails one of these on a night when nothing of
// ours broke (run #435: Costco 610741 left the catalog on 2026-12-10; Mew ex
// Metal Card 519481 moved from group 2374 to Miscellaneous). They used to match
// no group, and a failure in no group is price safety, so one upstream change
// stopped the whole nightly. They withhold now: prices still fetch, commit and
// publish, the night's issue names the test, and a pull request blocks on
// them only when the base commit does not already fail them
// (lib/test-baseline.mjs).
//
// Price checks stay in block. A leaf test that is not named here, and any test
// that matches SAFETY_WORDS, blocks even when it sits in the same suite.
const COSTCO_REGISTRY_LEAVES = [
  /^18 sealed Costco products$/,
  /^\S+ is on the sealed list$/,
  /^\S+ is in the catalog, or TCGplayer no longer prices it on /,
  /^\S+ nightly query requires costco$/,
  /^\S+ stays off the matched sku list$/,
  /^priced from the catalog$/,
  /^every product is priced or checking$/,
  /^costco evolving skies opens the bundle$/,
  /^evolving skies etb is not the costco bundle$/,
  /^151 etb is not the costco bundle$/,
  /^costco etb (prefers a costco elite trainer product|can see an ETB abbreviation)$/,
];

/** Set page files named in a failure detail as "files=a.json,b.json". */
function setFilesFrom(failure) {
  const m = String(failure.detail || "").match(/files=([^|]+)$/);
  if (!m) return [];
  return m[1].split(",").map((x) => x.trim()).filter((x) => /^[a-z0-9][a-z0-9._-]*\.json$/i.test(x)).map((x) => PUB + "sets/" + x);
}

// Leaf level groups: a suite whose failing leaves all match one group withholds
// that group. Any other leaf in the same suite still blocks.
export const LEAF_GROUPS = [
  {
    key: "costco-registry",
    label: "Costco exclusive registry checks",
    match: /^subprocess: costco-exclusives\.test\.mjs$/,
    leaves: COSTCO_REGISTRY_LEAVES,
    paths: [],
  },
];

// Group order matters: the first match wins.
export const GROUPS = [
  {
    key: "set-source-groups",
    label: "set pages whose cards moved to another TCGplayer group",
    match: /^every published set holds one source group, plus allowlisted folds$|^every set from the catalog has a named era$/,
    paths: [],
    pathsFor: setFilesFrom,
  },
  {
    key: "celebration-30-shape",
    label: "30th Celebration catalog shape",
    match: /^celebration-30\.suite\.mjs$/,
    paths: [],
  },
  {
    key: "set-value",
    label: "set value pages",
    match: /^(feature-data|set-value|set-master)\.suite\.mjs$|^rebuild: write-feature-data\.mjs$/,
    paths: [PUB + "feed/set-value.json", PUB + "set-value"],
  },
  {
    key: "track-record",
    label: "track record",
    match: /^track-record\.suite\.mjs$/,
    paths: [PUB + "track-record.json", PUB + "premium-proof.json"],
  },
  {
    key: "condition-ladder",
    label: "loose card condition prices",
    match: /^condition-ladder\.suite\.mjs$|^rebuild: build-condition-ladder\.mjs$/,
    paths: [PUB + "condition-prices.json"],
  },
  {
    key: "market-meter",
    label: "market meter",
    match: /^market-meter\.suite\.mjs$/,
    paths: [PUB + "market-meter.json"],
  },
  {
    key: "ir-sir",
    label: "IR and SIR watch",
    match: /^(ir-sir-watch|ir-cycle)\.suite\.mjs$|^IR and SIR watch suite$/,
    paths: [PUB + "feed/ir-sir.json", PUB + "feed/ir-cycle.json"],
  },
  {
    key: "sparks",
    label: "30 day sparklines",
    match: /^spark suite$/,
    paths: [PUB + "sparks"],
  },
  {
    key: "supply",
    label: "supply lists",
    match: /^(held-products|supply-lead)\.suite\.mjs$/,
    paths: [PUB + "feed/supply-lead.json", PUB + "feed/not-moved.json"],
  },
  {
    key: "cutouts",
    label: "sealed cutouts",
    match: /^sealed-cutout-qa\.suite\.mjs$/,
    paths: [PUB + "cutouts", PUB + "sealed-cutouts.json"],
  },
  {
    key: "reads",
    label: "reads",
    match: /(^|-)reads?(-|\.)|^(board-v3|board-determinism|deep-reads|rd6|rd7|takes|morning-card|signal-chips|phase2-reads|fact-reads|held-reads|feed-rank|feed-sections|feed-window-gap|feed-extras-nightly|read-library|read-quality|read-scorer|second-library|trend-context|weekly-movers|weekly-read|path-tags|shape-reads|span-reads|rich-reads|history-reads|outlier-dive-reads|research-reads|extra-reads|editor-copy|pattern-lab|call-patterns|proven-signal|hype-crowd|face-stamp-subject|seller-stage)\.suite\.mjs$|^board count field matches the array$|^(feed lead rank suite|custom reads suites|face stamp subject suite|signal chips suite|seller tag and run stage suite|reads subprocess: .*|rebuild: (build-feed|check-board-sync|write-morning-card)\.mjs)$|^build-feed run \d+ exits/,
    paths: [
      PUB + "reads.json", PUB + "today.json", PUB + "reads-preview.json", PUB + "signal-chips.json",
      PUB + "feed/item-reads", PUB + "feed/read-synth.json", PUB + "feed/extra-reads.json",
      PUB + "feed/read-library.json", PUB + "feed/lead-order.json", PUB + "feed/facts", PUB + "feed/facts.json",
      PUB + "feed/today",
    ],
  },
];

const SECTION = /^── (.+) ──$/;
const TOP_FAIL = /^ {2}✗ (.+?)(?: — (.*))?$/;
const INNER_FAIL = /^\s*(?:FAIL|✗)\s+(.+?)\s*$/;
const DONE = /^\d+ passed · (\d+) failed$/;

/** Reads run-tests.mjs output. Each failure carries the inner test names it rolled up. */
export function parseLog(text) {
  const failures = [];
  let section = "";
  let inner = [];
  let finished = false;
  for (const raw of String(text).split("\n")) {
    const line = raw.replace(/\r$/, "");
    const sec = line.match(SECTION);
    if (sec) { section = sec[1]; inner = []; continue; }
    if (DONE.test(line.trim())) { finished = true; continue; }
    if (/^ {2}✓ /.test(line)) { inner = []; continue; }
    const top = line.match(TOP_FAIL);
    if (top) {
      failures.push({ name: top[1].trim(), detail: top[2] || "", section, inner });
      inner = [];
      continue;
    }
    const sub = line.match(INNER_FAIL);
    if (sub) inner.push(sub[1].replace(/\s+—.*$/, ""));
  }
  return { failures, finished };
}

function groupOf(name) {
  return GROUPS.find((g) => g.match.test(name)) || null;
}

/** One failure → its tier. Unknown names block. */
export function tierOf(failure) {
  const names = [failure.name, ...(failure.inner || [])];
  if (names.some((n) => SAFETY_WORDS.test(n))) return { tier: "block" };
  const leaves = failure.inner && failure.inner.length ? failure.inner : [failure.name];
  if (leaves.every((n) => MONITOR_TESTS.some((re) => re.test(n)))) return { tier: "monitor" };
  if (leaves.every((n) => WARNING_TESTS.some((re) => re.test(n)))) return { tier: "warning" };
  if (leaves.every((n) => READS_BOARD_TESTS.some((re) => re.test(n)))) {
    const reads = GROUPS.find((g) => g.key === "reads");
    return { tier: "withhold", group: reads };
  }
  const g = groupOf(failure.name);
  if (g) return { tier: "withhold", group: g, failure };
  const leafGroup = LEAF_GROUPS.find((lg) => lg.match.test(failure.name));
  if (leafGroup && failure.inner && failure.inner.length && failure.inner.every((n) => leafGroup.leaves.some((re) => re.test(n)))) {
    return { tier: "withhold", group: leafGroup, failure };
  }
  return { tier: "block" };
}

/**
 * The whole run. Safety blocks in every mode; freshness is reported only.
 * Withhold-tier failures are reported as named withheld groups in every
 * mode, the way the nightly reports them. On the nightly they hold their
 * group's files back. On a pull request nothing is held back; whether a
 * withheld failure blocks the request is decided against the base commit
 * (lib/test-baseline.mjs): a failure the base already has does not block,
 * a new one does.
 */
export function triage(text, mode = "nightly") {
  if (Array.isArray(text)) return mergeTriage(text.map((x) => triage(x, mode)), mode);
  const { failures, finished } = parseLog(text);
  const out = { mode, finished, blocked: [], withheld: [], monitor: [], warning: [], paths: [] };
  if (!finished) {
    out.blocked.push({ name: "the test runner stopped before its summary line", inner: [] });
    return out;
  }
  const byGroup = new Map();
  for (const f of failures) {
    const r = tierOf(f);
    if (r.tier === "monitor") { out.monitor.push(f); continue; }
    if (r.tier === "warning") { out.warning.push(f); continue; }
    if (r.tier === "withhold") {
      if (!byGroup.has(r.group.key)) byGroup.set(r.group.key, { key: r.group.key, label: r.group.label, paths: [...r.group.paths], tests: [] });
      const entry = byGroup.get(r.group.key);
      entry.tests.push(f);
      for (const p of r.group.pathsFor ? r.group.pathsFor(f) : []) if (!entry.paths.includes(p)) entry.paths.push(p);
      continue;
    }
    out.blocked.push(f);
  }
  out.withheld = [...byGroup.values()];
  out.paths = [...new Set(out.withheld.flatMap((g) => g.paths))];
  return out;
}

const names = (f) => (f.inner && f.inner.length ? `${f.name} (${f.inner.join("; ")})` : f.name);

/** Plain words for the run summary and the issue. No dashes as punctuation. */
export function describe(result) {
  const lines = [];
  if (result.blocked.length) {
    lines.push("Prices did not publish tonight. A price safety test failed:");
    for (const f of result.blocked) lines.push(`- ${names(f)}`);
  } else {
    lines.push("Prices fetch, commit and publish tonight.");
  }
  for (const g of result.withheld) {
    lines.push(g.paths.length ? `Withheld: ${g.label}. The site keeps the last good copy of ${g.paths.join(", ")}. Failing tests:` : `Reported, no file held back: ${g.label}. Prices still publish. Failing tests:`);
    for (const f of g.tests) lines.push(`- ${names(f)}`);
  }
  for (const f of result.monitor) lines.push(`Freshness only, not blocking: ${names(f)}`);
  for (const f of result.warning || []) lines.push(`Warning only, not blocking: ${names(f)}`);
  if (!result.blocked.length && !result.withheld.length && !result.monitor.length && !(result.warning || []).length) lines.push("Every test passed. Nothing withheld.");
  return lines.join("\n");
}

/**
 * Pre-check pass/fail. Same blocked list as the nightly test step.
 * A red guard audit stops the nightly before the fetch, so it stops this check too.
 * guardExit 0 is a green audit. Anything else is red.
 */
export function precheckWouldBlock(result, guardExit = 0) {
  const guard = Number(guardExit);
  const guardRed = Number.isFinite(guard) && guard !== 0;
  return { block: result.blocked.length > 0 || guardRed, guardRed, blocked: result.blocked.length };
}

// The evening pre-check also fails, loudly, when tonight's rebuilt files would
// be withheld: prices still publish then, but the board stays on yesterday.
export function precheckWouldWithhold(result) {
  const groups = (Array.isArray(result?.withheld) ? result.withheld : []).map((g) => String(g?.key || g?.label || "")).filter(Boolean);
  return { withhold: groups.length > 0, groups };
}

function mergeTriage(parts, mode) {
  const out = { mode, finished: parts.every((p) => p.finished), blocked: [], withheld: [], monitor: [], warning: [], paths: [] };
  const byGroup = new Map();
  for (const p of parts) {
    out.blocked.push(...p.blocked);
    out.monitor.push(...p.monitor);
    out.warning.push(...(p.warning || []));
    for (const g of p.withheld) {
      if (!byGroup.has(g.key)) byGroup.set(g.key, { ...g, tests: [] });
      byGroup.get(g.key).tests.push(...g.tests);
    }
  }
  out.withheld = [...byGroup.values()];
  out.paths = [...new Set(out.withheld.flatMap((g) => g.paths))];
  return out;
}
