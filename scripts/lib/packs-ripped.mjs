// Packs ripped estimate. Public rows never include raw graded-copy counts.
// Capture range is private. While it is null, nothing is ranked.

export const GRADERS = ["PSA", "BGS", "CGC", "SGC"];
export const UNLOCK_90D = "2027-01-19";
export const SOURCE_LINE = "Source: PkmnPrices (GemRate)";
export const METHOD = "Packs ripped is an estimate: graded copies (PSA, BGS, CGC, and SGC) / capture rate / per-card pull rate. Per-card pull rate is rarity basis points / 10000 / cards of that rarity.";

const WINDOWS = ["all", "30d", "7d", "1d", "90d"];

function captureOf(raw) {
  if (!raw || typeof raw !== "object") return null;
  const num = (k) => Number(raw[k]);
  const ok = (n) => Number.isFinite(n) && n > 0 && n < 1;
  const low = num("low");
  const mid = num("mid");
  const high = num("high");
  if (!ok(low) || !ok(mid) || !ok(high)) return null;
  const a = Math.min(low, high);
  const b = Math.max(low, high);
  if (!(mid >= a && mid <= b)) return null;
  return { low: a, mid, high: b };
}

function dayShift(iso, days) {
  const d = new Date(String(iso).slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function datesOf(snaps) {
  return [...new Set((snaps || []).map((s) => String(s && s.date || "").slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();
}

function gradedOn(snaps, date) {
  let n = 0;
  let any = false;
  for (const s of snaps || []) {
    if (String(s && s.date || "").slice(0, 10) !== date) continue;
    const graders = s && s.graders && typeof s.graders === "object" ? s.graders : {};
    for (const name of GRADERS) {
      const total = graders[name] && graders[name].total;
      if (Number.isInteger(total) && total >= 0) {
        n += total;
        any = true;
      }
    }
  }
  return any ? n : null;
}

function copiesFor(snaps, window, asOf) {
  if (window === "1d") return { ok: false, reason: "not published: pop is weekly, so a 1 day window is not on file" };
  if (window === "90d" && String(asOf || "") < UNLOCK_90D) return { ok: false, reason: "not published: the 90 day window unlocks on 2027-01-19" };
  const dates = datesOf(snaps);
  if (!dates.length) return { ok: false, reason: "not published: no pop snapshot on file" };
  const latest = dates[dates.length - 1];
  const endN = gradedOn(snaps, latest);
  if (window === "all") {
    if (endN == null) return { ok: false, reason: "not published: no PSA, BGS, CGC, or SGC total on the latest snapshot" };
    return { ok: true, copies: endN, from: dates[0], to: latest };
  }
  const need = window === "7d" ? 7 : window === "30d" ? 30 : 90;
  const prior = [...dates].reverse().find((d) => d <= dayShift(latest, -need));
  if (!prior) return { ok: false, reason: "not published: no two pop snapshots at least " + need + " days apart" };
  const startN = gradedOn(snaps, prior);
  if (endN == null || startN == null) return { ok: false, reason: "not published: no PSA, BGS, CGC, or SGC total on file" };
  if (endN < startN) return { ok: false, reason: "not published: graded copies fell between snapshots, so packs ripped is not estimated" };
  return { ok: true, copies: endN - startN, from: prior, to: latest };
}

function perCardRate(basisPoints, rarityCount) {
  const bp = Number(basisPoints);
  const n = Number(rarityCount);
  if (!(bp > 0) || !(n > 0)) return null;
  return (bp / 10000) / n;
}

function moneyRange(copies, capture, pull) {
  if (!(pull > 0) || !Number.isInteger(copies) || copies < 0) return null;
  const packs = (rate) => Math.round(copies / rate / pull);
  return { low: packs(capture.high), mid: packs(capture.mid), high: packs(capture.low) };
}

function windowMeta(asOf, capture, snaps) {
  const out = {};
  for (const window of WINDOWS) {
    if (!capture) {
      out[window] = { published: false, reason: window === "1d" ? "not published: pop is weekly, so a 1 day window is not on file" : window === "90d" && String(asOf || "") < UNLOCK_90D ? "not published: the 90 day window unlocks on 2027-01-19" : "not published: capture rate is not on file" };
      continue;
    }
    const got = copiesFor(snaps, window, asOf);
    out[window] = got.ok ? { published: true, from: got.from, to: got.to } : { published: false, reason: got.reason };
  }
  return out;
}

function closed(asOf, reason) {
  return {
    kind: "packs-ripped",
    asOf: asOf || null,
    published: false,
    reason,
    method: METHOD,
    source: SOURCE_LINE,
    capture: null,
    windows: windowMeta(asOf, null, []),
    views: ["product", "set", "chase", "rip-value", "listings"],
    daysOfStock: "not on this file",
    rows: [],
    unranked: [],
  };
}

function publicRow(item, window, range, span) {
  return {
    id: String(item.id || ""),
    name: String(item.name || item.id || ""),
    set: String(item.set || ""),
    setSlug: String(item.setSlug || ""),
    view: "chase",
    window,
    from: span.from,
    to: span.to,
    estimateLow: range.low,
    estimateMid: range.mid,
    estimateHigh: range.high,
    estimate: range.low.toLocaleString("en-US") + " to " + range.high.toLocaleString("en-US"),
    method: METHOD,
    source: SOURCE_LINE,
    pullSource: String(item.pullSource || ""),
    pullDate: String(item.pullDate || ""),
  };
}

export function buildPacksRipped(input) {
  const src = input || {};
  const capture = captureOf(src.capture);
  const asOf = String(src.asOf || "").slice(0, 10);
  const items = Array.isArray(src.items) ? src.items : [];
  if (!capture) return closed(asOf, "not published: capture rate is not on file");
  const minRaw = src.minGraded;
  const minGraded = Number.isInteger(minRaw) && minRaw >= 0 ? minRaw : null;
  const rows = [];
  const unranked = [];
  const window = WINDOWS.includes(src.window) ? src.window : "all";
  for (const item of items) {
    if (!item || !item.id) continue;
    const name = String(item.name || item.id);
    if (!item.pullSource) {
      unranked.push({ id: String(item.id), name, set: String(item.set || ""), reason: "not published: no pull rate source on file" });
      continue;
    }
    const pull = perCardRate(item.basisPoints, item.rarityCount);
    if (pull == null) {
      unranked.push({ id: String(item.id), name, set: String(item.set || ""), reason: "not published: cards of that rarity are not on file" });
      continue;
    }
    const got = copiesFor(item.snaps, window, asOf);
    if (!got.ok) {
      unranked.push({ id: String(item.id), name, set: String(item.set || ""), reason: got.reason });
      continue;
    }
    if (minGraded == null) {
      unranked.push({ id: String(item.id), name, set: String(item.set || ""), reason: "not ranked: graded-copies minimum is not on file" });
      continue;
    }
    if (got.copies < minGraded) {
      unranked.push({ id: String(item.id), name, set: String(item.set || ""), reason: "not ranked: graded copies are under the private minimum" });
      continue;
    }
    const range = moneyRange(got.copies, capture, pull);
    if (!range) {
      unranked.push({ id: String(item.id), name, set: String(item.set || ""), reason: "not published: the estimate range could not be built" });
      continue;
    }
    rows.push(publicRow(item, window, range, got));
  }
  rows.sort((a, b) => b.estimateMid - a.estimateMid || String(a.id).localeCompare(String(b.id)));
  return {
    kind: "packs-ripped",
    asOf: asOf || null,
    published: rows.length > 0,
    reason: rows.length ? "" : "not published: nothing cleared the gates",
    method: METHOD,
    source: SOURCE_LINE,
    capture: "private range on file",
    windows: windowMeta(asOf, capture, items[0] && items[0].snaps),
    views: ["product", "set", "chase", "rip-value", "listings"],
    daysOfStock: "not on this file",
    window,
    rows,
    unranked,
  };
}
