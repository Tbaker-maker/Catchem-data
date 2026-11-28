import { readFileSync } from "node:fs";
import { isClean } from "../lib/copy-rules.mjs";
import { depthBars, priceRange, qualifyChips, readSignals, signalsLookSecret } from "../lib/signal-chips.mjs";
import { isVintageSet } from "../lib/extra-reads.mjs";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FEED_PARTS, loadSealedHistoryBySku, priceCounts, pricePointsForChip, stampSkipped } from "../stamp-signal-chips.mjs";

// Fixture cutoffs only. The live numbers stay in catchem-data-private.
const RULES = {
  max: 4,
  move: { flatAbs: 10, preferDays: [7, 21], slackDays: 1, minDays: 2 },
  supply: { minAbsPct: 5 },
  gone: { cuts: [3, 10], minDrop: 5 },
  range: { minDays: 7 },
  momentum: { risingMin: 4, coolingMax: -4, recentDays: 7 },
  confidence: { cuts: [3, 8] },
  era: { vintageBefore: "2011-01-01" },
  boost: [{ kind: "art", badge: "SIR", aheadOf: "range" }],
};

function points() {
  const start = Date.parse("2026-10-01T00:00:00Z");
  const out = [];
  for (let i = 0; i < 17; i++) {
    const iso = new Date(start + i * 86400000).toISOString().slice(0, 10);
    out.push([iso, 100 + i]);
  }
  return out;
}

function rich() {
  return {
    read: {
      id: "fake-all",
      name: "Umbreon ex",
      kind: "single",
      href: "/c/tcgcsv-9001",
      asOf: "2026-10-17",
      price: 116,
      tags: ["Special Illustration Rare"],
    },
    ctx: {
      asOf: "2026-10-17",
      points: points(),
      listings: { n: 82, prev: 100, date: "2026-10-17" },
      release: "2024-01-15",
      rotationMonths: 4,
    },
  };
}

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };
  const open = RULES.max;
  const wide = { ...RULES, max: 9 };
  const { read, ctx } = rich();
  const all = qualifyChips(read, ctx, wide);
  const kinds = all.map((chip) => chip.kind);
  for (const kind of ["move", "supply", "gone", "range", "momentum", "rotation", "art", "era", "confidence"]) {
    t(`qualifies ${kind}`, kinds.includes(kind));
  }
  const full = readSignals(read, ctx, wide);
  t("a wide cap keeps every chip family", full.signals.length === 9);
  t("public kinds use listings, never the word supply", full.signals.some((chip) => chip.kind === "listings") && !JSON.stringify(full).includes("supply"));
  const capped = readSignals(read, ctx, RULES);
  t("the read keeps at most 4", capped.signals.length === open && capped.signals.length === 4);
  t("SIR is kept when it matters for the card", capped.signals.some((chip) => chip.kind === "art" && chip.badge === "SIR"));
  t("no secret fields on the public chips", !signalsLookSecret(capped) && !signalsLookSecret(full));
  t("the blurb is one clean line", capped.blurb && isClean(capped.blurb) && !/[\u2013\u2014]/.test(capped.blurb) && !/\bsold\b|\bsales\b/i.test(capped.blurb));
  for (const chip of full.signals) t(`label clean ${chip.kind}`, isClean(chip.label) && !/[\u2013\u2014]/.test(chip.label));

  const checked = readSignals({ ...read, id: "fake-check", priceStatus: "checking" }, ctx, wide);
  t("a price being checked is a grey dash and not a percent", checked.signals.some((chip) => chip.kind === "move" && chip.dir === "dash" && chip.text === "") && !checked.signals.some((chip) => chip.kind === "range" || chip.kind === "momentum"));
  t("the checked blurb passes", checked.blurb === "Price being checked." && isClean(checked.blurb));

  const sealed = readSignals({
    id: "fake-sealed",
    name: "Temporal Forces Booster Bundle",
    kind: "sealed",
    href: "/p/sv5-bb",
    asOf: "2026-10-17",
    tags: ["Special Illustration Rare"],
  }, {
    asOf: "2026-10-17",
    listings: { n: 70, prev: 100, date: "2026-10-17" },
    release: "2024-03-22",
  }, wide);
  const sealedText = JSON.stringify(sealed);
  t("a sealed read has no condition chip and no art badge", !sealed.signals.some((chip) => chip.kind === "art") && !/\bNM\b|Near Mint|condition/i.test(sealedText));
  t("a sealed read can show listings counted", sealed.signals.some((chip) => chip.kind === "listings"));
  t("sealed lines stay clean", (!sealed.blurb || isClean(sealed.blurb)) && sealed.signals.every((chip) => isClean(chip.label)));

  const empty = readSignals({ id: "fake-empty", kind: "news", asOf: "2026-10-17" }, {}, RULES);
  t("an empty row has no chips and no blurb", empty.signals.length === 0 && empty.blurb === "");

  const strength = {
    proven: [],
    weights: {},
    fallback: {
      move: [1, 2, 3, 4],
      listings: [1, 2, 3, 4],
      gone: [1, 2, 3, 4],
      range: [0.1, 0.3, 0.6, 0.9],
      momentum: [1, 2, 3, 4],
      rotation: { invert: true, cuts: [12, 6, 3, 2] },
      art: { FA: 2, IR: 3, SIR: 5 },
      era: { Vintage: 1, Modern: 1 },
      confidence: [0, 1, 2, 3],
    },
  };
  const dotted = readSignals(read, ctx, { ...wide, strength });
  t("every chip family has 1 to 5 dots", dotted.signals.length === 9 && dotted.signals.every((chip) => chip.strength >= 1 && chip.strength <= 5 && chip.strength === Math.round(chip.strength)));
  t("no proven signals means no overall score", dotted.strength == null);
  t("dot output keeps the cutoff words private", !signalsLookSecret(dotted) && !JSON.stringify(dotted).includes("proven") && !JSON.stringify(dotted).includes("weight"));
  for (const chip of dotted.signals) t(`dotted label clean ${chip.kind}`, isClean(chip.label) && isClean(dotted.blurb) && !/[\u2013\u2014]/.test(chip.label + dotted.blurb));

  const dash = readSignals({ ...read, id: "fake-dash", priceStatus: "checking" }, ctx, { ...wide, strength });
  t("a grey dash has no dots", dash.signals.some((chip) => chip.kind === "move" && chip.dir === "dash" && chip.strength == null && !String(chip.text || "").includes("%")));

  const sealedDots = readSignals({
    id: "fake-sealed-dots",
    name: "Temporal Forces Booster Bundle",
    kind: "sealed",
    href: "/p/sv5-bb",
    asOf: "2026-10-17",
  }, {
    asOf: "2026-10-17",
    listings: { n: 70, prev: 100, date: "2026-10-17" },
    release: "2024-03-22",
    points: points(),
  }, { ...wide, strength });
  const sealedDotsText = JSON.stringify(sealedDots);
  t("a sealed read with dots never says NM", !/\bNM\b|Near Mint|\bcondition\b/i.test(sealedDotsText) && sealedDots.signals.some((chip) => chip.kind === "listings" && chip.strength >= 1));

  const scored = readSignals(read, ctx, { ...wide, strength: { ...strength, proven: ["move"], weights: { move: 2 } } });
  t("a proven move sets one score from 1 to 5", scored.strength >= 1 && scored.strength <= 5);
  const unmatched = readSignals(read, ctx, { ...wide, strength: { ...strength, proven: ["not-a-kind"] } });
  t("a proven list that matches nothing hides the score", unmatched.strength == null && unmatched.signals.every((chip) => chip.strength >= 1));

  const src = readFileSync(new URL("../lib/signal-chips.mjs", import.meta.url), "utf8");
  t("the public module has no baked cutoff numbers", !/flatAbs\s*:\s*\d/.test(src) && !/cuts\s*:\s*\[/.test(src) && !/fewSellersMax\s*:\s*\d/.test(src) && !/manySellersMin\s*:\s*\d/.test(src));

  const leadRules = {
    ...wide,
    supply: { minAbsPct: 5, windowDays: 7, slackDays: 1, paceMultiple: 1, flatAbs: 3, stageDays: 3, fewSellersMax: 3, fewShareMin: 0.5, manySellersMin: 8 },
  };
  const series = [];
  for (let i = 0; i < 8; i++) {
    const iso = new Date(Date.parse("2026-10-10T00:00:00Z") + i * 86400000).toISOString().slice(0, 10);
    series.push({ date: iso, n: 100 - i * 3 });
  }
  const lead = readSignals({
    id: "fake-supply",
    name: "Example Box",
    kind: "sealed",
    href: "/p/example-box",
    asOf: "2026-10-17",
  }, {
    asOf: "2026-10-17",
    listings: {
      n: 79,
      prev: 100,
      date: "2026-10-17",
      series,
      sellers: 12,
      topShare: 0.2,
      sellerNames: ["alice-seller", "bob-seller"],
      username: "alice-seller",
    },
    points: points(),
  }, leadRules);
  const leadChip = lead.signals.find((chip) => chip.kind === "listings");
  const leadText = JSON.stringify(lead);
  t("the supply chip leads and names the window", lead.signals[0]?.kind === "listings" && /Listings -\d+% \d+d/.test(leadChip?.text || "") && leadChip.text.includes("Draining") && !/sellers|Building|Slowing|Stalled|Reversing/.test(leadChip.text));
  t("seller names never reach the public chip", !leadText.includes("alice-seller") && !leadText.includes("bob-seller") && !leadText.includes("username") && !leadText.includes("sellerNames"));
  t("the supply blurb stays clean", isClean(lead.blurb) && !/[\u2013\u2014]/.test(lead.blurb) && !/\bsold\b|\bsales\b|\bsupply\b/i.test(lead.blurb));
  const few = readSignals({
    id: "fake-few",
    name: "Example Box",
    kind: "sealed",
    href: "/p/example-box",
    asOf: "2026-10-17",
  }, {
    asOf: "2026-10-17",
    listings: { n: 70, prev: 100, date: "2026-10-17", sellers: 2, topShare: 0.8 },
  }, leadRules);
  t("seller words stay off until their measurement is approved", !/sellers/i.test(JSON.stringify(few)));
  const fewOn = readSignals({ id: "fake-few-on", name: "Example Box", kind: "sealed", href: "/p/example-box", asOf: "2026-10-17" }, {
    asOf: "2026-10-17",
    listings: { n: 70, prev: 100, date: "2026-10-17", sellers: 2, topShare: 0.8 },
  }, { ...leadRules, supply: { ...leadRules.supply, publicExtras: true } });
  t("a concentrated count says few sellers when the words are switched on", (fewOn.signals.find((chip) => chip.kind === "listings")?.text || "").includes("Few sellers"));

  // Flip tiles: data and price for every read with prices, listings only with real counts.
  const tileRead = { id: "move-tcgcsv-1-7", sku: "tcgcsv-1", name: "Pikachu #088", kind: "single", asOf: "2026-10-18", price: 20.71, changePct: 7.2, windowDays: 7, source: "TCGplayer market, 2026-10-18" };
  const daily = [["2026-10-11", 19.32], ["2026-10-12", 19.19], ["2026-10-13", 19.39], ["2026-10-14", 19.88], ["2026-10-15", 19.59], ["2026-10-16", 19.53], ["2026-10-17", 20.09], ["2026-10-18", 20.71]];
  const tiled = readSignals(tileRead, { asOf: "2026-10-18", points: daily, daily, counts: { prices: 225, recent: 17, since: "2024-03-14" } }, { ...RULES, move: { ...RULES.move, flatAbs: 5 } });
  const tiles = tiled.tiles || {};
  t("a priced read gets a data tile with counts and dates", tiles.data && tiles.data.prices === 225 && tiles.data.since === "2024-03-14" && tiles.data.through === "2026-10-18" && tiles.data.bars >= 1 && tiles.data.bars <= tiles.data.of);
  t("the price tile uses the read's own window", tiles.price && tiles.price.days === 7 && tiles.price.pct === 7.2 && tiles.price.from === 19.32 && tiles.price.fromDate === "2026-10-11" && tiles.price.dir === "up");
  t("no listings tile without listings counted", !tiles.listings);
  t("tiles carry no cutoffs", !signalsLookSecret(tiles) && !/flatAbs|minAbsPct|paceMultiple|cuts/.test(JSON.stringify(tiles)));
  t("tiles carry no dashes or sold words", !/[\u2013\u2014]| - |\bsold\b|\bsales\b/i.test(JSON.stringify(tiles)));
  const boxTiles = readSignals({ id: "fake-box-tiles", name: "Example Box", kind: "sealed", href: "/p/example-box", asOf: "2026-10-17" }, {
    asOf: "2026-10-17",
    listings: { n: 79, prev: 100, date: "2026-10-17", series, sellers: 12, topShare: 0.2 },
    points: points(),
  }, leadRules).tiles || {};
  t("a product with listings counted gets a listings tile", boxTiles.listings && /^(Draining|Stacking|Steady)$/.test(boxTiles.listings.word) && boxTiles.listings.days > 0 && boxTiles.listings.spark.length >= 2);
  t("the listings tile has no seller or stage words", !/sellers|Building|Slowing|Stalled|Reversing|topShare/.test(JSON.stringify(boxTiles.listings)));

  // Era: Vintage means a WOTC era set, released before 2003-06-01, whatever the private rule says.
  const eraOf = (release) => (qualifyChips({ id: "era-x", name: "Set", kind: "sealed", asOf: "2026-10-19" }, { asOf: "2026-10-19", release }, { era: { vintageBefore: "2020-02-07" } }).find((c) => c.kind === "era") || {}).tag;
  t("Shining Legends (2017) is Modern", eraOf("2017-10-06") === "Modern");
  t("a set from May 2003 is Vintage", eraOf("2003-05-12") === "Vintage");
  t("June 1 2003 is Classic, not Vintage", eraOf("2003-06-01") === "Classic");
  t("Apr 25 2011 is Modern", eraOf("2011-04-25") === "Modern");
  const promoOld = qualifyChips({ id: "promo-old", name: "Lugia", kind: "single", tags: ["Promo"], asOf: "2026-10-19" }, { asOf: "2026-10-19", release: "2019-11-15", promo: true }, { era: {} }).find((c) => c.kind === "era");
  t("a 2019 promo set is not Vintage", promoOld && promoOld.tag === "Modern");
  const promoNoDay = qualifyChips({ id: "promo-wotc", name: "Mew", kind: "single", tags: ["Promo"], asOf: "2026-10-19" }, { asOf: "2026-10-19", release: "1999-07-01", promo: true }, { era: {} }).find((c) => c.kind === "era");
  t("a promo does not take Vintage from the set start", !promoNoDay);
  const promoCard = qualifyChips({ id: "promo-card", name: "Mew", kind: "single", tags: ["Promo"], asOf: "2026-10-19" }, { asOf: "2026-10-19", release: "1999-07-01", cardRelease: "2000-11-10", promo: true }, { era: {} }).find((c) => c.kind === "era");
  t("a promo uses its own release date", promoCard && promoCard.tag === "Vintage");
  const eraOnly = readSignals({ id: "deep-set-shining-legends", name: "Shining Legends", kind: "sealed", asOf: "2026-10-19" }, { asOf: "2026-10-19", release: "2017-10-06" }, { era: {} });
  t("an era tag never becomes the read line", !/Era tag/i.test(JSON.stringify(eraOnly)) && !eraOnly.blurb);
  t("WOTC set names are vintage and later sets are not", isVintageSet("Skyridge") && isVintageSet("Base Set 2") && !isVintageSet("Shining Legends") && !isVintageSet("Hidden Fates") && !isVintageSet("Black & White"));

  // Data bars: five levels from time on file and daily prices, the lower of the two.
  const DEPTH = { spanCuts: [10, 40, 150, 500], priceCuts: [5, 12, 100, 170] };
  t("two years of full history is 5 bars", depthBars({ prices: 225, since: "2024-03-14" }, "2026-10-19", DEPTH)?.bars === 5);
  t("23 days on file is 2 bars", depthBars({ prices: 18, since: "2026-09-26" }, "2026-10-19", DEPTH)?.bars === 2);
  t("a long but sparse history is held down by its price count", depthBars({ prices: 60, since: "2024-03-14" }, "2026-10-19", DEPTH)?.bars === 3);
  t("under the first cut is 1 bar", depthBars({ prices: 3, since: "2026-10-16" }, "2026-10-19", DEPTH)?.bars === 1);
  t("no depth rule, no five level scale", depthBars({ prices: 225, since: "2024-03-14" }, "2026-10-19", null) === null);
  const fiveTile = readSignals({ id: "move-tcgcsv-9-7", sku: "tcgcsv-9", name: "Card", kind: "single", asOf: "2026-10-19", price: 20, changePct: 5, windowDays: 7, source: "TCGplayer market" },
    { asOf: "2026-10-19", points: [["2026-10-12", 19], ["2026-10-19", 20]], daily: [["2026-10-12", 19], ["2026-10-19", 20]], counts: { prices: 225, recent: 17, since: "2024-03-14" } },
    { ...RULES, confidence: { ...RULES.confidence, depth: DEPTH } }).tiles?.data;
  t("the data tile uses the five level scale", fiveTile?.of === 5 && fiveTile.bars === 5 && !/spanCuts|priceCuts/.test(JSON.stringify(fiveTile)));

  // Price tile: a short window only, never an all time change.
  const slumpRead = { id: "slump-tcgcsv-5", sku: "tcgcsv-5", name: "Rayquaza ex", kind: "single", asOf: "2026-10-19", price: 272.9, changePct: 70.1, windowDays: 944, source: "TCGplayer market" };
  const week = [["2026-10-12", 300], ["2026-10-13", 298], ["2026-10-14", 295], ["2026-10-15", 290], ["2026-10-16", 285], ["2026-10-17", 280], ["2026-10-18", 276], ["2026-10-19", 272.9]];
  const slumpTile = readSignals(slumpRead, { asOf: "2026-10-19", points: [["2024-02-18", 160.47], ...week], daily: week, counts: { prices: 200, recent: 18, since: "2024-02-18" } }, RULES).tiles?.price;
  t("a long window read does not borrow a 7 day price tile", !slumpTile);
  const noWeek = readSignals(slumpRead, { asOf: "2026-10-19", points: [["2024-02-18", 160.47], ["2026-10-19", 272.9]], daily: [["2026-10-19", 272.9]], counts: { prices: 2, recent: 1, since: "2024-02-18" } }, RULES).tiles || {};
  t("with no short window price the tile is left out, not filled with an all time change", !noWeek.price);
  const heldPrice = { id: "move-tcgcsv-42354-7", sku: "tcgcsv-42354", name: "Raichu", kind: "single", href: "/c/tcgcsv-42354", asOf: "2026-10-19", price: 61.97, changePct: -4.8, windowDays: 7, headline: "Raichu is down 4.8% this week, from $65.07 to $61.97." };
  const heldSet = new Set(["tcgcsv-42354"]);
  t("a priced row is stamped even when its sku is held", stampSkipped(heldPrice, heldSet) === false);
  t("a held row with no price is still skipped", stampSkipped({ id: "move-tcgcsv-42354-7", sku: "tcgcsv-42354", headline: "Price being checked." }, heldSet) === true);
  t("cool and heat are stamped with the other feed sections", FEED_PARTS.includes("cool") && FEED_PARTS.includes("heat") && FEED_PARTS.includes("today"));
  const heldTiles = readSignals(heldPrice, { asOf: "2026-10-19", held: false, points: week, daily: week }, { ...RULES, move: { ...RULES.move, flatAbs: 1 } }).tiles || {};
  t("a priced held row still gets a 7 day price tile", heldTiles.price && heldTiles.price.days === 7 && heldTiles.price.pct === 4.8 && heldTiles.price.dir === "down" && !heldTiles.price.dash);
  const shortRead = readSignals({ ...slumpRead, id: "plain-tcgcsv-5", windowDays: 34, changePct: -15 }, { asOf: "2026-10-19", points: week, daily: week, counts: { prices: 8, recent: 8, since: "2026-10-12" } }, RULES).tiles?.price;
  t("a read does not invent a 34 day window from a week of prices", !shortRead);
  const tinyGone = qualifyChips({ id: "gone-small", name: "Box", kind: "sealed", href: "/p/box", asOf: "2026-10-17" }, { asOf: "2026-10-17", listings: { n: 8, prev: 10, date: "2026-10-17" } }, RULES);
  t("a drop of 10 listings to 8 is not listings gone", !tinyGone.some((chip) => chip.kind === "gone"));
  const noMin = qualifyChips({ id: "gone-nomin", name: "Box", kind: "sealed", href: "/p/box", asOf: "2026-10-17" }, { asOf: "2026-10-17", listings: { n: 8, prev: 10, date: "2026-10-17" } }, { ...RULES, gone: { cuts: [3, 10] } });
  t("gone stays off when the private minimum is missing", !noMin.some((chip) => chip.kind === "gone"));
  const slackWeek = [["2026-10-09", 10], ["2026-10-17", 12]];
  const slackMove = qualifyChips({ id: "slack-7", name: "Card", kind: "single", asOf: "2026-10-17", windowDays: 7, price: 12, changePct: 20 }, { asOf: "2026-10-17", points: slackWeek }, RULES);
  t("a 7 day chip is not an 8 day span", !slackMove.some((chip) => chip.kind === "move" && /7 day|7D/.test(`${chip.text} ${chip.label}`)));
  const fiveUp = [
    ["2026-10-01", 10.1],
    ["2026-10-08", 10.2],
    ["2026-10-15", 10.3],
    ["2026-10-22", 10.4],
    ["2026-10-29", 10.5],
    ["2026-11-03", 10.6],
    ["2026-11-04", 10.6],
    ["2026-11-05", 10.6],
  ];
  const fiveRules = { ...RULES, momentum: { risingMin: 4, coolingMax: -4, recentDays: 7, flatRecentDays: 3 } };
  const fiveChip = readSignals(
    { id: "rayquaza", sku: "tcgcsv-ray", name: "Rayquaza", kind: "single", asOf: "2026-11-05", price: 10.6, changePct: 1, windowDays: 7 },
    { asOf: "2026-11-05", points: fiveUp, daily: fiveUp },
    fiveRules,
  ).signals.find((chip) => chip.kind === "momentum");
  t("five straight up weeks are Rising, not Flat", fiveChip && fiveChip.word === "Rising" && fiveChip.label === "Momentum Rising");
  const counted = qualifyChips(
    { id: "gone-plain", name: "Box", kind: "sealed", href: "/p/box", asOf: "2026-10-17" },
    { asOf: "2026-10-17", listings: { n: 40, prev: 100, date: "2026-10-17" } },
    RULES,
  ).find((chip) => chip.kind === "gone");
  t("the listings chip counts listings and never says gone or sold", counted && counted.label === "Listings counted down, 100 to 40" && !/gone|\bsold\b/i.test(counted.label));

  const tiedHigh = [
    ["2026-08-27", 700],
    ["2026-10-09", 817.16],
    ["2026-10-20", 817.16],
    ["2026-11-22", 817.16],
    ["2026-11-25", 817.16],
  ];
  const tiedRange = priceRange(tiedHigh, "2026-11-25", { minDays: 7, windowDays: 90 });
  t("a tied 90-day high is dated to the first day it was reached", tiedRange && tiedRange.high === 817.16 && tiedRange.highOn === "2026-10-09" && tiedRange.lowOn === "2026-08-27");
  const tiedChip = qualifyChips(
    { id: "deep-card-tcgcsv-90137", name: "Umbreon", kind: "single", asOf: "2026-11-25", price: 817.16, windowDays: 90 },
    { asOf: "2026-11-25", points: tiedHigh },
    { ...RULES, range: { minDays: 7, windowDays: 90 } },
  ).find((chip) => chip.kind === "range");
  t("the range chip names the first high day, not tonight", tiedChip && /High \$817.16 on Oct 9/.test(tiedChip.label) && !/High \$817.16 on Nov 25/.test(tiedChip.label));

  // Sealed tiles were counting only the 30 day spark because hist-long has no
  // sealed rows. Fake files only: a market series mapped by tcgplayerProductId,
  // plus a daily folder for a sku with no market file.
  const root = join(tmpdir(), `sealed-chip-hist-${Date.now()}`);
  await mkdir(join(root, "data/history/tcgplayer-market"), { recursive: true });
  await mkdir(join(root, "data/history/tcgcsv-daily"), { recursive: true });
  await mkdir(join(root, "data/history/ppt-sealed-private"), { recursive: true });
  await writeFile(join(root, "data/history/tcgplayer-market/example-pack.json"), `${JSON.stringify({
    id: "example-pack",
    tcgplayerProductId: 9001,
    points: [
      { date: "2026-09-01", market: 10 },
      { date: "2026-09-02", market: 11 },
      { date: "2026-09-02", market: 0 },
    ],
  })}\n`);
  await writeFile(join(root, "data/history/tcgcsv-daily/2026-09-02.json"), `${JSON.stringify({
    date: "2026-09-02",
    prices: [{ id: 9001, market: 11.5, printing: "Normal" }, { id: 9002, market: 40, printing: "Normal" }],
  })}\n`);
  await writeFile(join(root, "data/history/tcgcsv-daily/2026-09-10.json"), `${JSON.stringify({
    date: "2026-09-10",
    prices: [{ id: 9001, market: 12, printing: "Normal" }, { id: 9002, market: 41, printing: "Normal" }],
  })}\n`);
  await writeFile(join(root, "data/history/ppt-sealed-private/example-pack.json"), `${JSON.stringify({
    id: "example-pack",
    tcgplayerProductId: 9001,
    points: [{ date: "2026-08-01", market: 9 }],
  })}\n`);
  const wanted = new Set(["tcgcsv-9001", "tcgcsv-9002"]);
  const bySku = await loadSealedHistoryBySku(root, wanted);
  const pack = bySku.get("tcgcsv-9001") || [];
  const display = bySku.get("tcgcsv-9002") || [];
  const packById = bySku.get("example-pack") || [];
  const spark = [["2026-09-10", 12], ["2026-09-11", 12.5]];
  const asOf = "2026-09-11";
  const packCounts = priceCounts(pack, spark, asOf);
  const displayCounts = priceCounts(display, spark.filter(() => false), asOf);
  const packPoints = pricePointsForChip(pack, spark, asOf);
  const range = priceRange(packPoints, asOf, { minDays: 7, windowDays: 90 });
  t("a sealed sku maps tcgplayerProductId onto the tcgcsv sku", packById.length === pack.length && pack[0][0] === "2026-09-01" && pack[0][1] === 10);
  t("the day's daily file wins on a shared date and a zero market is ignored", pack.find((p) => p[0] === "2026-09-02")?.[1] === 11.5);
  t("days on file count every dated market price, not only the spark", packCounts && packCounts.prices === 4 && packCounts.since === "2026-09-01" && packCounts.recent === 4);
  t("a sealed sku with no market file still uses tcgcsv-daily days", displayCounts && displayCounts.prices === 2 && displayCounts.since === "2026-09-02" && display[0][1] === 40 && display[1][1] === 41);
  t("private PPT points are not read into the public counts", !pack.some((p) => p[0] === "2026-08-01") && packCounts.since !== "2026-08-01");
  t("joined chip points keep the early days so the range covers the file", packPoints[0][0] === "2026-09-01" && packPoints.at(-1)[0] === asOf && range && range.days === 10);
  const overlapLong = [["2026-09-01", 10], ["2026-09-10", 12], ["2026-09-11", 12.5]];
  const overlapJoin = pricePointsForChip(overlapLong, spark, asOf);
  t("an overlapping long series is not dropped when the meet prices agree", overlapJoin.length === 3 && overlapJoin[0][0] === "2026-09-01");
  await rm(root, { recursive: true, force: true });

  return fail;
}
