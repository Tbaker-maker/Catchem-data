import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { flag } from "../flags.mjs";
import { flagLine } from "../lib/copy-rules.mjs";
import { TAKE_LINE, WATCH_OUTLIER_PCT, WATCH_STALE_MAX_CHANGES, WATCH_MIN_POINTS, seriesHold, watchAlerts, watchDigest } from "../lib/watch-alerts.mjs";
import { CLOCK_NIGHTS, MAX_FALSE_RATE, MIN_SCORED, emptyLedger, mergeNight, nightEntry, outcomeFor, ruleViolations, scoreLedger, summarize, summaryMarkdown, toCsv } from "../lib/watch-ledger.mjs";
import { LINE_STEPS, PER_KIND, linesFor, pickOrder } from "../watch-alerts-pick.mjs";
import { runLedger } from "../watch-alerts-ledger.mjs";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const SOURCE = "TCGplayer market";

function addDays(iso, n) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}
function snap(date, rows) { return { date, source: SOURCE, rows }; }
function row(id, price, extra = {}) { return { id, price, kind: "single", printing: "Holofoil", name: "Fixture", ...extra }; }
function item(over) { return { productId: "fx-1", name: "Fixture", kind: "single", direction: "up", line: 10, ...over }; }
function run1(it, prevPrice, curPrice, points, extra = {}) {
  return watchAlerts({
    watchlist: [it],
    previous: snap("2026-12-02", [row(it.productId, prevPrice, extra)]),
    current: snap("2026-12-03", [row(it.productId, curPrice, extra)]),
    series: points == null ? undefined : { [it.productId]: points },
  });
}
// A healthy month: 30 nightly prints that change most days, ending with the given two nights.
function healthy(last2, mid = 30) {
  const out = [];
  for (let i = 28; i >= 2; i -= 1) out.push([addDays("2026-12-03", -i), Math.round((mid + ((i * 7) % 5) * 0.2) * 100) / 100]);
  out.push(["2026-12-02", last2[0]], ["2026-12-03", last2[1]]);
  return out;
}
async function sha(path) { return createHash("sha256").update(await readFile(path)).digest("hex"); }

export async function run() {
  let fail = 0;
  const t = (name, cond) => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}`); }
  };

  // (1) Greavard +498%: a lone low first point, 5.00 then 29.90.
  const lone = [["2026-12-02", 5.0], ["2026-12-03", 29.9]];
  const greavardOff = run1(item({ productId: "fx-greavard", line: 10 }), 5.0, 29.9, undefined);
  t("without a series the +498% cross alerts (so the gate is what holds it)", greavardOff.alerts.length === 1 && greavardOff.alerts[0].pct === 498);
  const greavard = run1(item({ productId: "fx-greavard", line: 10 }), 5.0, 29.9, lone);
  t("Greavard +498% on a lone low first point is held as thin", greavard.alerts.length === 0 && greavard.skipped[0].reason === "thin" && greavard.skipped[0].wouldCross === true);
  const shortRun = [["2026-11-28", 29.9], ["2026-11-29", 30.1], ["2026-11-30", 29.7], ["2026-12-01", 30.2], ["2026-12-02", 5.0], ["2026-12-03", 29.9]];
  const greavardShort = run1(item({ productId: "fx-greavard", line: 10 }), 5.0, 29.9, shortRun);
  t("a short history with a low point is held as short-history", greavardShort.alerts.length === 0 && greavardShort.skipped[0].reason === "short-history");
  const lowPoint = healthy([5.0, 29.9]);
  const greavardLong = run1(item({ productId: "fx-greavard", line: 10 }), 5.0, 29.9, lowPoint);
  t("a low old print far from the month median is held as outlier", greavardLong.alerts.length === 0 && greavardLong.skipped[0].reason === "outlier" && greavardLong.skipped[0].pct === 498);

  // (2) Ceruledge blister $40.98: flat for weeks, then a small step across a line.
  const blister = [["2026-09-26", 42], ["2026-09-27", 42]];
  for (let d = "2026-10-03"; d <= "2026-12-01"; d = addDays(d, 1)) blister.push([d, 40.98]);
  blister.push(["2026-12-02", 39.95]);
  const blisterRun = watchAlerts({
    watchlist: [{ productId: "fx-blister", name: "Fixture Blister", kind: "sealed", direction: "down", line: 40 }],
    previous: snap("2026-12-01", [{ id: "fx-blister", kind: "sealed", price: 40.98, name: "Fixture Blister" }].map((r) => ({ ...r, date: "2026-12-01" }))),
    current: snap("2026-12-02", [{ id: "fx-blister", kind: "sealed", price: 39.95, name: "Fixture Blister" }].map((r) => ({ ...r, date: "2026-12-02" }))),
    series: { "fx-blister": blister },
  });
  t("the blister held at $40.98 for weeks is held as stale", blisterRun.alerts.length === 0 && blisterRun.skipped[0].reason === "stale" && blisterRun.skipped[0].wouldCross === true);
  const blisterNoSeries = watchAlerts({
    watchlist: [{ productId: "fx-blister", name: "Fixture Blister", kind: "sealed", direction: "down", line: 40 }],
    previous: snap("2026-12-01", [{ id: "fx-blister", kind: "sealed", price: 40.98, date: "2026-12-01" }]),
    current: snap("2026-12-02", [{ id: "fx-blister", kind: "sealed", price: 39.95, date: "2026-12-02" }]),
  });
  t("without a series the same blister step alerts", blisterNoSeries.alerts.length === 1);

  // Control: a healthy series still alerts. The gates are not a blanket block.
  const ok = run1(item({ productId: "fx-ok", line: 30.5 }), 30.2, 30.9, healthy([30.2, 30.9]));
  t("a healthy series with a real cross still alerts", ok.alerts.length === 1 && seriesHold("fx-ok", { "fx-ok": healthy([30.2, 30.9]) }, { date: "2026-12-02", price: 30.2 }, { date: "2026-12-03", price: 30.9 }) === "");
  t("a wired series with no points for the id fails closed", run1(item({ productId: "fx-none", line: 10 }), 9, 11, []).skipped[0].reason === "short-history");
  t("the series gates use only prints up to the alert night", seriesHold("fx-ok", { "fx-ok": [...healthy([30.2, 30.9]), ["2026-12-10", 1]] }, { date: "2026-12-02", price: 30.2 }, { date: "2026-12-03", price: 30.9 }) === "");
  t("thresholds match the written rule", WATCH_OUTLIER_PCT === 50 && WATCH_STALE_MAX_CHANGES === 3 && WATCH_MIN_POINTS === 10);

  // (3) Digest take line on every digest.
  const sample = { productId: "fx-1", name: "Fixture", kind: "single", direction: "up", line: 11, oldPrice: 10, newPrice: 12, pct: 20, date: "2026-12-03", fromDate: "2026-12-02", source: SOURCE };
  for (const [label, list] of [["empty", []], ["one", [sample]], ["seven", Array.from({ length: 7 }, (_, i) => ({ ...sample, productId: `m${i}`, name: `Fixture ${i}` }))]]) {
    const d = watchDigest(list);
    t(`the ${label} digest carries the take line and ends caught up`, d.text.includes(TAKE_LINE) && d.text.endsWith("You're all caught up.") && flagLine(d.text, { house: true }).length === 0);
  }
  t("the take line is the exact words", TAKE_LINE === "A take is our read of the numbers, not advice.");

  // (4) Ledger: append, dedupe, clock start, outcomes, summary.
  const ledger = emptyLedger({ clockStart: "2026-12-04" });
  const resUp = { alerts: [{ ...sample, date: "2026-12-04", fromDate: "2026-12-03", productId: "u1", line: 11 }], skipped: [{ productId: "h1", reason: "stale", wouldCross: true, direction: "down", line: 10, oldPrice: 11, newPrice: 9, pct: -18.2, date: "2026-12-04", fromDate: "2026-12-03", kind: "single" }, { productId: "s1", reason: "same-side" }] };
  const entry = nightEntry({ date: "2026-12-04", previous: "2026-12-03", result: resUp, watched: 4, listings: { u1: { count: 12, asOf: "2026-12-04" } } });
  mergeNight(ledger, entry);
  mergeNight(ledger, entry);
  t("a night appends once", ledger.nights.length === 1 && ledger.alerts.length === 1 && ledger.held.length === 1);
  t("an alert row keeps date, id, reason inputs, prices, change and listings counted", ledger.alerts[0].date === "2026-12-04" && ledger.alerts[0].productId === "u1" && ledger.alerts[0].oldPrice === 10 && ledger.alerts[0].newPrice === 12 && ledger.alerts[0].pct === 20 && ledger.alerts[0].listingsCounted === 12 && ledger.alerts[0].listingsAsOf === "2026-12-04");
  t("skip reasons are counted and held crossings are kept", ledger.nights[0].skipCounts.stale === 1 && ledger.nights[0].skipCounts["same-side"] === 1 && ledger.held[0].reason === "stale");
  mergeNight(ledger, nightEntry({ date: "2026-12-03", previous: "2026-12-02", result: resUp, watched: 4 }));
  t("a night before the clock start is not logged", ledger.nights.length === 1);

  const upRow = { date: "2026-12-04", direction: "up", line: 11 };
  t("7 day rule: up is correct at or above the line", outcomeFor(upRow, [["2026-12-11", 11]], "2026-12-11").status === "correct");
  t("7 day rule: up is incorrect below the line", outcomeFor(upRow, [["2026-12-11", 10.99]], "2026-12-11").status === "incorrect");
  t("7 day rule: down is correct at or below the line", outcomeFor({ date: "2026-12-04", direction: "down", line: 9 }, [["2026-12-11", 9]], "2026-12-11").status === "correct");
  t("7 day rule: the latest print within 3 days before the target is used", outcomeFor(upRow, [["2026-12-09", 12], ["2026-12-11", 5]], "2026-12-10") == null && outcomeFor(upRow, [["2026-12-09", 12]], "2026-12-11").day === "2026-12-09");
  t("7 day rule: no print in the window is no_exit and a later day is open", outcomeFor(upRow, [["2026-12-04", 12]], "2026-12-12").status === "no_exit" && outcomeFor(upRow, [["2026-12-11", 12]], "2026-12-10") === null);
  scoreLedger(ledger, () => [["2026-12-11", 10.5]], "2026-12-11");
  t("a loss is scored and kept", ledger.alerts[0].outcome.status === "incorrect");
  scoreLedger(ledger, () => [["2026-12-11", 99]], "2026-12-11");
  t("an outcome is final once written", ledger.alerts[0].outcome.status === "incorrect");
  const summary = summarize(ledger, []);
  t("the summary shows n, percent correct, false alerts and misses", summary.alerts.n === 1 && summary.alerts.scored === 1 && summary.alerts.pctCorrect === 0 && summary.alerts.falseAlerts === 1 && summary.heldCrossings.n === 1 && summary.heldCrossings.missed === 0 && summary.sent === false);
  t("the verdict stays running before the clock ends", summary.verdict === "running" && summary.thresholds.nights === CLOCK_NIGHTS && summary.thresholds.minScored === MIN_SCORED && summary.thresholds.maxFalseRatePct === MAX_FALSE_RATE);
  t("the markdown lists every loss", summaryMarkdown(ledger, summary).includes("Fixture") && toCsv(ledger).split("\n")[0].startsWith("type,date,productId"));
  const violations = ruleViolations({ ...ledger, sent: true }, { heldIds: new Set(["u1"]), digests: [{ date: "d", text: "Nothing.", flags: [] }] });
  t("rule violations are caught", violations.map((v) => v.rule).sort().join() === "digest-end,held-id,sent,take-line");
  t("a violation fails the verdict", summarize(ledger, violations).verdict === "fail");
  const full = emptyLedger({ clockStart: "2026-12-04" });
  for (let i = 0; i < CLOCK_NIGHTS; i += 1) full.nights.push({ date: addDays("2026-12-04", i) });
  for (let i = 0; i < MIN_SCORED; i += 1) full.alerts.push({ key: `a${i}`, outcome: { status: i < 27 ? "correct" : "incorrect" } });
  t("a pass needs the nights, the minimum scored, the false cap and no violations", summarize(full, []).verdict === "pass");
  full.alerts[26].outcome.status = "incorrect";
  t("a false rate over the cap fails", summarize(full, []).verdict === "fail");
  full.alerts.length = 5;
  t("too few scored alerts means extend, not pass", summarize(full, []).verdict === "extend");

  // (5) The frozen files and the pins.
  const cfg = JSON.parse(await readFile(join(ROOT, "config/watch-alerts-test.json"), "utf8"));
  t("the rule doc matches its pinned sha256", await sha(join(ROOT, cfg.rule)) === cfg.ruleSha256);
  t("the watchlist matches its pinned sha256", await sha(join(ROOT, cfg.watchlist)) === cfg.watchlistSha256);
  t("the pinned thresholds match the code", cfg.nights === CLOCK_NIGHTS && cfg.minScored === MIN_SCORED && cfg.maxFalseRatePct === MAX_FALSE_RATE && cfg.start === "2026-12-04");
  const rule = await readFile(join(ROOT, cfg.rule), "utf8");
  t("the rule doc states the thresholds the code uses", rule.includes(`${WATCH_OUTLIER_PCT} percent`) && rule.includes("at least 30 scored alerts") && rule.includes("10 percent") && rule.includes("21 nightly") && !/[\u2013\u2014]/.test(rule));
  const list = JSON.parse(await readFile(join(ROOT, cfg.watchlist), "utf8"));
  const ids = new Map();
  for (const it of list.items) { if (!ids.has(it.productId)) ids.set(it.productId, { kind: it.kind, lines: [], base: it.basePrice }); ids.get(it.productId).lines.push(it); }
  const singles = [...ids.entries()].filter(([, v]) => v.kind === "single");
  const sealed = [...ids.entries()].filter(([, v]) => v.kind === "sealed");
  t("the watchlist covers singles and sealed, 40 of each", singles.length === PER_KIND && sealed.length === PER_KIND);
  t("every watched id is real in shape and every id has the four frozen lines", singles.every(([id]) => /^tcgcsv-\d+$/.test(id)) && sealed.every(([id]) => /^[a-z0-9-]+$/.test(id)) && [...ids.values()].every((v) => v.lines.length === LINE_STEPS.length && JSON.stringify(v.lines.map((l) => l.line)) === JSON.stringify(linesFor(v.base).map((l) => l.line))));
  const sortedBy = (kind) => [...ids.entries()].filter(([, v]) => v.kind === kind).map(([id]) => pickOrder(kind, id));
  t("each kind is in the written hash order", [sortedBy("single"), sortedBy("sealed")].every((o) => o.every((x, i) => i === 0 || o[i - 1] <= x)));
  t("the watchlist has no sealed condition labels or outcomes", !/"(condition|outcome|result)"/.test(JSON.stringify(list)));

  // (6) The scripts and the workflow stay quiet: no network, no sender, no secret, never the flag.
  const flags = JSON.parse(await readFile(join(ROOT, "data/flags.json"), "utf8"));
  t("WATCH_ALERTS stays off in flags.json", flags.flags.WATCH_ALERTS.value === false);
  const old = process.env.WATCH_ALERTS; delete process.env.WATCH_ALERTS;
  t("WATCH_ALERTS defaults off", flag("WATCH_ALERTS") === false);
  if (old != null) process.env.WATCH_ALERTS = old;
  for (const f of ["scripts/lib/watch-ledger.mjs", "scripts/lib/watch-data.mjs", "scripts/watch-alerts-ledger.mjs", "scripts/watch-alerts-pick.mjs", "scripts/watch-alerts-dry-run.mjs", "scripts/lib/watch-alerts.mjs"]) {
    const src = (await readFile(join(ROOT, f), "utf8")).replace(/^\s*\/\/.*$/gm, "");
    t(`${f} makes no network call and has no sender`, !/fetch\s*\(/.test(src) && !/resend/i.test(src) && !/discord/i.test(src) && !/webhook/i.test(src) && !/nodemailer|smtp|node:https?|XMLHttpRequest/i.test(src));
  }
  const wf = (await readFile(join(ROOT, ".github/workflows/watch-alerts-dry-run.yml"), "utf8")).replace(/^\s*#.*$/gm, "");
  t("the workflow runs after a successful Update sealed prices run", /workflow_run:\s*\n\s*workflows:\s*\["Update sealed prices"\]\s*\n\s*types:\s*\[completed\]/.test(wf) && wf.includes("github.event.workflow_run.conclusion == 'success'"));
  t("the workflow reads only, uses no secret and no sender", !/secrets\./.test(wf) && /permissions:\s*\n\s*contents: read/.test(wf) && !/resend|discord|webhook|curl|PRIVATE_DATA_TOKEN/i.test(wf));
  t("the workflow pins the flag off and never fails the nightly", /WATCH_ALERTS: "0"/.test(wf) && (wf.match(/continue-on-error: true/g) || []).length >= 2 && !/WATCH_ALERTS: "1"/.test(wf));
  t("the workflow does not push or write to the repo", !/git push|git commit|contents: write/.test(wf));

  // (7) End to end on fake data: idempotent, and a rebuild gives the same ledger.
  const dir = await mkdtemp(join(tmpdir(), "watch-ledger-"));
  try {
    await mkdir(join(dir, "data/history/tcgcsv-daily"), { recursive: true });
    await mkdir(join(dir, "config"), { recursive: true });
    await mkdir(join(dir, "docs/tools"), { recursive: true });
    await mkdir(join(dir, "data/watch-alerts"), { recursive: true });
    const upPath = [20.0, 20.5, 19.8, 20.2, 20.6, 20.1, 19.9, 20.3, 20.4, 20.2, 20.9, 21.3, 21.0, 21.4, 21.2, 21.5, 21.3, 21.6, 21.4, 21.7, 21.5, 21.8];
    const downPath = [30.0, 30.4, 29.8, 30.2, 30.5, 30.1, 29.9, 30.3, 30.4, 30.2, 29.5, 28.8, 29.4, 29.2, 29.9, 30.3, 30.6, 30.2, 30.7, 30.1, 30.5, 30.8];
    const days = upPath.map((_, i) => addDays("2026-12-01", i));
    for (let i = 0; i < days.length; i += 1) {
      await writeFile(join(dir, "data/history/tcgcsv-daily", `${days[i]}.json`), JSON.stringify({ date: days[i], source: "TCGplayer market price", prices: [{ id: 9000001, market: upPath[i], printing: "Holofoil" }, { id: 9000002, market: downPath[i], printing: "Holofoil" }, { id: 9000003, market: 5, printing: "Normal" }] }));
    }
    await writeFile(join(dir, "data/sealed-prices.json"), JSON.stringify({ priceSource: "TCGplayer market", products: [] }));
    const wl = { freezeDay: "2026-12-03", items: [
      { productId: "tcgcsv-9000001", name: "Fake Up", kind: "single", direction: "up", line: 20.5 },
      { productId: "tcgcsv-9000002", name: "Fake Down", kind: "single", direction: "down", line: 29 },
    ] };
    await writeFile(join(dir, "data/watch-alerts/list.json"), JSON.stringify(wl));
    await writeFile(join(dir, "docs/tools/rule.md"), "fake rule\n");
    await writeFile(join(dir, "config/watch-alerts-test.json"), JSON.stringify({ start: "2026-12-10", rule: "docs/tools/rule.md", ruleSha256: await sha(join(dir, "docs/tools/rule.md")), watchlist: "data/watch-alerts/list.json", watchlistSha256: await sha(join(dir, "data/watch-alerts/list.json")) }));
    const out1 = join(dir, "out1");
    const first = await runLedger({ root: dir, out: out1 });
    const again = await runLedger({ root: dir, out: out1 });
    const out2 = join(dir, "out2");
    await runLedger({ root: dir, out: out2 });
    const a = await readFile(join(out1, "ledger.json"), "utf8");
    t("the fake run logs one up cross and one down cross", first.summary.alerts.n === 2 && first.ledger.alerts.map((x) => x.direction).sort().join() === "down,up");
    t("both resolve at 7 days: the up cross holds, the down cross reverses", first.summary.alerts.scored === 2 && first.summary.alerts.correct === 1 && first.summary.alerts.falseAlerts === 1 && first.summary.alerts.falseRatePct === 50);
    t("only nights from the clock start are logged", first.ledger.nights[0].date === "2026-12-10" && first.summary.nights === days.filter((d) => d >= "2026-12-10").length);
    t("a second run on the same data changes nothing", again.summary.alerts.n === 2 && JSON.stringify(again.ledger) === JSON.stringify(first.ledger) && a === await readFile(join(out1, "ledger.json"), "utf8"));
    t("a rebuild from the history gives the same ledger", a === await readFile(join(out2, "ledger.json"), "utf8"));
    t("the run marks no send and writes the csv, summary and markdown", first.ledger.sent === false && (await readFile(join(out1, "ledger.csv"), "utf8")).includes("alert,") && (await readFile(join(out1, "summary.md"), "utf8")).includes("Every loss"));
    await writeFile(join(dir, "docs/tools/rule.md"), "edited rule\n");
    let stopped = "";
    try { await runLedger({ root: dir, out: join(dir, "out3") }); } catch (e) { stopped = e.message; }
    t("an edited rule file stops the run (pinned by sha256)", stopped.includes("sha256"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  return fail;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const failed = await run();
  process.exit(failed === 0 ? 0 : 1);
}
