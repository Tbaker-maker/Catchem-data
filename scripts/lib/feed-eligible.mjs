// Lead gates for Markets, Liquidity and Demand.
// The numbers live in catchem-data-private (config/feed-eligibility.json).
// This file never stores them. A missing or invalid file returns null.
// Those three types then have no lead candidates. Prices do not read this file.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readTypeOf } from "./read-type.mjs";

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
  return {
    markets: { minPriced },
    liquidity: { minStartCount },
    demand: { minPriced: demandPriced },
  };
}

export async function loadEligibility(root = ROOT) {
  const candidates = [
    process.env.FEED_ELIGIBILITY_FILE,
    join(root, "..", "catchem-data-private", "config", "feed-eligibility.json"),
  ].filter(Boolean);
  for (const path of candidates) {
    try {
      const cfg = validEligibility(JSON.parse(await readFile(path, "utf8")));
      if (cfg) return cfg;
    } catch { /* next place */ }
  }
  const token = process.env.PRIVATE_DATA_TOKEN || "";
  if (!token) return null;
  try {
    const res = await fetch("https://api.github.com/repos/Tbaker-maker/catchem-data-private/contents/config/feed-eligibility.json", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw", "User-Agent": "catchem-feed-eligible" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    return validEligibility(await res.json());
  } catch {
    return null;
  }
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

// Prices are decided by the caller (interestScore). Grading has no gate yet, so it stays out.
export function nonPriceEligible(row, floors, meterPublished) {
  const type = readTypeOf(row);
  if (type === "markets") return marketsEligible(row, floors, meterPublished);
  if (type === "liquidity") return liquidityEligible(row, floors);
  if (type === "demand") return demandEligible(row, floors);
  return false;
}
