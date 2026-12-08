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
  season: "prices",
  "year-range": "prices",
  listings: "liquidity",
  "listings-vs-price": "liquidity",
  breadth: "demand",
  set: "demand",
  climb: "demand",
  grading: "grading",
};

// Deep rows whose headline states a dated price move, a price band, or a card's place in its own range.
// bigyear, chase, set, tiers, irlife, era: a percent or a from-to over a dated span.
// recovery, slump: a fall from a high, or a climb back.
// card, steady: tonight's price against that card's own range.
export const PRICE_DEEP = ["bigyear", "chase", "set", "tiers", "irlife", "recovery", "slump", "card", "steady", "era"];

// Left out on purpose. Each one is not a lead type.
// pokemon, quiet-high, rotation, prerelease: facts, quiet patterns, rotation, or a release note.
// printings, samelabel: a price list with no dated move.
// rating: a card against similar cards, not a dated move.
// sealedrating, singlesvssealed, sealedgap: a multiple of sealed and chase, not one of the five gates.
// market: a count of cards up and down, but the receipt is not the demand bucket shape, so it is not forced into demand.
export const UNMAPPED_DEEP = ["pokemon", "quiet-high", "rotation", "prerelease", "printings", "samelabel", "rating", "sealedrating", "singlesvssealed", "sealedgap", "market"];

// Kinds that stay in their own view. Rip, learning, and pack destruction are other lanes.
export const UNMAPPED_KINDS = ["newsline", "rotation", "release", "pokemon", "rip", "learning", "sealedchase", "rarity-band", "artist-band", "release-cycle", "pattern-forming", "pattern-ending", "past-cases"];

const PRICE_DEEP_SET = new Set(PRICE_DEEP);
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
    if (UNMAPPED_DEEP_SET.has(deep)) return { type: "", where: "deep-unmapped" };
    return { type: "", where: "unknown" };
  }
  if (BY_KIND[kind]) return { type: BY_KIND[kind], where: "kind" };
  if (UNMAPPED_KIND_SET.has(kind)) return { type: "", where: "unmapped" };
  return { type: "", where: "unknown" };
}
