// The numbers join (read-numbers.mjs + the Feed card stamp): Tyler's rule
// that wherever price and % change are shown, supply (listings counted,
// dated) and sold listings (real eBay sold, labelled sold with a date)
// ride with them. The join must stamp the pipeline's own shapes under
// the pipeline's own gates (sold: 5+ comps, last sale within 45 days;
// listings: count dated within 31 days), never overwrite a generator's
// own numbers, never touch a boolean thin flag or a non-product read,
// and leave sealed reads and cards without sold (the depth source has
// no sealed comps). A deep read stamped by the join must then gain both
// sentences in its substance numbers line.
import { addNumbersAll, freshListing, numbersItemId, readSold, stampReadNumbers } from "../lib/read-numbers.mjs";
import { addSubstanceAll } from "../lib/read-substance.mjs";
import { stampCardNumbers } from "../lib/feed-catalogue.mjs";

const clone = (o) => JSON.parse(JSON.stringify(o));

const AS_OF = "2026-12-10";
const DEPTH = new Map([
  ["tcgcsv-101", { sold: { n: 18, median: 7.1, p25: 6.5, p75: 7.9, first: "2026-11-12", last: "2026-12-08" } }],
  ["tcgcsv-102", { sold: { n: 3, median: 50, first: "2026-12-01", last: "2026-12-08" } }],
  ["tcgcsv-103", { sold: { n: 12, median: 50, first: "2026-08-01", last: "2026-09-01" } }],
  ["tcgcsv-104", { sold: null, graded: [] }],
]);
const LISTINGS = new Map([
  ["tcgcsv-101", { n: 56, date: "2026-12-09" }],
  ["tcgcsv-102", { n: 9, date: "2026-10-01" }],
  ["tcgcsv-103", { n: 9, date: "2026-12-20" }],
  ["tcgcsv-104", { n: 84, date: "2026-12-08" }],
]);
const OPTS = { depthById: DEPTH, listingIndex: LISTINGS, asOf: AS_OF };

const PLAIN = {
  id: "plain-tcgcsv-101", kind: "plain", readKind: "plain",
  name: "Fixture ex (Fixture Set) 1/100",
  headline: "Fixture ex up 12% this week to $7.10.",
  path: "Fixture ex up 12% this week to $7.10.",
  price: 7.1, changePct: 12, asOf: AS_OF,
  sku: "tcgcsv-101", href: "/c/tcgcsv-101",
};

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };
  // ── the gates, unit level ──
  t("sold gate: a fresh, deep-enough block passes in the read shape",
    JSON.stringify(readSold(DEPTH.get("tcgcsv-101"), AS_OF)) === JSON.stringify({ n: 18, median: 7.1, first: "2026-11-12", last: "2026-12-08" }));
  t("sold gate: fewer than 5 comps is not a sold line", readSold(DEPTH.get("tcgcsv-102"), AS_OF) === null);
  t("sold gate: a last sale older than 45 days is not a sold line", readSold(DEPTH.get("tcgcsv-103"), AS_OF) === null);
  t("sold gate: no sold block is no sold line", readSold(DEPTH.get("tcgcsv-104"), AS_OF) === null && readSold(null, AS_OF) === null);
  t("listings gate: a count dated within 31 days passes",
    JSON.stringify(freshListing(LISTINGS.get("tcgcsv-101"), AS_OF)) === JSON.stringify({ n: 56, date: "2026-12-09" }));
  t("listings gate: a count older than 31 days is not stamped", freshListing(LISTINGS.get("tcgcsv-102"), AS_OF) === null);
  t("listings gate: a future-dated count is not stamped", freshListing(LISTINGS.get("tcgcsv-103"), AS_OF) === null);

  // ── the read stamp ──
  const stamped = stampReadNumbers(clone(PLAIN), OPTS);
  t("read: a headline single gains sold in the published shape",
    stamped.sold?.n === 18 && stamped.sold?.median === 7.1 && stamped.sold?.last === "2026-12-08");
  t("read: a headline single gains supply with its date",
    stamped.thin?.listingsCounted === 56 && stamped.thin?.listingsDate === "2026-12-09");
  t("read: the stamp carries no banned or disclaimer copy",
    !/A listing is not a sale|not advice/i.test(JSON.stringify(stamped)));

  const thinSold = stampReadNumbers({ ...clone(PLAIN), sku: "tcgcsv-102", href: "/c/tcgcsv-102" }, OPTS);
  t("read: under-gate sold and stale supply both stay off", !thinSold.sold && thinSold.thin?.listingsCounted == null);

  const own = { ...clone(PLAIN), sold: { n: 7, median: 9.99, first: "2026-12-01", last: "2026-12-09" }, thin: { listingsCounted: 12, listingsDate: "2026-12-05" } };
  const kept = stampReadNumbers(clone(own), OPTS);
  t("read: a generator's own sold and supply are never overwritten",
    kept.sold.median === 9.99 && kept.thin.listingsCounted === 12 && kept.thin.listingsDate === "2026-12-05");

  const boolThin = stampReadNumbers({ ...clone(PLAIN), thin: true }, OPTS);
  t("read: a boolean thin flag is left exactly as it was", boolThin.thin === true && boolThin.sold?.n === 18);

  const listingsRead = stampReadNumbers({ ...clone(PLAIN), kind: "listings", readKind: "listings" }, OPTS);
  t("read: a listings read keeps its own receipt count, no second stamp", listingsRead.thin?.listingsCounted == null);

  const market = stampReadNumbers({ id: "mkt-1", kind: "news", headline: "The market moved.", asOf: AS_OF }, OPTS);
  t("read: a read naming no product is untouched", !market.sold && market.thin == null);
  t("id: sku wins, then a /c/ or /p/ href, else nothing",
    numbersItemId(PLAIN) === "tcgcsv-101" && numbersItemId({ href: "/p/tcgcsv-104" }) === "tcgcsv-104" && numbersItemId({ href: "/sets/x" }) === "");

  const sealed = stampReadNumbers({
    id: "sealed-tcgcsv-104", kind: "sealed", readKind: "sealed",
    name: "Fixture Set Booster Box", headline: "Fixture Set Booster Box up 5% to $300.",
    path: "Fixture Set Booster Box up 5% to $300.", price: 300, changePct: 5,
    asOf: AS_OF, sku: "tcgcsv-104", href: "/p/tcgcsv-104", productKind: "sealed",
  }, OPTS);
  t("read: a sealed read gains supply and no sold (none exists at the source)",
    sealed.thin?.listingsCounted === 84 && sealed.thin?.sealed === true && !sealed.sold);

  // ── the join feeds the substance numbers line ──
  const deep = {
    id: "deep-quiet-high-tcgcsv-101", kind: "deep", readKind: "deep", deep: "quiet-high",
    name: "Fixture ex (Fixture Set) 1/100",
    headline: "New 1-year high for Fixture ex (Fixture Set) 1/100: $7.10, past the earlier top of $6.79.",
    path: "New 1-year high for Fixture ex (Fixture Set) 1/100: $7.10, past the earlier top of $6.79.",
    lines: ["Its 1-year low was $4.49 on Mar 16.", "Tonight is 2.5% above the high it set on Nov 30.", "Fixture Set came out in Feb 2025, about 2 years ago."],
    price: 7.1, asOf: AS_OF, sku: "tcgcsv-101", href: "/c/tcgcsv-101",
    phrase: { facts: { short: "Fixture ex", setName: "Fixture Set", now: 7.1, yearLow: 4.49, yearLowDate: "2026-03-16", yearHigh: 7.1, yearHighDate: "2026-12-10", prevHigh: 6.79, prevHighDate: "2026-11-30", yearAgo: 5.31, yearAgoDate: "2025-12-10", firstPrice: 2.69, firstDate: "2024-02-08", spot: 100, topOfYear: true, points: 224 } },
    chart: { points: [["2025-12-11", 5.38], ["2026-03-16", 4.49], ["2026-11-30", 6.79], ["2026-12-10", 7.1]] },
  };
  const [layered] = addSubstanceAll(addNumbersAll([clone(deep)], OPTS), { soldBySku: DEPTH });
  t("join: a layered deep read's path numbers segment carries supply and sold from the join",
    typeof layered.path === "string"
    && layered.path.includes("Listings available on eBay: 56 on Dec 9.")
    && layered.path.includes("Sold: median $7.10 across 18 eBay sold comps, last Dec 8.")
    && layered.sold?.n === 18 && layered.thin?.listingsCounted === 56);

  // ── the Feed card stamp ──
  const DAY = 86400000;
  const climb = Array.from({ length: 25 }, (_, i) => [new Date(Date.parse("2026-01-08T00:00:00Z") + i * 14 * DAY).toISOString().slice(0, 10), 40 + i * 2.5]);
  const cards = {
    a: { id: "move-tcgcsv-101-30", sku: "tcgcsv-101", kind: "single", name: "Fixture ex (Fixture Set) 1/100", set: "SV: Fixture Set", price: 100, asOf: AS_OF, _raw: climb },
    b: { id: "move-tcgcsv-104-30", sku: "tcgcsv-104", kind: "sealed", name: "Fixture Set Booster Box", set: "SV: Fixture Set", price: 300, asOf: AS_OF, _raw: [["2026-12-01", 300], ["2026-12-10", 300]] },
    c: { id: "move-tcgcsv-101-7", sku: "tcgcsv-101", kind: "single", name: "Fixture ex (Fixture Set) 1/100", set: "SV: Fixture Set", price: 100, asOf: AS_OF, listings: 33, listingsAsOf: "2026-12-06", _raw: climb },
  };
  const depthCards = new Map([
    ["tcgcsv-101", { sold: { n: 12, median: 120, p25: 110, p75: 130, first: "2026-11-20", last: "2026-12-08" }, graded: [], pop: null }],
    ["tcgcsv-104", { sold: null, graded: [], pop: null }],
  ]);
  stampCardNumbers(cards, { depthById: depthCards, listingIndex: LISTINGS });
  t("card: a single gains supply, sold and the five layers",
    cards.a.listings === 56 && cards.a.listingsAsOf === "2026-12-09" && cards.a.sold?.median === 120
    && typeof cards.a.plain === "string" && cards.a.numbers.includes("Listings available on eBay: 56 on Dec 9.")
    && cards.a.numbers.includes("Sold: median $120.00 across 12 eBay sold comps, last Dec 8."));
  t("card: a sealed card gains supply and layers, and no sold",
    cards.b.listings === 84 && !cards.b.sold && typeof cards.b.plain === "string");
  t("card: a shelf count already on the card wins over the index",
    cards.c.listings === 33 && cards.c.listingsAsOf === "2026-12-06");

  return fail;
}
