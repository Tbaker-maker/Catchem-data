// The substance layers (read-substance.mjs): the mechanical enjoyment-gate
// checks for the four families in the first slice (deep, breadth, listings,
// grading). Every enriched read must carry plain, meaning, teach, recall,
// watch and a stamped shape; the meaning must pass the anti-tautology strip
// test; the recall answer and the watch threshold must be numbers already
// in the read; headline != path; and no existing number may change.
import { addSubstance, addSubstanceAll, meaningPasses, SHAPES, SUBSTANCE_KINDS } from "../lib/read-substance.mjs";
import { breadthReads, listingLevelReads, listingReads, setBreadthReads } from "../lib/board-mix.mjs";
import { gradingRowFor } from "../lib/grading-reads.mjs";
import { readSignals } from "../lib/signal-chips.mjs";
import { readFileSync } from "node:fs";
import { statesBothMoves } from "../lib/public-bundle.mjs";

const clone = (o) => JSON.parse(JSON.stringify(o));

// Numbers as values, not strings: "$4,587.00" in copy and 4587 in a receipt
// are the same number. A token matches when any rounding agrees.
const tokens = (s) => new Set((String(s).match(/\$[\d,]+(?:\.\d+)?|\b\d+(?:\.\d+)?%?/g) || [])
  .flatMap((x) => {
    const v = parseFloat(x.replace(/[$,%]/g, ""));
    return [String(Math.round(v * 100) / 100), String(Math.round(v * 10) / 10), String(Math.round(v))];
  }));
const corpusOf = (r) => tokens(JSON.stringify([r.headline, r.lines || [], r.receipt || {}, r.tiles || {}, r.phrase?.facts || {}, r.grading || {}, r.price ?? null, r.chart || {}]));
const namesNumber = (text, corpus) => [...tokens(text)].some((tok) => corpus.has(tok));

function gate(t, label, before, after, { headlineMayChange = false } = {}) {
  for (const f of ["plain", "meaning", "teach", "recall", "watch"]) {
    t(`${label}: ${f} present and non-empty`, typeof after[f] === "string" && after[f].trim().length > 0);
  }
  t(`${label}: shape stamped from the taxonomy`, SHAPES.includes(after.shape));
  t(`${label}: meaning passes the strip test`, meaningPasses(after.meaning || ""));
  t(`${label}: meaning is not the headline restated`, (after.meaning || "").toLowerCase() !== (after.headline || "").toLowerCase());
  const corpus = corpusOf(after);
  t(`${label}: recall is a question`, (after.recall || "").trim().endsWith("?"));
  t(`${label}: recall answer is a number in the read`, namesNumber(after.recall || "", corpus));
  t(`${label}: watch names a number from the read`, namesNumber(after.watch || "", corpus));
  t(`${label}: headline is not the path verbatim`, after.headline !== after.path);
  t(`${label}: no banned or disclaimer copy in the layers`,
    !/A listing is not a sale|not advice|A take, not a rule/i.test([after.plain, after.meaning, after.teach, after.recall, after.watch, after.path].join(" ")));
  t(`${label}: no em or en dash in the layers`, !/[\u2014\u2013]/.test([after.plain, after.meaning, after.teach, after.recall, after.watch].join(" ")));
  // No number in the read may change: the verified fields are byte-identical.
  const core = (r) => JSON.stringify({ l: r.lines, rc: r.receipt, ti: r.tiles, p: r.price, g: r.grading });
  t(`${label}: lines, receipt, tiles, price and grading unchanged`, core(before) === core(after));
  if (!headlineMayChange) t(`${label}: headline unchanged`, before.headline === after.headline);
  const again = addSubstance(clone(after));
  t(`${label}: the pass is idempotent`, JSON.stringify(again) === JSON.stringify(after));
}

// The flagship fixture: the Ho-Oh EX (BREAKpoint) 92/122 read Tyler flagged
// from the homepage on Dec 10, 2026, with the numbers from its live row.
const HOOH = {
  id: "deep-quiet-high-tcgcsv-111568",
  kind: "deep",
  deep: "quiet-high",
  name: "Ho-Oh EX (BREAKpoint) 92/122",
  headline: "New 1-year high for Ho-Oh EX (BREAKpoint) 92/122: $6.96, past the earlier top of $6.79.",
  path: "New 1-year high for Ho-Oh EX (BREAKpoint) 92/122: $6.96, past the earlier top of $6.79.",
  lines: [
    "Its 1-year low was $4.49 on Mar 16.",
    "Tonight is 2.5% above the high it set on Nov 30.",
    "BREAKpoint came out in Feb 2016, about 10 years ago.",
  ],
  price: 6.96,
  asOf: "2026-12-10",
  sku: "tcgcsv-111568",
  href: "/c/tcgcsv-111568",
  phrase: {
    facts: {
      short: "Ho-Oh EX", setName: "BREAKpoint", now: 6.96,
      yearLow: 4.49, yearLowDate: "2026-03-16",
      yearHigh: 6.96, yearHighDate: "2026-12-10",
      prevHigh: 6.79, prevHighDate: "2026-11-30",
      yearAgo: 5.31, yearAgoDate: "2025-12-10",
      firstPrice: 2.69, firstDate: "2024-02-08",
      spot: 100, topOfYear: true, points: 224,
    },
  },
  chart: { points: [["2025-12-11", 5.38], ["2026-03-16", 4.49], ["2026-11-30", 6.79], ["2026-12-10", 6.96]] },
};

const JIRACHI = {
  id: "deep-quiet-high-tcgcsv-170922",
  kind: "deep",
  deep: "quiet-high",
  name: "Jirachi Prism Star (Forbidden Light) 97/131",
  headline: "TCGplayer market is down 7% over 7 days, as of Dec 10.",
  path: "TCGplayer market is down 7% over 7 days, as of Dec 10.",
  lines: ["Its 1-year low was $9.10 on Jan 20."],
  price: 49.51,
  asOf: "2026-12-10",
  phrase: {
    facts: {
      short: "Jirachi Prism Star", setName: "Forbidden Light", now: 49.51,
      yearLow: 9.10, yearLowDate: "2026-01-20",
      yearHigh: 53.20, yearHighDate: "2026-11-02",
      prevHigh: 53.20, prevHighDate: "2026-11-02",
      yearAgo: 10.00, yearAgoDate: "2025-12-10",
      firstPrice: 8.40, firstDate: "2024-06-01",
      spot: 96, topOfYear: false, points: 301,
    },
  },
  chart: { points: [["2025-12-10", 10.00], ["2026-06-01", 22.00], ["2026-11-02", 53.20], ["2026-12-10", 49.51]] },
};

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };

  t("the slice covers exactly deep, breadth, listings and grading",
    [...SUBSTANCE_KINDS].sort().join(",") === "breadth,deep,grading,listings");

  // --- the flagship: Ho-Oh gets the full shape --------------------------
  {
    const before = clone(HOOH);
    const after = addSubstance(clone(HOOH));
    gate(t, "ho-oh", before, after);
    t("ho-oh: shape is the climb its facts tell", after.shape === "Climb");
    t("ho-oh: plain carries the high, the old top and the low",
      after.plain.includes("$6.96") && after.plain.includes("$6.79") && after.plain.includes("$4.49"));
    t("ho-oh: plain works as the homepage blurb, not the bare window line",
      !/^TCGplayer market is (up|down|flat)/.test(after.plain));
  }

  // --- the Jirachi rule: a year-scale story may not lead with a week ----
  {
    const before = clone(JIRACHI);
    const after = addSubstance(clone(JIRACHI));
    gate(t, "jirachi", before, after, { headlineMayChange: true });
    t("jirachi: the headline is re-led by the year move", after.headline !== before.headline && after.headline.includes("395.1%"));
    t("jirachi: the re-led headline uses only numbers already in the read",
      after.headline.includes("$10.00") && after.headline.includes("$49.51"));
  }

  // --- sold wiring from market depth (Tyler's Dec 9 rule) ---------------
  {
    const fresh = new Map([["tcgcsv-111568", { sold: { n: 12, median: 6.50, first: "2026-11-20", last: "2026-12-08" } }]]);
    const after = addSubstance(clone(HOOH), { soldBySku: fresh });
    t("sold: a fresh depth entry lands in the numbers, labelled sold with its date",
      after.path.includes("Sold: median $6.50 across 12 eBay sold comps, last Dec 8."));
    t("sold: the sold block is stamped on the row", after.sold?.median === 6.50 && after.sold?.n === 12);
    const stale = new Map([["tcgcsv-111568", { sold: { n: 12, median: 6.50, first: "2026-08-01", last: "2026-09-01" } }]]);
    const afterStale = addSubstance(clone(HOOH), { soldBySku: stale });
    t("sold: a stale depth entry is not wired in", !/Sold: median/.test(afterStale.path) && !afterStale.sold);
    const none = addSubstance(clone(HOOH));
    t("sold: no depth map, no sold sentence, layers still land", !/Sold: median/.test(none.path) && !!none.plain);
  }

  // --- deep: a recovery row ---------------------------------------------
  {
    const recovery = {
      id: "deep-recovery-tcgcsv-1", kind: "deep", deep: "recovery",
      name: "Fixture ex (Fixture Set) 1/100",
      headline: "Fixture ex is 26% off its peak and has won back 62% of the fall.",
      path: "Fixture ex is 26% off its peak and has won back 62% of the fall.",
      lines: ["Peak: $100.00 on Jun 1.", "Low: $40.00 on Sep 1.", "Tonight: $74.00, 26% under the peak."],
      price: 74, asOf: "2026-12-10",
      chart: { points: [["2026-06-01", 100], ["2026-09-01", 40], ["2026-12-10", 74]] },
    };
    const after = addSubstance(clone(recovery));
    gate(t, "deep-recovery", recovery, after);
    t("deep-recovery: shape is Comeback", after.shape === "Comeback");
  }

  // --- deep: a set Anchor row --------------------------------------------
  {
    const setRow = {
      id: "deep-set-fixture", kind: "deep", deep: "set",
      name: "Fixture Promos 2015",
      headline: "Fixture Promos 2015 deep dive: its top 3 chase cards are worth $315.67 together.",
      path: "Fixture Promos 2015 deep dive: its top 3 chase cards are worth $315.67 together.",
      lines: [
        "Top 3 by TCGplayer market price tonight (Dec 10), each with a price dated Dec 10: $315.67 together.",
        "Top cards tonight: Torchic (Fixture Promos 2015) 003/012 $122.68, Pikachu (Fixture Promos 2015) 006/012 $100.51, Mudkip (Fixture Promos 2015) 005/012 $92.48.",
      ],
      asOf: "2026-12-10",
      receipt: { now: 315.67, cards: [{ price: { price: 122.68 } }, { price: { price: 100.51 } }, { price: { price: 92.48 } }] },
    };
    const after = addSubstance(clone(setRow));
    gate(t, "deep-anchor", setRow, after);
    t("deep-anchor: shape is Anchor", after.shape === "Anchor");
    t("deep-anchor: the top card is named whole, set year and all", after.plain.includes("Torchic (Fixture Promos 2015)"));
  }

  // --- deep: a rating row --------------------------------------------------
  {
    const rating = {
      id: "deep-rating-fixture", kind: "deep", deep: "rating",
      name: "Fixture V (Fixture Set) 5/100",
      headline: "Fixture V: $800.00, dearer than the other Illustration Rares here.",
      path: "Fixture V: $800.00, dearer than the other Illustration Rares here.",
      lines: ["Fixture V at $800.00 against a median of $400.00 across 9 other Illustration Rares."],
      price: 800, asOf: "2026-12-10",
      receipt: { cards: [{ price: { price: 800 }, peers: { median: 400, n: 9, ratio: 2 } }] },
    };
    const after = addSubstance(clone(rating));
    gate(t, "deep-rating", rating, after);
    t("deep-rating: shape is Split", after.shape === "Split");
  }

  // --- breadth: real generators -------------------------------------------
  {
    const big = Array.from({ length: 60 }, (_, i) => ({ id: i, from: 10, to: i < 5 ? 12 : i < 9 ? 8 : 10.5, group: "G", kind: "Ultra Rare", era: "SV" }));
    const rows = breadthReads(big, { start: "2025-12-26", end: "2026-01-02" });
    t("breadth fixture generates a read", rows.length === 1);
    const after = addSubstance(clone(rows[0]));
    gate(t, "breadth", rows[0], after);
    const setRows = Array.from({ length: 16 }, (_, i) => ({ id: i, group: "SV01: Fake Set", from: 10, to: i === 0 ? 12 : 10, kind: "Ultra Rare", era: "SV" }));
    const setRow = setBreadthReads(setRows, { start: "2026-01-01", end: "2026-01-08" })[0];
    const afterSet = addSubstance(clone(setRow));
    gate(t, "breadth-set", setRow, afterSet);
    t("breadth-set: a one-mover set reads as Long Flat", afterSet.shape === "Long Flat");
  }

  // --- listings: real generators -------------------------------------------
  {
    const move = listingReads({ products: [{ id: "x", name: "X Box", listingsCounted: { n: 168, date: "2026-10-10", prev: { n: 212, date: "2026-10-03" } } }] });
    t("listings fixture generates a move read", move.length === 1);
    const afterMove = addSubstance(clone(move[0]));
    gate(t, "listings-move", move[0], afterMove);
    t("listings-move: shape is Quiet", afterMove.shape === "Quiet");
    t("listings-move: the numbers say listings available, dated",
      afterMove.path.includes("Listings available on eBay: 212 on Oct 3 to 168 on Oct 10."));
    const levels = listingLevelReads({ products: [
      { id: "now", name: "Today Box", listingsCounted: { n: 40, date: "2026-10-20", prev: { n: 44, date: "2026-10-13" } } },
    ] }, { asOf: "2026-10-20" });
    t("listings fixture generates a level read", levels.length === 1);
    const afterLevel = addSubstance(clone(levels[0]));
    gate(t, "listings-level", levels[0], afterLevel);
  }

  // --- grading: the real row builder ---------------------------------------
  {
    const FULL = {
      sold: { n: 20, read: 20, median: 145, p25: 139.99, p75: 160.88, first: "2026-10-30", last: "2026-12-07", dropped: 0, days: 90, currency: "USD", truncated: true },
      graded: [
        { label: "PSA 10", n: 12, median: 360, last: "2026-12-05" },
        { label: "PSA 9", n: 5, median: 160.89, last: "2026-12-07" },
        { label: "CGC 10", n: 4, median: 300, last: "2026-12-01" },
      ],
      pop: { variant: "Holofoil", variants: 1, total: 16614, gems: 8352, gemRate: 50.27, graders: {}, asOf: "2026-11-29", changed: null },
    };
    const item = { id: "tcgcsv-1", name: "Card tcgcsv-1", set: "Fixture Set", setSlug: "fixture-set", kind: "single", href: "/c/tcgcsv-1", image: "https://catchemtcg.com/og.png" };
    const row = gradingRowFor(item, FULL, { asOf: "2026-12-10", depthAsOf: "2026-12-07" });
    t("grading fixture generates a read", !!row);
    const after = addSubstance(clone(row));
    gate(t, "grading", row, after);
    t("grading: shape is Split", after.shape === "Split");
    t("grading: break-even is raw plus the fee, from the row's own numbers",
      after.plain.includes("$184.99") && after.plain.includes("$39.99"));
    t("grading: the numbers keep the sold lines, labelled sold with dates",
      after.path.startsWith("Raw: median $145.00 across 20 eBay sold comps"));
  }

  // --- other kinds are untouched -------------------------------------------
  {
    const other = { id: "span-fixture", kind: "span", headline: "H.", path: "H.", lines: [], asOf: "2026-12-10" };
    const after = addSubstance(clone(other));
    t("out-of-slice kinds pass through untouched", JSON.stringify(after) === JSON.stringify(other));
    const all = addSubstanceAll([clone(HOOH), clone(other)]);
    t("addSubstanceAll layers the slice and leaves the rest", !!all[0].plain && !all[1].plain);
  }

  // --- the homepage blurb: plain replaces the bare window line -------------
  {
    const RULES = {
      max: 9,
      move: { flatAbs: 10, preferDays: [7, 21], slackDays: 1, minDays: 2 },
      supply: { minAbsPct: 5 },
      gone: { cuts: [3, 10], minDrop: 5 },
      range: { minDays: 7 },
      momentum: { risingMin: 4, coolingMax: -4, recentDays: 7 },
      confidence: { cuts: [3, 8] },
      era: { vintageBefore: "2011-01-01" },
      boost: [],
    };
    const start = Date.parse("2026-10-01T00:00:00Z");
    const points = Array.from({ length: 17 }, (_, i) => [new Date(start + i * 86400000).toISOString().slice(0, 10), 100 + i]);
    const ctx = { asOf: "2026-10-17", points, listings: { n: 82, prev: 100, date: "2026-10-17" } };
    const plainText = "Fixture ex just set a new 1-year high at $116.00, past the earlier top of $110.00 from Oct 3, after a year that bottomed at $61.00 on Mar 16.";
    const withPlain = readSignals({ id: "fake-plain", name: "Fixture ex", kind: "single", href: "/c/tcgcsv-9001", asOf: "2026-10-17", price: 116, tags: ["Special Illustration Rare"], plain: plainText }, ctx, RULES);
    t("blurb: a read with plain shows the plain sentence", withPlain.blurb === plainText);
    const bare = readSignals({ id: "fake-bare", name: "Fixture ex", kind: "single", href: "/c/tcgcsv-9001", asOf: "2026-10-17", price: 116, tags: ["Special Illustration Rare"] }, ctx, RULES);
    t("blurb: a read without plain keeps the chip blurb", typeof bare.blurb === "string" && bare.blurb.length > 0 && bare.blurb !== plainText && /, as of /.test(bare.blurb));
  }

  // --- the checked-in board, layered as the nightly layers it ----------------
  // Dec 11, 2026: the first rebuilt board with these layers failed three lead
  // copy rules (a last-step word, both verbs without both moves, peer jargon).
  {
    const live = JSON.parse(readFileSync(new URL("../../research/assets/public/reads.json", import.meta.url), "utf8"));
    const layered = addSubstanceAll(clone(live.reads || []));
    const paths = layered.filter((r) => r && r.plain).map((r) => String(r.path || ""));
    t("checked-in board: layered paths use no last-step word", paths.every((p) => !/moved less on the latest step|bigger last step|\bprinted\b|\bstored\b|last print/i.test(p)));
    t("checked-in board: a layered path with rose and fell states both moves", paths.every((p) => !(/\brose\b/i.test(p) && /\bfell\b/i.test(p)) || statesBothMoves(p)));
    t("checked-in board: layered paths say similar cards, not peers", paths.every((p) => !/\bpeers?\b/i.test(p)));
  }

  return fail;
}
