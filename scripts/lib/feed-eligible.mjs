// Lead gates for Markets, Liquidity, Demand and Grading.
// The numbers live in catchem-data-private (config/feed-eligibility.json).
// This file never stores them. A missing or invalid file falls back to
// the last known good floors (lib/last-good.mjs) with a loud warning, so
// one bad night in the private repo cannot silently take Markets,
// Liquidity and Demand out of the lead. Only when no good copy exists
// anywhere does this return null and those types have no lead
// candidates. Prices do not read this file.
// The grading floors are read on their own: a file written before the
// grading gate existed still validates for the other three, and grading
// simply has no lead candidates until its floors are on file.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readTypeOf } from "./read-type.mjs";
import { recallLastGood, rememberLastGood } from "./last-good.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function positive(value) {
  const n = Number(value);
  return n > 0 ? n : null;
}

export function validEligibility(cfg) {
  const minPriced = positive(cfg?.markets?.minPriced);
  const minStartCount = positive(cfg?.liquidity?.minStartCount);
  const demandPriced = positive(cfg?.demand?.minPriced);
  if (minPriced == null || minStartCount == null || demandPriced == null) return null;
  const gradedComps = positive(cfg?.grading?.minGradedCompsPerGrade);
  const rawComps = positive(cfg?.grading?.minRawSoldComps);
  const popTotal = positive(cfg?.grading?.minPopTotal);
  const grading = gradedComps != null && rawComps != null && popTotal != null
    ? { minGradedCompsPerGrade: gradedComps, minRawSoldComps: rawComps, minPopTotal: popTotal }
    : null;
  return {
    markets: { minPriced },
    liquidity: { minStartCount },
    demand: { minPriced: demandPriced },
    grading,
  };
}

let lastGoodEligibility = null;

export function clearEligibilityLastGood() {
  lastGoodEligibility = null;
}

export async function loadEligibility(root = ROOT) {
  const candidates = [
    process.env.FEED_ELIGIBILITY_FILE,
    join(root, "..", "catchem-data-private", "config", "feed-eligibility.json"),
  ].filter(Boolean);
  let cfg = null;
  for (const path of candidates) {
    try {
      cfg = validEligibility(JSON.parse(await readFile(path, "utf8")));
      if (cfg) break;
    } catch { /* next place */ }
  }
  if (!cfg) {
    const token = process.env.PRIVATE_DATA_TOKEN || "";
    if (token) {
      try {
        const res = await fetch("https://api.github.com/repos/Tbaker-maker/catchem-data-private/contents/config/feed-eligibility.json", {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw", "User-Agent": "catchem-feed-eligible" },
          signal: AbortSignal.timeout(20000),
        });
        if (res.ok) cfg = validEligibility(await res.json());
      } catch { /* fall through to the last good copy */ }
    }
  }
  if (cfg) {
    lastGoodEligibility = cfg;
    await rememberLastGood(root, "feed-eligibility", cfg);
    return cfg;
  }
  const fallback = lastGoodEligibility || (await recallLastGood(root, "feed-eligibility", validEligibility));
  if (fallback) {
    console.error("WARNING: feed eligibility config not loaded (missing or invalid in catchem-data-private). Using the last known good floors, so Markets, Liquidity and Demand keep their lead candidates tonight.");
    return fallback;
  }
  console.error("WARNING: feed eligibility config not loaded and no last known good copy is on file. Markets, Liquidity and Demand have no lead candidates tonight.");
  return null;
}

function bucketsSum(receipt) {
  const keys = ["up", "down", "flat", "mid", "unread"];
  if (!receipt || keys.some((key) => typeof receipt[key] !== "number")) return false;
  const priced = Number(receipt.priced);
  if (!Number.isFinite(priced)) return false;
  const sum = keys.reduce((total, key) => total + receipt[key], 0);
  return sum === priced;
}

export function marketsEligible(row, floors, meterPublished) {
  if (!floors || meterPublished !== true) return false;
  const kind = String(row?.kind || row?.readKind || "");
  if (kind === "mktmove") {
    const rec = row?.receipt || {};
    const from = Number(rec.marketFrom ?? rec.from);
    const to = Number(rec.marketTo ?? rec.to);
    return from > 0 && to > 0 && !!row?.asOf;
  }
  const rec = row?.receipt || {};
  const priced = Number(rec.priced);
  const moved = Number(rec.n);
  const start = row?.startDate || rec.start;
  const end = row?.endDate || rec.end;
  return priced >= floors.markets.minPriced && Number.isFinite(moved) && !!start && !!end;
}

export function liquidityEligible(row, floors) {
  if (!floors) return false;
  const rec = row?.receipt || {};
  if (!Number.isInteger(rec.n) || !Number.isInteger(rec.prev)) return false;
  if (!rec.date || !rec.prevDate) return false;
  if (row?.asOf && rec.date !== row.asOf) return false;
  return rec.prev >= floors.liquidity.minStartCount && rec.n >= floors.liquidity.minStartCount;
}

export function demandEligible(row, floors) {
  if (!floors) return false;
  const rec = row?.receipt || {};
  const priced = Number(rec.priced);
  if (!(priced >= floors.demand.minPriced)) return false;
  return bucketsSum(rec);
}

// A grading read leads only when the counts on the read itself clear the
// private floors: enough kept sold comps in each grade line and in the raw
// line, and a population at or past the floor. The generator already holds
// every grading read to the derive bars; this gate is the lead-side check
// of the same numbers, read off the row, never recomputed.
export function gradingEligible(row, floors) {
  const gate = floors?.grading;
  if (!gate) return false;
  const g = row?.grading;
  if (!g || typeof g !== "object") return false;
  if (!(Number(g.psa9N) >= gate.minGradedCompsPerGrade)) return false;
  if (!(Number(g.psa10N) >= gate.minGradedCompsPerGrade)) return false;
  if (!(Number(g.rawN) >= gate.minRawSoldComps)) return false;
  if (!(Number(g.pop) >= gate.minPopTotal)) return false;
  return true;
}

// Prices are decided by the caller (interestScore).
export function nonPriceEligible(row, floors, meterPublished) {
  const type = readTypeOf(row);
  if (type === "markets") return marketsEligible(row, floors, meterPublished);
  if (type === "liquidity") return liquidityEligible(row, floors);
  if (type === "demand") return demandEligible(row, floors);
  if (type === "grading") return gradingEligible(row, floors);
  return false;
}
