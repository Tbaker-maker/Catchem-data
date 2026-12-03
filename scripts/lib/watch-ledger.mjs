// Watch alert ledger. Dry run only. No network, no email, no Discord.
// Each night appends the would-be alerts and the held crossings. A later run fills in
// the 7 day outcome with the frozen correctness rule in docs/tools/WATCH-ALERTS-RULE.md.
// Entries are append-only. A written outcome is final. The ledger can be rebuilt from the
// committed price history and gives the same rows.
import { addDays } from "./thin-trading.mjs";

export const LEDGER_RULE = "watch-alerts-rule-v1";
export const OUTCOME_DAYS = 7;
export const OUTCOME_LOOKBACK_DAYS = 3;
export const CLOCK_NIGHTS = 21;
export const MIN_SCORED = 30;
export const MAX_FALSE_RATE = 10;
// A skip row is kept in full only when the line was crossed on raw prices and a gate held it.
export const HOLD_REASONS = ["held", "not-live", "thin", "stale", "outlier", "short-history", "source", "printing", "ambiguous"];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function emptyLedger({ clockStart, ruleSha256 = "", watchlist = {} } = {}) {
  return {
    rule: LEDGER_RULE,
    ruleSha256,
    clockStart: clockStart || "",
    watchlist,
    sent: false,
    nights: [],
    alerts: [],
    held: [],
  };
}

export function alertKey(row) {
  return [row.date, row.productId, row.direction, Number(row.line).toFixed(2)].join("|");
}

export function nightEntry({ date, previous, result, watched, listings = {} }) {
  const skipCounts = {};
  const skippedItems = {};
  for (const row of result.skipped || []) {
    skipCounts[row.reason] = (skipCounts[row.reason] || 0) + 1;
    if (row.reason !== "same-side" && row.reason !== "pct") skippedItems[`${row.productId}|${row.reason}`] = { productId: row.productId, reason: row.reason };
  }
  const alerts = (result.alerts || []).map((a) => {
    const on = listings[a.productId];
    return {
      key: alertKey(a),
      ...a,
      listingsCounted: on && Number.isFinite(on.count) ? on.count : null,
      listingsAsOf: on && on.asOf ? on.asOf : "",
      outcome: null,
    };
  });
  const held = (result.skipped || [])
    .filter((row) => row.wouldCross === true && HOLD_REASONS.includes(row.reason))
    .map((row) => ({ key: `${alertKey(row)}|${row.reason}`, ...row, outcome: null }));
  return {
    night: { date, previous: previous || "", watched, alerts: alerts.length, heldCrossings: held.length, skipCounts, skippedItems: Object.values(skippedItems) },
    alerts,
    held,
  };
}

export function mergeNight(ledger, entry) {
  const date = entry.night.date;
  if (ledger.clockStart && date < ledger.clockStart) return ledger;
  if (!ledger.nights.some((n) => n.date === date)) ledger.nights.push(entry.night);
  const have = new Set(ledger.alerts.map((a) => a.key));
  for (const a of entry.alerts) if (!have.has(a.key)) { ledger.alerts.push(a); have.add(a.key); }
  const heldHave = new Set(ledger.held.map((a) => a.key));
  for (const a of entry.held) if (!heldHave.has(a.key)) { ledger.held.push(a); heldHave.add(a.key); }
  ledger.nights.sort((a, b) => (a.date < b.date ? -1 : 1));
  return ledger;
}

export function lookupPrint(points, target, floor) {
  let best = null;
  for (const p of points || []) {
    if (!Array.isArray(p)) continue;
    const day = String(p[0] || "").slice(0, 10);
    const price = Number(p[1]);
    if (!DAY.test(day) || !(price > 0)) continue;
    if (day > target || day < floor) continue;
    if (!best || day > best[0]) best = [day, price];
  }
  return best;
}

// Frozen correctness rule. Up is correct if the print on day D+7 (else the latest print within
// 3 days before it, and after D) is at or above the line. Down is correct at or below the line.
export function outcomeFor(row, points, lastDay) {
  const target = addDays(row.date, OUTCOME_DAYS);
  if (!target || !DAY.test(String(lastDay || "")) || target > lastDay) return null;
  const found = lookupPrint(points, target, addDays(target, -OUTCOME_LOOKBACK_DAYS));
  if (!found || found[0] <= row.date) return { status: "no_exit", target };
  const price = found[1];
  const correct = row.direction === "up" ? price >= Number(row.line) : price <= Number(row.line);
  return { status: correct ? "correct" : "incorrect", target, day: found[0], price };
}

export function scoreLedger(ledger, seriesFor, lastDay) {
  for (const list of [ledger.alerts, ledger.held]) {
    for (const row of list) {
      if (row.outcome) continue;
      const out = outcomeFor(row, seriesFor(row.productId), lastDay);
      if (out) row.outcome = out;
    }
  }
  return ledger;
}

function tally(rows) {
  const t = { n: rows.length, open: 0, noExit: 0, scored: 0, correct: 0, incorrect: 0 };
  for (const row of rows) {
    const s = row.outcome?.status;
    if (!s) t.open += 1;
    else if (s === "no_exit") t.noExit += 1;
    else { t.scored += 1; if (s === "correct") t.correct += 1; else t.incorrect += 1; }
  }
  t.pctCorrect = t.scored ? Math.round((t.correct / t.scored) * 1000) / 10 : null;
  return t;
}

export function summarize(ledger, violations = []) {
  const alerts = tally(ledger.alerts);
  const held = tally(ledger.held);
  const nights = ledger.nights.length;
  const falseRate = alerts.scored ? Math.round((alerts.incorrect / alerts.scored) * 1000) / 10 : null;
  const byReason = {};
  for (const row of ledger.held) {
    const r = (byReason[row.reason] ||= { n: 0, scored: 0, correct: 0, incorrect: 0 });
    r.n += 1;
    const s = row.outcome?.status;
    if (s === "correct") { r.scored += 1; r.correct += 1; } else if (s === "incorrect") { r.scored += 1; r.incorrect += 1; }
  }
  const criteria = {
    nights: nights >= CLOCK_NIGHTS,
    minScored: alerts.scored >= MIN_SCORED,
    falseRate: falseRate != null && falseRate <= MAX_FALSE_RATE,
    zeroViolations: violations.length === 0,
  };
  let verdict = "running";
  if (!criteria.zeroViolations) verdict = "fail";
  else if (nights >= CLOCK_NIGHTS && alerts.open === 0) verdict = criteria.minScored ? (criteria.falseRate ? "pass" : "fail") : "extend";
  return {
    rule: ledger.rule,
    clockStart: ledger.clockStart,
    sent: false,
    nights,
    nightsTarget: CLOCK_NIGHTS,
    lastNight: nights ? ledger.nights[nights - 1].date : "",
    alerts: { ...alerts, falseAlerts: alerts.incorrect, falseRatePct: falseRate },
    heldCrossings: { ...held, missed: held.correct, avoidedFalse: held.incorrect },
    heldByReason: byReason,
    violations,
    criteria,
    thresholds: { nights: CLOCK_NIGHTS, minScored: MIN_SCORED, maxFalseRatePct: MAX_FALSE_RATE },
    verdict,
  };
}

function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(ledger) {
  const head = ["type", "date", "productId", "name", "kind", "direction", "line", "oldPrice", "newPrice", "pct", "reason", "listingsCounted", "listingsAsOf", "source", "outcome", "outcomeDay", "outcomePrice"];
  const rows = [head.join(",")];
  for (const a of ledger.alerts) {
    rows.push([ "alert", a.date, a.productId, a.name, a.kind, a.direction, a.line, a.oldPrice, a.newPrice, a.pct, "crossed", a.listingsCounted, a.listingsAsOf, a.source, a.outcome?.status || "open", a.outcome?.day, a.outcome?.price ].map(csvCell).join(","));
  }
  for (const h of ledger.held) {
    rows.push([ "held", h.date, h.productId, "", h.kind, h.direction, h.line, h.oldPrice, h.newPrice, h.pct, h.reason, "", "", "", h.outcome?.status || "open", h.outcome?.day, h.outcome?.price ].map(csvCell).join(","));
  }
  return `${rows.join("\n")}\n`;
}

export function summaryMarkdown(ledger, summary) {
  const a = summary.alerts;
  const h = summary.heldCrossings;
  const lines = [
    "# Watch alerts dry run ledger",
    "",
    `Private. Rule ${summary.rule}. Nothing is sent. Clock start ${summary.clockStart}. Nights logged ${summary.nights} of ${summary.nightsTarget}. Last night ${summary.lastNight || "none yet"}.`,
    `Verdict: ${summary.verdict}. Needs ${summary.thresholds.nights} nights, ${summary.thresholds.minScored} scored alerts, a false rate of ${summary.thresholds.maxFalseRatePct}% or less, and zero rule violations.`,
    "",
    `Would-be alerts: n ${a.n}. Scored ${a.scored}, open ${a.open}, no exit ${a.noExit}. Correct ${a.correct}${a.pctCorrect == null ? "" : ` (${a.pctCorrect}%)`}. False alerts ${a.falseAlerts}${a.falseRatePct == null ? "" : ` (${a.falseRatePct}%)`}.`,
    `Held crossings: n ${h.n}. Scored ${h.scored}. Misses (held, later correct) ${h.missed}. Held and later wrong ${h.avoidedFalse}.`,
    `Rule violations: ${summary.violations.length}.`,
    "",
    "## Held crossings by reason",
    ...Object.entries(summary.heldByReason).map(([r, v]) => `- ${r}: n ${v.n}, scored ${v.scored}, later correct ${v.correct}, later wrong ${v.incorrect}`),
    "",
    "## Every loss (alerts that were wrong at 7 days)",
    ...(ledger.alerts.filter((x) => x.outcome?.status === "incorrect").map((x) => `- ${x.date} ${x.name || x.productId} ${x.direction} line $${Number(x.line).toFixed(2)}: $${x.oldPrice} to $${x.newPrice} (${x.pct}%), 7 day print $${x.outcome.price} on ${x.outcome.day}. Source ${x.source}.`)),
    "",
    "## Nights",
    ...ledger.nights.map((n) => `- ${n.date}: watched ${n.watched}, alerts ${n.alerts}, held crossings ${n.heldCrossings}, skips ${JSON.stringify(n.skipCounts)}`),
    "",
  ];
  if (!ledger.alerts.some((x) => x.outcome?.status === "incorrect")) lines.splice(lines.indexOf("## Every loss (alerts that were wrong at 7 days)") + 1, 0, "- none yet");
  return lines.join("\n");
}

// Rule violations: anything the frozen rule forbids. Zero is required.
export function ruleViolations(ledger, { heldIds = new Set(), digests = [] } = {}) {
  const out = [];
  const tcg = (s) => /tcgplayer/i.test(String(s || ""));
  for (const a of ledger.alerts) {
    if (!tcg(a.source)) out.push({ key: a.key, rule: "source", detail: "alert source is not TCGplayer" });
    if (a.kind === "sealed" && (a.condition != null || a.printing != null)) out.push({ key: a.key, rule: "sealed-condition", detail: "sealed alert carries a condition" });
    if (heldIds.has(a.productId)) out.push({ key: a.key, rule: "held-id", detail: "alert on a held id" });
  }
  for (const d of digests) {
    if (!String(d.text || "").includes("A take is our read of the numbers, not advice.")) out.push({ key: d.date, rule: "take-line", detail: "digest is missing the take line" });
    if (!String(d.text || "").trim().endsWith("You're all caught up.")) out.push({ key: d.date, rule: "digest-end", detail: "digest does not end caught up" });
    if (Array.isArray(d.flags) && d.flags.length) out.push({ key: d.date, rule: "copy", detail: "digest has copy flags" });
  }
  if (ledger.sent !== false) out.push({ key: "ledger", rule: "sent", detail: "ledger marks a send" });
  return out;
}
