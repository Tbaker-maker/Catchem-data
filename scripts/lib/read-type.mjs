// One read, one type. `kind` stays as it is. This table does not invent a sixth type.
// A kind or deep subtype that is not listed has no readType and stays out of the lead.

export const READ_TYPES = ["markets", "prices", "liquidity", "demand", "grading"];

const BY_KIND = {
  mktmove: "markets",
  setheat: "markets",
  turned: "prices",
  plain: "prices",
  single: "prices",
  sealed: "prices",
  streak: "prices",
  mixed: "prices",
  high: "prices",
  backto: "prices",
  "year-ago": "prices",
  // Long-history kinds the board mixes in (history-reads.mjs): "low" is the
  // lowest price since a dated day, the mirror of "high"; "year" is a from-to
  // over a year, like "year-ago". The year-up cap still applies by content.
  low: "prices",
  year: "prices",
  season: "prices",
  "year-range": "prices",
  sealedchase: "prices",
  // PkmnPrices fact reads carry their pathway id as the kind. Each is typed
  // by the number it states: a sold or regional price set against another
  // price is prices, the pace of sales is demand, sell-through (sold set
  // against listings counted) is liquidity, and the population, gem rate
  // and graded spread facts are grading.
  "sold-gap": "prices",
  "sold-trend": "prices",
  "msrp-sold": "prices",
  "eu-gap": "prices",
  "jp-en": "prices",
  range52: "prices",
  listings: "liquidity",
  "listings-vs-price": "liquidity",
  "sell-through": "liquidity",
  breadth: "demand",
  set: "demand",
  climb: "demand",
  "sold-pace": "demand",
  grading: "grading",
  "pop-growth": "grading",
  "gem-rate": "grading",
  "low-pop": "grading",
  "graded-spread": "grading",
};

// Deep rows whose headline states a dated price move, a price band, or a card's place in its own range.
// bigyear, chase, set, tiers, irlife, era: a percent or a from-to over a dated span.
// recovery, slump: a fall from a high, or a climb back.
// card, steady: tonight's price against that card's own range.
// quiet-climber: a climb in small steps, a from-to over 13 weeks.
// anniversary: a set's chase basket, a percent since a dated day.
export const PRICE_DEEP = ["bigyear", "chase", "set", "tiers", "irlife", "recovery", "slump", "card", "steady", "era", "quiet-climber", "anniversary"];

// Left out on purpose. Each one is not a lead type.
// pokemon, quiet-high, rotation, prerelease: facts, quiet patterns, rotation, or a release note.
// printings, samelabel: a price list with no dated move.
// rating: a card against similar cards, not a dated move.
// sealedrating, singlesvssealed, sealedgap: a multiple of sealed and chase, not one of the five gates.
// market is typed demand below: the type only names the lane, and the demand
// eligibility gate (bucket counts that add up) still decides each row.
export const UNMAPPED_DEEP = ["pokemon", "quiet-high", "rotation", "prerelease", "printings", "samelabel", "rating", "sealedrating", "singlesvssealed", "sealedgap"];

// Deep rows that count a market breadth bucket: demand, when the gate passes.
export const DEMAND_DEEP = ["market"];

// Kinds that stay in their own view. Rip, learning, and pack destruction are other lanes.
export const UNMAPPED_KINDS = ["newsline", "rotation", "release", "pokemon", "rip", "learning", "rarity-band", "artist-band", "release-cycle", "pattern-forming", "pattern-ending", "past-cases"];

const PRICE_DEEP_SET = new Set(PRICE_DEEP);
const DEMAND_DEEP_SET = new Set(DEMAND_DEEP);
const UNMAPPED_DEEP_SET = new Set(UNMAPPED_DEEP);
const UNMAPPED_KIND_SET = new Set(UNMAPPED_KINDS);

export function readTypeOf(row) {
  const placed = classifyRead(row);
  return placed.type || "";
}

// type is one of the five, or "". where is kind, deep, unmapped, deep-unmapped, or unknown.
export function classifyRead(row) {
  const kind = String(row?.kind || row?.readKind || "");
  const deep = String(row?.deep || "");
  if (kind === "deep" || row?.readKind === "deep") {
    if (PRICE_DEEP_SET.has(deep)) return { type: "prices", where: "deep" };
    if (DEMAND_DEEP_SET.has(deep)) return { type: "demand", where: "deep" };
    if (UNMAPPED_DEEP_SET.has(deep)) return { type: "", where: "deep-unmapped" };
    return { type: "", where: "unknown" };
  }
  if (BY_KIND[kind]) return { type: BY_KIND[kind], where: "kind" };
  if (UNMAPPED_KIND_SET.has(kind)) return { type: "", where: "unmapped" };
  return { type: "", where: "unknown" };
}
