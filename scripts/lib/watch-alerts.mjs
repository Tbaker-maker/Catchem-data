// Watch alerts. Pure. No network, no email, no Discord.
// A line is the user's own price. Optional pct is a minimum move in that direction.
// Held or thin prices never alert. Sealed rows never carry a condition label.
import { addDays, assessThin, priceSteps, THIN_MAX_CHANGES, THIN_WINDOW_DAYS } from "./thin-trading.mjs";
import { productPriceState } from "./price-trust.mjs";
import { flagLine } from "./copy-rules.mjs";

// Series gates (rule v1, frozen in docs/tools/WATCH-ALERTS-RULE.md). A price series is
// the last THIN_WINDOW_DAYS days of nightly TCGplayer prints up to the alert night.
export const WATCH_MIN_POINTS = 10;
export const WATCH_STALE_MIN_POINTS = 14;
export const WATCH_STALE_MAX_CHANGES = THIN_MAX_CHANGES;
export const WATCH_OUTLIER_BASE_MIN = 5;
export const WATCH_OUTLIER_PCT = 50;
export const TAKE_LINE = "A take is our read of the numbers, not advice.";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CONDITION = /\b(NM|LP|MP|HP|DMG|Near Mint|Lightly Played|Moderately Played|Heavily Played|Damaged)\b/;
const URGENCY = /\b(streaks?|hurry|urgent|last chance|do not miss|don't miss|act now|guaranteed|guilt|you should|buy now|sell now)\b/i;

export function watchKeys(id) {
  const raw = String(id ?? "").trim();
  const keys = [];
  if (!raw) return keys;
  keys.push(raw, raw.toLowerCase());
  const num = raw.match(/^(?:tcgcsv-)?(\d+)$/i);
  if (num) {
    keys.push(num[1], `tcgcsv-${num[1]}`);
  }
  return [...new Set(keys)];
}

function cents(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  return Math.round(x * 100);
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function round1(n) {
  return Math.round(Number(n) * 10) / 10;
}

export function tcgPriceSource(source) {
  return /tcgplayer/i.test(String(source || ""));
}

function normalizeRow(row, snap, fallbackKind) {
  const kind = row?.kind || fallbackKind || "";
  const date = String(row?.date || snap?.date || "").slice(0, 10);
  const source = String(row?.source || snap?.source || "");
  return {
    id: row?.id,
    name: String(row?.name || ""),
    kind,
    price: row?.price,
    printing: kind === "sealed" ? "" : String(row?.printing || ""),
    printings: kind === "sealed" ? [] : (row?.printings || []),
    low: row?.low,
    date,
    source,
    held: row?.held === true || row?.publishBlock === true,
    thin: row?.thin === true,
    priceStatus: row?.priceStatus || row?.status || "",
    priceCeiling: row?.priceCeiling,
    dataStatus: row?.dataStatus || "",
    vintage: row?.vintage === true,
    unverified: row?.unverified === true,
  };
}

export function singlesSnapshot(doc) {
  const date = String(doc?.date || "").slice(0, 10);
  const source = String(doc?.source || "");
  const snap = { date, source };
  return {
    date,
    source,
    rows: (doc?.prices || []).map((row) => normalizeRow({
      id: row?.id,
      price: row?.market,
      printing: row?.printing,
      printings: row?.printings,
      low: row?.low,
      kind: "single",
    }, snap, "single")),
  };
}

export function sealedNightPair(doc, { asOf = "", maxGapDays = 0 } = {}) {
  const fileSource = String(doc?.priceSource || "");
  const prevRows = [];
  const curRows = [];
  for (const product of doc?.products || []) {
    const points = (product?.priceHistory || []).filter((point) => (
      Number(point?.price) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(point?.date || "")) && (!asOf || point.date <= asOf)
    ));
    if (points.length < 2) continue;
    const older = points[points.length - 2];
    const newer = points[points.length - 1];
    if (asOf && newer.date !== asOf) continue;
    if (maxGapDays > 0 && newer.date > addDays(older.date, maxGapDays)) continue;
    const source = String(product?.priceSource || fileSource);
    const base = {
      id: product.id,
      name: product.name || "",
      kind: "sealed",
      source,
      priceCeiling: product.priceCeiling,
      publishBlock: product.publishBlock === true,
      dataStatus: product.dataStatus || "",
      held: product.publishBlock === true,
    };
    prevRows.push(normalizeRow({ ...base, price: older.price, date: older.date }, { source }, "sealed"));
    curRows.push(normalizeRow({ ...base, price: newer.price, date: newer.date }, { source }, "sealed"));
  }
  const latest = curRows.reduce((day, row) => (row.date > day ? row.date : day), "");
  return {
    previous: { date: prevRows.reduce((day, row) => (row.date > day ? row.date : day), ""), source: fileSource, rows: prevRows },
    current: { date: latest, source: fileSource, rows: curRows },
  };
}

export function asSnapshot(doc, fallbackKind = "") {
  if (!doc || typeof doc !== "object") return { date: "", source: "", rows: [] };
  if (Array.isArray(doc.prices) && !Array.isArray(doc.rows)) return singlesSnapshot(doc);
  const snap = { date: String(doc.date || "").slice(0, 10), source: String(doc.source || "") };
  return {
    date: snap.date,
    source: snap.source,
    rows: (doc.rows || []).map((row) => normalizeRow(row, snap, fallbackKind || row?.kind || "")),
  };
}

function indexRows(rows) {
  const map = new Map();
  const bad = new Set();
  for (const row of rows || []) {
    for (const key of watchKeys(row.id)) {
      const prior = map.get(key);
      if (prior && prior !== row) bad.add(key);
      else map.set(key, row);
    }
  }
  return { map, bad };
}

function findRow(index, id, kind) {
  const keys = watchKeys(id);
  if (!keys.length) return { row: null, reason: "missing" };
  if (keys.some((key) => index.bad.has(key))) return { row: null, reason: "ambiguous" };
  const hits = [];
  for (const key of keys) {
    const row = index.map.get(key);
    if (row && !hits.includes(row)) hits.push(row);
  }
  const matched = kind ? hits.filter((row) => row.kind === kind) : hits;
  if (matched.length !== 1) return { row: null, reason: matched.length ? "ambiguous" : "missing" };
  return { row: matched[0], reason: "" };
}

function idSet(ids) {
  const out = new Set();
  for (const id of ids || []) for (const key of watchKeys(id)) out.add(key);
  return out;
}

function listed(row, set) {
  return watchKeys(row?.id).some((key) => set.has(key));
}

function priceBlocked(row) {
  if (!row) return "";
  if (row.held || row.priceStatus === "checking") return "held";
  if (row.dataStatus && row.dataStatus !== "live") return "not-live";
  const state = productPriceState({
    kind: row.kind || "single",
    price: row.price,
    priceCeiling: row.priceCeiling,
    printing: row.printing,
    printings: row.printings,
    condition: "",
    vintage: row.vintage,
    unverified: row.unverified,
  }, {});
  if (state.priceStatus === "checking") return "held";
  return "";
}

function seriesFor(series, id) {
  if (!series) return null;
  for (const key of watchKeys(id)) {
    const points = series instanceof Map ? series.get(key) : series[key];
    if (Array.isArray(points)) return points;
  }
  return null;
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Returns "" when the series clears every gate, else the skip reason.
// series undefined means the caller did not wire a series (gates off, old callers).
// A wired series with no usable points for this id fails closed.
export function seriesHold(id, series, prev, cur) {
  if (series == null) return "";
  const all = seriesFor(series, id);
  const night = String(cur?.date || "");
  const before = String(prev?.date || "");
  const start = addDays(night, -THIN_WINDOW_DAYS);
  const points = (all || [])
    .filter((p) => Array.isArray(p) && /^\d{4}-\d{2}-\d{2}$/.test(String(p[0])) && Number(p[1]) > 0)
    .map((p) => [String(p[0]).slice(0, 10), Number(p[1])])
    .filter(([day]) => day >= start && day <= night)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const verdict = assessThin(points, night, { market: cur?.price, low: cur?.low });
  if (points.length >= 2 && verdict.thin === true && verdict.canLead !== true) return "thin";
  if (points.length < WATCH_MIN_POINTS || !points.some(([day]) => day === night)) return "short-history";
  if (points.length >= WATCH_STALE_MIN_POINTS && priceSteps(points, night).changes <= WATCH_STALE_MAX_CHANGES) return "stale";
  const base = points.filter(([day]) => day < before).map(([, price]) => price);
  if (base.length < WATCH_OUTLIER_BASE_MIN) return "short-history";
  const mid = median(base);
  const far = (price) => (Math.abs(price - mid) / mid) * 100 > WATCH_OUTLIER_PCT;
  if (far(Number(prev?.price)) || far(Number(cur?.price))) return "outlier";
  return "";
}

function sameSinglePrinting(prev, current) {
  if (prev?.kind === "sealed" || current?.kind === "sealed") return true;
  const a = String(prev?.printing || "");
  const b = String(current?.printing || "");
  return Boolean(a && b && a === b);
}

function lineCrossed(direction, line, oldPrice, newPrice, pctNeed) {
  const lineC = cents(line);
  const oldC = cents(oldPrice);
  const newC = cents(newPrice);
  if (lineC == null || lineC <= 0 || oldC == null || oldC <= 0 || newC == null || newC <= 0) return false;
  if (direction === "up") {
    if (!(oldC < lineC && newC >= lineC)) return false;
  } else if (direction === "down") {
    if (!(oldC > lineC && newC <= lineC)) return false;
  } else return false;
  if (pctNeed != null && pctNeed !== "") {
    const need = Number(pctNeed);
    if (!(need > 0)) return false;
    const pct = ((newPrice - oldPrice) / oldPrice) * 100;
    if (direction === "up" && !(pct >= need)) return false;
    if (direction === "down" && !(pct <= -need)) return false;
  }
  return true;
}

export function watchAlerts({ watchlist, previous, current, heldIds, thinIds, series } = {}) {
  const prevSnap = asSnapshot(previous);
  const curSnap = asSnapshot(current);
  const prevIndex = indexRows(prevSnap.rows);
  const curIndex = indexRows(curSnap.rows);
  const held = idSet(heldIds);
  const thin = idSet(thinIds);
  const alerts = [];
  const skipped = [];

  for (const item of watchlist || []) {
    const productId = item?.productId ?? item?.id;
    const kind = item?.kind === "sealed" || item?.kind === "single" ? item.kind : "";
    const direction = item?.direction === "up" || item?.direction === "down" ? item.direction : "";
    const foundPrev = findRow(prevIndex, productId, kind);
    const foundCur = findRow(curIndex, productId, kind);
    const prev = foundPrev.row;
    const cur = foundCur.row;
    const reasonFor = (reason) => {
      const row = { productId: String(productId ?? ""), reason };
      if (prev && cur) {
        const oldC = Number(prev.price);
        const newC = Number(cur.price);
        row.kind = cur.kind || kind;
        row.direction = direction;
        row.line = Number(item?.line) > 0 ? round2(item.line) : null;
        row.oldPrice = oldC > 0 ? round2(oldC) : null;
        row.newPrice = newC > 0 ? round2(newC) : null;
        row.pct = oldC > 0 && newC > 0 ? round1(((newC - oldC) / oldC) * 100) : null;
        row.date = cur.date || curSnap.date;
        row.fromDate = prev.date || prevSnap.date;
        row.wouldCross = Boolean(direction) && Number(item?.line) > 0 && lineCrossed(direction, item.line, oldC, newC, null);
      }
      skipped.push(row);
    };

    if (!prev || !cur) {
      reasonFor(foundPrev.reason === "ambiguous" || foundCur.reason === "ambiguous" ? "ambiguous" : "missing");
      continue;
    }
    const block = priceBlocked(prev) || priceBlocked(cur);
    if (block) {
      reasonFor(block);
      continue;
    }
    const seriesReason = seriesHold(productId, series, prev, cur);
    if (prev.thin || cur.thin || listed(prev, thin) || listed(cur, thin) || seriesReason === "thin") {
      reasonFor("thin");
      continue;
    }
    if (listed(prev, held) || listed(cur, held)) {
      reasonFor("held");
      continue;
    }
    if (seriesReason) {
      reasonFor(seriesReason);
      continue;
    }
    const source = cur.source || curSnap.source;
    if (!tcgPriceSource(source) || (prev.source && !tcgPriceSource(prev.source))) {
      reasonFor("source");
      continue;
    }
    const oldPrice = Number(prev.price);
    const newPrice = Number(cur.price);
    if (!(oldPrice > 0) || !(newPrice > 0)) {
      reasonFor("missing");
      continue;
    }
    if (!sameSinglePrinting(prev, cur)) {
      reasonFor("printing");
      continue;
    }
    if (!direction || !(Number(item?.line) > 0)) {
      reasonFor("bad-line");
      continue;
    }
    const hasPct = item.pct != null && item.pct !== "";
    if (hasPct && !(Number(item.pct) > 0)) {
      reasonFor("bad-line");
      continue;
    }
    if (!lineCrossed(direction, item.line, oldPrice, newPrice, hasPct ? item.pct : null)) {
      const pct = ((newPrice - oldPrice) / oldPrice) * 100;
      const crossedLine = direction === "up"
        ? cents(oldPrice) < cents(item.line) && cents(newPrice) >= cents(item.line)
        : cents(oldPrice) > cents(item.line) && cents(newPrice) <= cents(item.line);
      const pctMiss = hasPct && crossedLine && (
        (direction === "up" && pct < Number(item.pct))
        || (direction === "down" && pct > -Number(item.pct))
      );
      reasonFor(pctMiss ? "pct" : "same-side");
      continue;
    }
    const date = cur.date || curSnap.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      reasonFor("missing");
      continue;
    }
    const alert = {
      productId: String(productId),
      name: String(item?.name || cur.name || prev.name || ""),
      kind: cur.kind || kind,
      direction,
      line: round2(item.line),
      oldPrice: round2(oldPrice),
      newPrice: round2(newPrice),
      pct: round1(((newPrice - oldPrice) / oldPrice) * 100),
      date,
      fromDate: prev.date || prevSnap.date,
      source,
    };
    if (alert.kind === "single" && cur.printing) alert.printing = cur.printing;
    alerts.push(alert);
  }
  return { alerts, skipped };
}

export function digestVariant(id) {
  const text = String(id || "");
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash + text.charCodeAt(i)) % 3;
  return hash;
}

export function spokenDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!match) return "";
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return "";
  return `${Number(match[3])} ${month} ${match[1]}`;
}

function money(n) {
  return `$${Number(n).toFixed(2)}`;
}

function percentText(n) {
  const rounded = round1(Math.abs(Number(n)));
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function watchSentence(alert, variant = digestVariant(alert?.productId)) {
  const name = String(alert?.name || "This item");
  const dir = alert?.direction === "down" ? "down" : "up";
  const from = spokenDate(alert?.fromDate);
  const when = spokenDate(alert?.date);
  const oldM = money(alert?.oldPrice);
  const newM = money(alert?.newPrice);
  const line = money(alert?.line);
  const pct = percentText(alert?.pct);
  const source = String(alert?.source || "");
  const dates = from && when ? ` on ${from} to ${when}` : when ? ` on ${when}` : "";
  if (variant === 1) {
    const lead = when ? `On ${when}, ` : "";
    const was = from ? ` on ${from}` : "";
    return `${lead}${name} is ${newM}. It was ${oldM}${was}. The move is ${pct} percent ${dir}, past your line of ${line}. Source: ${source}.`;
  }
  if (variant === 2) {
    return `${name} went from ${oldM} to ${newM}, ${pct} percent ${dir}${when ? `, on ${when}` : ""}. Your line is ${line}. Source: ${source}.`;
  }
  return `${name} moved from ${oldM} to ${newM}${dates}. That is ${pct} percent ${dir}. Your line is ${line}. Source: ${source}.`;
}

function sentenceBlocked(sentence) {
  if (CONDITION.test(sentence) || URGENCY.test(sentence) || /[\u2013\u2014]/.test(sentence)) return true;
  return flagLine(sentence, { house: true }).length > 0;
}

export function watchDigest(alerts) {
  const list = Array.isArray(alerts) ? alerts : [];
  const flags = [];
  if (!list.length) {
    const text = `Nothing you watch crossed a line.\n${TAKE_LINE}\nYou're all caught up.`;
    return { text, flags: flagLine(text, { house: true }) };
  }
  const lines = [];
  const shown = list.slice(0, 6);
  let blocked = 0;
  for (const alert of shown) {
    const sentence = watchSentence(alert);
    const copyFlags = flagLine(sentence, { house: true });
    if (sentenceBlocked(sentence)) {
      blocked += 1;
      flags.push(...(copyFlags.length ? copyFlags : [{
        line: sentence,
        rule: "digest",
        phrase: "",
        reason: "The line was left out of the digest.",
      }]));
      continue;
    }
    lines.push(sentence);
  }
  const rest = list.length - shown.length;
  if (rest > 0) lines.push(`${rest} more crossed a line. The report lists each one.`);
  if (blocked > 0) lines.push(`${blocked} lines stayed out of this digest.`);
  lines.push(TAKE_LINE);
  lines.push("You're all caught up.");
  return { text: lines.join("\n"), flags };
}

export function deliverWatchAlerts(alerts, enabled) {
  if (enabled !== true) return [];
  return (alerts || []).map((row) => ({ ...row }));
}
