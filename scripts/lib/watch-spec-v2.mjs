// Watch spec v2. Pure. No network, no email, no Discord, no send.
// A threshold is one of this item's own numbers: a prior peak, a support floor,
// a break-even already on the read, or a listings counted high or low.
// A percent of the current print is not a threshold. Nothing here is sent.

const KINDS = new Set(["price", "supply"]);
const DIRECTIONS = new Set(["over", "under"]);
const BASES = new Set(["prior-peak", "support-floor", "break-even", "listings-high", "listings-low"]);

function finite(n) {
  const x = Number(n);
  return Number.isFinite(x) ? x : null;
}

function cents(n) {
  const x = finite(n);
  if (x == null) return null;
  return Math.round(x * 100);
}

export function sameNumber(a, b) {
  const ca = cents(a);
  const cb = cents(b);
  return ca != null && ca === cb;
}

function pointsOf(raw) {
  const out = [];
  for (const row of raw || []) {
    if (Array.isArray(row)) {
      const value = finite(row[1]);
      if (row[0] && value != null) out.push({ date: String(row[0]).slice(0, 10), value });
      continue;
    }
    const value = finite(row?.value ?? row?.price ?? row?.listings ?? row?.listingsCounted);
    const date = String(row?.date || "");
    if (date && value != null) out.push({ date: date.slice(0, 10), value });
  }
  return out;
}

function extreme(points, which) {
  if (!points.length) return null;
  let best = points[0].value;
  for (const point of points) {
    if (which === "max" && point.value > best) best = point.value;
    if (which === "min" && point.value < best) best = point.value;
  }
  return best;
}

export function watchSpecsFromHistory({ item, prices, listings, breakEven } = {}) {
  const id = String(item || "").trim();
  if (!id) return [];
  const pricePts = pointsOf(prices);
  const listPts = pointsOf(listings);
  const specs = [];
  const priorPrices = pricePts.slice(0, -1);
  const peak = extreme(priorPrices, "max");
  const floor = extreme(priorPrices, "min");
  if (peak != null) specs.push({ item: id, kind: "price", direction: "over", threshold: peak, basis: "prior-peak" });
  if (floor != null) specs.push({ item: id, kind: "price", direction: "under", threshold: floor, basis: "support-floor" });
  const even = finite(breakEven);
  if (even != null) specs.push({ item: id, kind: "price", direction: "over", threshold: even, basis: "break-even" });
  const priorLists = listPts.slice(0, -1);
  const high = extreme(priorLists, "max");
  const low = extreme(priorLists, "min");
  if (high != null) specs.push({ item: id, kind: "supply", direction: "over", threshold: high, basis: "listings-high" });
  if (low != null) specs.push({ item: id, kind: "supply", direction: "under", threshold: low, basis: "listings-low" });
  return specs;
}

export function ownNumbersFromTape(tape, item) {
  const id = String(item || "");
  const nums = [];
  for (const row of tape || []) {
    if (String(row?.item || row?.id || "") !== id) continue;
    for (const key of ["price", "listings", "listingsCounted", "breakEven"]) {
      const n = finite(row?.[key]);
      if (n != null) nums.push(n);
    }
    const even = finite(row?.grading?.breakEven);
    if (even != null) nums.push(even);
  }
  return nums;
}

export function isOwnThreshold(threshold, ownNumbers) {
  return (ownNumbers || []).some((n) => sameNumber(n, threshold));
}

export function isPercentMultiplier(current, threshold) {
  const now = finite(current);
  const line = finite(threshold);
  if (now == null || now === 0 || line == null) return false;
  const ratio = line / now;
  return sameNumber(ratio, 1.2) || sameNumber(ratio, 0.8);
}

export function validateWatchSpec(spec, ownNumbers) {
  const errors = [];
  if (!spec || typeof spec !== "object") return { ok: false, errors: ["missing spec"] };
  if (spec.pct != null || spec.percent != null || spec.user != null || spec.userThreshold != null) {
    errors.push("no user configuration");
  }
  const item = String(spec.item || "").trim();
  if (!item) errors.push("item");
  if (!KINDS.has(spec.kind)) errors.push("kind");
  if (!DIRECTIONS.has(spec.direction)) errors.push("direction");
  const threshold = finite(spec.threshold);
  if (threshold == null) errors.push("threshold");
  if (spec.basis != null && !BASES.has(spec.basis)) errors.push("basis");
  if (threshold != null && ownNumbers && !isOwnThreshold(threshold, ownNumbers)) {
    errors.push("threshold is not from this item");
  }
  return { ok: errors.length === 0, errors };
}

export function crossingAlert(spec, prior, current) {
  const check = validateWatchSpec(spec);
  if (!check.ok) return null;
  const before = finite(prior);
  const after = finite(current);
  if (before == null || after == null) return null;
  const line = finite(spec.threshold);
  let crossed = false;
  if (spec.direction === "over") crossed = before < line && after >= line;
  if (spec.direction === "under") crossed = before > line && after <= line;
  if (!crossed) return null;
  return {
    item: spec.item,
    kind: spec.kind,
    direction: spec.direction,
    threshold: line,
    prior: before,
    current: after,
    fired: true,
    sent: false,
  };
}

function tapeRows(tape, item) {
  return (tape || [])
    .filter((row) => String(row?.item || row?.id || "") === item)
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function valueOf(row, kind) {
  if (kind === "supply") return finite(row?.listings ?? row?.listingsCounted);
  return finite(row?.price);
}

export function withWatchSpec(read) {
  const item = String(read?.item || read?.id || read?.sku || "").trim();
  const watchSpec = watchSpecsFromHistory({
    item,
    prices: read?.pts || read?.prices || read?.series,
    listings: read?.listings || read?.listingsCounted,
    breakEven: read?.grading?.breakEven ?? read?.breakEven,
  });
  return { ...read, watchSpec };
}

export function dryRunWatchSpecs({ reads, tape, specs, watchAlerts = false } = {}) {
  const built = Array.isArray(specs)
    ? specs
    : (reads || []).flatMap((read) => withWatchSpec(read).watchSpec || []);
  const accepted = [];
  const rejected = [];
  for (const spec of built) {
    const own = ownNumbersFromTape(tape, spec?.item);
    const check = validateWatchSpec(spec, own);
    if (!check.ok) rejected.push({ item: spec?.item || "", errors: check.errors });
    else accepted.push(spec);
  }
  const alerts = [];
  const seen = new Set();
  for (const spec of accepted) {
    const rows = tapeRows(tape, spec.item);
    for (let i = 1; i < rows.length; i += 1) {
      const hit = crossingAlert(spec, valueOf(rows[i - 1], spec.kind), valueOf(rows[i], spec.kind));
      if (!hit) continue;
      const key = [spec.item, spec.kind, spec.direction, cents(spec.threshold), rows[i].date].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      alerts.push({ ...hit, date: String(rows[i].date).slice(0, 10) });
    }
  }
  return {
    version: 2,
    sent: false,
    watchAlerts: watchAlerts === true,
    checked: accepted.length,
    rejected,
    alerts,
  };
}
