// Grading reads: the fifth read kind, public since Tyler's Dec 9, 2026 call.
//
// Built only from the published market-depth files (research/assets/public/
// market-depth), which already carry eBay sold medians for raw copies and per
// grade, plus population and gem rate from PSA, BGS, CGC and SGC reports.
// Every figure in those files carries its own date, and every figure a
// grading read shows is one of them, with its date in the copy.
//
// A card gets a grading read only when all of this is on file:
//   - a raw sold median: at least MIN_SOLD kept comps, latest comp no older
//     than STALE_SOLD_DAYS before the market-depth day;
//   - a PSA 9 line and a PSA 10 line: at least MIN_GRADED kept comps each,
//     latest comp inside the same 90 day sold window the file was built on;
//   - a population report: a total, a gem rate, and a pop date.
// A card missing any piece gets no grading read. Nothing is filled in.
//
// Break even is the raw sold median plus the PSA Value tier fee, $39.99,
// before shipping and selling fees. The read teaches the numbers: what raw
// sold for, what each grade sold for, how many copies are graded, how many
// of them gemmed, and where the fee line sits. It never says grade or do
// not grade.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { MIN_GRADED, MIN_SOLD, POP_SOURCE, SOURCE, SOLD_WINDOW_DAYS, STALE_SOLD_DAYS } from "./ppp-derive.mjs";
import { money } from "./public-bundle.mjs";

export const PSA_VALUE_FEE = 39.99;
export const GRADING_READ_MAX = 30;

const DAY = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (n) => Math.round(n * 100) / 100;
const int = (n) => Number(n).toLocaleString("en-US");

function daysBetween(from, to) {
  const a = Date.parse(`${String(from || "").slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(to || "").slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / DAY);
}

function gradeLine(graded, label) {
  for (const row of graded || []) {
    if (row && row.label === label) return row;
  }
  return null;
}

// One card plus its market-depth entry -> a grading read row, or null when
// any required figure is missing, thin, or stale. depthAsOf is the day the
// market-depth file was built; every freshness check runs against it, and
// the board day (asOf) is stamped on the row.
export function gradingRowFor(item, depth, { asOf = "", depthAsOf = "" } = {}) {
  if (!item || item.kind !== "single" || !depth) return null;
  const day = ISO.test(String(depthAsOf || "")) ? String(depthAsOf) : String(asOf || "");
  if (!ISO.test(day)) return null;

  const sold = depth.sold;
  if (!sold || !(Number(sold.median) > 0)) return null;
  if (!(Number(sold.n) >= MIN_SOLD)) return null;
  if (!ISO.test(String(sold.first || "")) || !ISO.test(String(sold.last || ""))) return null;
  const rawAge = daysBetween(sold.last, day);
  if (rawAge == null || rawAge < 0 || rawAge > STALE_SOLD_DAYS) return null;

  const psa9 = gradeLine(depth.graded, "PSA 9");
  const psa10 = gradeLine(depth.graded, "PSA 10");
  for (const line of [psa9, psa10]) {
    if (!line || !(Number(line.median) > 0)) return null;
    if (!(Number(line.n) >= MIN_GRADED)) return null;
    if (!ISO.test(String(line.last || ""))) return null;
    const age = daysBetween(line.last, day);
    if (age == null || age < 0 || age > SOLD_WINDOW_DAYS) return null;
  }

  const pop = depth.pop;
  if (!pop || !(Number(pop.total) > 0)) return null;
  if (pop.gemRate == null || !Number.isFinite(Number(pop.gemRate))) return null;
  if (!ISO.test(String(pop.asOf || ""))) return null;

  const raw = r2(Number(sold.median));
  const nine = r2(Number(psa9.median));
  const ten = r2(Number(psa10.median));
  const breakEven = r2(raw + PSA_VALUE_FEE);
  const gap9 = r2(nine - breakEven);
  const gap10 = r2(ten - breakEven);
  const gapLine = (label, gap) => {
    if (gap > 0) return `The ${label} median sits ${money(gap)} above that break even.`;
    if (gap < 0) return `The ${label} median sits ${money(-gap)} below that break even.`;
    return `The ${label} median sits right on that break even.`;
  };

  const name = String(item.name || "").trim();
  if (!name) return null;
  const grading = {
    raw,
    psa9: nine,
    psa10: ten,
    gemRate: Number(pop.gemRate),
    pop: Number(pop.total),
    fee: PSA_VALUE_FEE,
    breakEven,
    source: `${SOURCE}, ${SOLD_WINDOW_DAYS} day window. Pop: ${POP_SOURCE}.`,
    rawN: Number(sold.n),
    psa9N: Number(psa9.n),
    psa10N: Number(psa10.n),
    rawFirst: String(sold.first),
    rawLast: String(sold.last),
    psa9Last: String(psa9.last),
    psa10Last: String(psa10.last),
    popAsOf: String(pop.asOf),
  };
  return {
    id: `grading-${item.id}`,
    sku: item.id,
    board: "v3",
    kind: "grading",
    readKind: "grading",
    family: "grading",
    name,
    set: item.set || "",
    setSlug: item.setSlug || "",
    href: item.href || `/c/${item.id}`,
    image: item.image || "",
    asOf: String(asOf || day),
    headline: `${name}: raw ${money(raw)}, PSA 9 ${money(nine)}, PSA 10 ${money(ten)} in eBay sold comps`,
    path: `Raw copies, PSA 9 copies and PSA 10 copies of ${name}, each at its median eBay sold price, next to the PSA Value fee and the population on file.`,
    lines: [
      `Raw: median ${money(raw)} across ${int(Number(sold.n))} eBay sold comps, first ${sold.first}, last ${sold.last}.`,
      `PSA 9: median ${money(nine)} across ${int(Number(psa9.n))} eBay sold comps, last ${psa9.last}.`,
      `PSA 10: median ${money(ten)} across ${int(Number(psa10.n))} eBay sold comps, last ${psa10.last}.`,
      `PSA Value grading fee is ${money(PSA_VALUE_FEE)}. Raw plus the fee is ${money(breakEven)}, the break even before shipping and selling fees.`,
      `${gapLine("PSA 10", gap10)} ${gapLine("PSA 9", gap9)}`,
      `Population: ${int(Number(pop.total))} copies graded, ${int(Number(pop.gems) || 0)} of them grade 10, a gem rate of ${Number(pop.gemRate)}%. Pop dated ${pop.asOf}.`,
    ],
    why: "The gap between the raw sold price and each grade sold price, set next to the grading fee, is the whole grading question in numbers.",
    whyItMatters: "The gap between the raw sold price and each grade sold price, set next to the grading fee, is the whole grading question in numbers.",
    source: `${SOURCE}. Pop: ${POP_SOURCE}.`,
    grading,
    sold: { n: Number(sold.n), median: raw, first: String(sold.first), last: String(sold.last) },
  };
}

// The published market-depth files -> a Map of product id to depth entry,
// plus the day the files were built. A missing folder reads as empty.
export async function loadMarketDepth(root) {
  const dir = join(root, "research/assets/public/market-depth");
  let meta = null;
  try { meta = JSON.parse(await readFile(join(dir, "meta.json"), "utf8")); } catch { meta = null; }
  const depthAsOf = String(meta?.asOf || "");
  const byId = new Map();
  let files = [];
  try { files = (await readdir(dir)).filter((f) => /^\d\d\.json$/.test(f)).sort(); } catch { files = []; }
  for (const f of files) {
    let doc = null;
    try { doc = JSON.parse(await readFile(join(dir, f), "utf8")); } catch { continue; }
    for (const [id, item] of Object.entries(doc?.items || {})) {
      if (item && typeof item === "object") byId.set(id, item);
    }
  }
  return { byId, depthAsOf };
}

// Tonight's grading reads: the strongest populations first, so a capped
// board still carries the cards the most collectors hold graded copies of.
// items is the build-feed catalogue list (id, name, set, kind, href, image).
export async function collectGradingReads({ root, asOf = "", items = [], max = GRADING_READ_MAX } = {}) {
  const { byId, depthAsOf } = await loadMarketDepth(root);
  const rows = [];
  for (const item of items || []) {
    const row = gradingRowFor(item, byId.get(item?.id), { asOf, depthAsOf });
    if (row) rows.push(row);
  }
  rows.sort((a, b) => (b.grading.pop - a.grading.pop) || a.name.localeCompare(b.name));
  const reads = rows.slice(0, Math.max(0, max));
  return {
    reads,
    summary: { depthItems: byId.size, depthAsOf, eligible: rows.length, published: reads.length },
  };
}
