// The numbers join (Tyler's rule, Dec 9, 2026): wherever a read shows a
// price and a % change, the same item's supply (listings counted, dated)
// and its sold listings (real eBay sold, labelled sold with a date) ride
// with it. The data already exists in the pipeline — market-depth sold
// entries (the files the grading reads are built from) and the
// listing-counts index — but the headline generators never joined it: the
// substance pass wired sold only into layered deep singles, and listings
// facts only into sealed reads, so most headline reads shipped with
// neither number beside their price.
//
// This pass runs at the board's exits, immediately before the substance
// pass, over every read that names one product (a tcgcsv sku or a /c//p/
// href). It stamps structured fields only, in the shapes the board
// already publishes:
//   row.sold = { n, median, first, last }        (the deep reads' shape)
//   row.thin = { ...prior, listingsCounted, listingsDate, priceDate }
//             (the sealed reads' supply stamp from attachListingsFacts)
// The substance pass then reads both into its numbers lines, so a layered
// read's prose and its structured fields agree, and an unlayered read
// still carries the numbers for its page to show.
//
// Gates are the pipeline's own, never new ones: sold needs at least
// MIN_SOLD comps and a last sale within STALE_SOLD_DAYS of the read's day
// (ppp-derive, the gates PR #705 used for the deep singles' sold line);
// a listings count is stamped only when its date is within
// LISTINGS_MAX_AGE_DAYS of the read's day (the per-item listings route's
// bound in item-substance.mjs), and the stamp always carries its date,
// so a stale count never sits beside a fresh price looking current.
// Existing fields are never overwritten: a generator's own sold entry
// and a sealed read's listings fact win. Sealed sold stays absent: the
// depth source returns no sealed comps at all (soldSealed is 0 in the
// published meta), so sealed reads gain supply only, never a sold line
// the data cannot back.

import { MIN_SOLD, STALE_SOLD_DAYS } from "./ppp-derive.mjs";

export const LISTINGS_MAX_AGE_DAYS = 31;

const DAY = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const daySpan = (from, to) => {
  const a = Date.parse(String(from || ""));
  const b = Date.parse(String(to || ""));
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / DAY) : null;
};

// The one product a read is about, or "" when the read names none (set
// roundups, news, market reads keep no per-item numbers).
export function numbersItemId(row) {
  const sku = String(row?.sku || "");
  if (/^tcgcsv-\d+$/.test(sku)) return sku;
  const m = String(row?.href || "").match(/^\/(?:c|p)\/(tcgcsv-\d+)$/);
  return m ? m[1] : "";
}

// A market-depth entry's sold block under the reads' gates, in the
// board's published read shape. Null when the entry cannot carry a sold
// line: no sold block, a non-positive median, fewer than MIN_SOLD comps,
// or a last sale outside STALE_SOLD_DAYS of the read's day.
export function readSold(depth, asOf) {
  const sold = depth?.sold;
  if (!sold || typeof sold !== "object") return null;
  const median = num(sold.median);
  const n = num(sold.n);
  const first = String(sold.first || "").slice(0, 10);
  const last = String(sold.last || "").slice(0, 10);
  if (!(median > 0) || n == null || n < MIN_SOLD || !ISO.test(last)) return null;
  const age = daySpan(last, String(asOf || "").slice(0, 10));
  if (age == null || age < 0 || age > STALE_SOLD_DAYS) return null;
  return { n, median, first: ISO.test(first) ? first : last, last };
}

// A listing-counts index hit under the freshness bound, or null. The
// index loader already drops rows without a count; the date must parse
// and sit within LISTINGS_MAX_AGE_DAYS of the given day.
export function freshListing(hit, asOf) {
  if (!hit || typeof hit !== "object") return null;
  const n = num(hit.n);
  const date = String(hit.date || "").slice(0, 10);
  if (n == null || !ISO.test(date)) return null;
  const age = daySpan(date, String(asOf || "").slice(0, 10));
  if (age == null || age < 0 || age > LISTINGS_MAX_AGE_DAYS) return null;
  return { n, date };
}

// Stamp one read in place. Returns the read.
export function stampReadNumbers(row, { depthById = null, listingIndex = null, asOf = "" } = {}) {
  if (!row || typeof row !== "object") return row;
  const id = numbersItemId(row);
  if (!id) return row;
  const day = String(row.asOf || asOf || "").slice(0, 10);

  if (!row.sold && depthById) {
    const sold = readSold(depthById.get(id), day);
    if (sold) row.sold = sold;
  }

  // A listings read IS the count (its receipt carries it); a boolean thin
  // is the watch engine's thin flag, not a facts object, and is left alone.
  const kind = String(row.readKind || row.kind || "");
  if (kind !== "listings" && listingIndex && typeof row.thin !== "boolean") {
    const prior = row.thin && typeof row.thin === "object" ? row.thin : null;
    if (!(prior && num(prior.listingsCounted) != null)) {
      const listing = freshListing(listingIndex.get(id), day);
      if (listing) {
        const priceDate = String(row.receipt?.to || row.endDate || day || "").slice(0, 10);
        row.thin = {
          ...(prior || {}),
          listingsCounted: listing.n,
          listingsDate: listing.date,
          ...(ISO.test(priceDate) ? { priceDate } : {}),
          ...(String(row.href || "").startsWith("/p/") || row.productKind === "sealed" ? { sealed: true } : {}),
        };
      }
    }
  }
  return row;
}

// Stamp every read. depthById is the market-depth byId map (loadSoldMap's
// shape: a Map or null); listingIndex is loadListingIndex's map.
export function addNumbersAll(rows, opts = {}) {
  for (const row of rows || []) stampReadNumbers(row, opts);
  return rows;
}
