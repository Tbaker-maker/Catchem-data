// Intel #014. Fixture numbers only. Live thresholds stay in catchem-data-private.
import { readFileSync } from "node:fs";
import { findings, synthesizeReads, validSynth, spanDays, headlinePricePct, alignChangeToHeadline, setHeadlineMoveCap } from "../lib/read-synthesis.mjs";
import { qualifyChips } from "../lib/signal-chips.mjs";
import { ripReads } from "../lib/rich-reads.mjs";
import { productPriceState, PRICE_CHECKING } from "../lib/price-trust.mjs";

const CFG = validSynth(JSON.parse(readFileSync(new URL("./fixtures/read-synthesis-limits.json", import.meta.url), "utf8")));

function itsClause(text) {
  return /(^|[.!?]\s+|,\s+)its\b/.test(String(text || ""));
}

function emptyCtx(setValue) {
  return {
    peers: new Map(),
    listings: new Map(),
    asks: new Map(),
    rotation: new Map(),
    setValue: setValue || new Map(),
    market: null,
  };
}

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };

  const pts = [["2026-11-25", 50.58], ["2026-12-02", 71.65]];
  const asOf = "2026-12-02";
  const named = findings({
    pts, title: "Faux Card", asOf, set: "Faux Set", setSlug: "faux-set", release: "2024-03-01",
  }, emptyCtx(new Map([["faux-set", { total: 400, priced: 12 }]])), CFG).find((f) => f.tag === "set");
  t("a set total is its own sentence that names the set, after a period", named && /\.\s+Faux Set has 12 priced cards that add up to \$400\.00\.$/.test(named.short));
  t("the set total is not a comma splice", named && !/,\s+Faux Set has/.test(named.short));
  const noRelease = findings({
    pts, title: "Faux Card", asOf, set: "Faux Set", setSlug: "faux-set", release: "",
  }, emptyCtx(new Map([["faux-set", { total: 400, priced: 12 }]])), CFG).find((f) => f.tag === "set");
  t("with no release line the set total is the only sentence", noRelease && noRelease.short === "Faux Set has 12 priced cards that add up to $400.00.");
  t("no set line starts a clause with lowercase its", named && !itsClause(named.short));

  const misc = findings({
    pts, title: "Stamp Card", asOf, set: "Miscellaneous Cards & Products", setSlug: "misc", release: "2020-01-01",
  }, emptyCtx(new Map([["misc", { total: 15238.35, priced: 590 }]])), CFG).find((f) => f.tag === "set");
  t("a miscellaneous set gets no set-value bit", !/priced cards/.test(misc?.short || ""));
  const promo = findings({
    pts, title: "Promo Card", asOf, set: "Black Star Promos", setSlug: "promos", release: "2020-01-01",
  }, emptyCtx(new Map([["promos", { total: 80, priced: 4 }]])), CFG).find((f) => f.tag === "set");
  t("a promo set gets no set-value bit", !/priced cards/.test(promo?.short || ""));
  const unknown = findings({
    pts, title: "Unknown Card", asOf, set: "Unknown Set", setSlug: "unknown", release: "2020-01-01",
  }, emptyCtx(new Map([["unknown", { total: 10, priced: 2 }]])), CFG).find((f) => f.tag === "set");
  t("an unknown set gets no set-value bit", !/priced cards/.test(unknown?.short || ""));

  const loose = { ...CFG, minSignals: 1, minTrendUsd: 0.01, longMinDays: 9999, trendMinPct: { 7: 1, 30: 1, 90: 1, 365: 1 } };
  const series = new Map([["tcgcsv-1", pts]]);
  const rows = new Map([["tcgcsv-1", { id: "tcgcsv-1", name: "Faux Card", num: "1/10", kind: "single", set: "Faux Set", setSlug: "faux-set", release: "2024-03-01" }]]);
  const ctx = { ...emptyCtx(new Map([["faux-set", { total: 400, priced: 12 }]])), series, rows, setRel: new Map([["faux-set", "2024-03-01"]]) };
  const streak = {
    id: "streak-tcgcsv-1", sku: "tcgcsv-1", readKind: "streak", kind: "streak", name: "Faux Card",
    asOf, headline: "Older streak line.", price: 71.65, changePct: 94.1, windowDays: 30,
    startDate: "2026-10-01", endDate: asOf,
  };
  const mover = {
    id: "move-tcgcsv-1-7", sku: "tcgcsv-1", readKind: "single", kind: "single", name: "Faux Card",
    asOf, headline: "Faux Card: $50.58 (Nov 25) to $71.65 (Dec 2) on TCGplayer market. Up 42%.",
    price: 71.65, changePct: 94.1, windowDays: 30, startDate: "2026-11-25", endDate: asOf,
  };
  const { reads } = synthesizeReads([streak, mover], ctx, loose);
  const byId = new Map(reads.map((r) => [r.id, r]));
  const outStreak = byId.get(streak.id);
  const outMover = byId.get(mover.id);
  const priced = (row) => {
    const nums = [...String(row?.headline || "").matchAll(/\$(\d{1,3}(?:,\d{3})*(?:\.\d+)?)/g)].map((m) => Number(m[1].replace(/,/g, "")));
    if (nums.length < 2 || !(nums[0] > 0)) return null;
    return ((nums[1] - nums[0]) / nums[0]) * 100;
  };
  for (const row of [outStreak, outMover]) {
    const computed = priced(row);
    const span = spanDays(row?.startDate, row?.endDate);
    t(`${row?.id} change matches its two prices`, computed != null && Math.abs(row.changePct - computed) < 0.5);
    t(`${row?.id} windowDays matches its dates`, span > 0 && row.windowDays === span);
    t(`${row?.id} has no lowercase its clause`, ![row?.headline, ...(row?.lines || [])].some((line) => itsClause(line)));
  }
  t("the catch-all total is not on the streak", outStreak && !/15238|590 priced/.test(outStreak.headline));

  const flatPts = [
    ["2026-11-20", 10],
    ["2026-11-25", 15.54],
    ["2026-12-01", 28.2],
    ["2026-12-02", 28.2],
  ];
  // Shaped like the real thresholds file: move has flatAbs and no moverPct. Fake numbers.
  const chipRules = {
    max: 4,
    move: { flatAbs: 3, preferDays: [7], slackDays: 0, minDays: 2 },
    momentum: { risingMin: 4, coolingMax: -4, recentDays: 7, flatRecentDays: 2 },
  };
  t("the fake rules carry no moverPct", !("moverPct" in chipRules.move));
  const isFlat = (chips) => chips.some((chip) => chip.kind === "momentum" && chip.word === "Flat");
  const big = qualifyChips(
    { id: "move-faux-7", name: "Gloom", kind: "single", asOf, price: 28.2, changePct: 81.5, windowDays: 7, headline: "Up 81% in a week: Gloom went from $15.54 on Nov 25 to $28.20 on Dec 2." },
    { asOf, points: flatPts },
    chipRules,
  );
  t("a flat stretch under an 81% headline gets no Momentum Flat", !isFlat(big));
  const smallRead = { id: "move-small", name: "Oddish", kind: "single", asOf, price: 10.2, headline: "Up 2% in a week: Oddish went from $10.00 on Nov 25 to $10.20 on Dec 2." };
  const smallCtx = { asOf, points: [["2026-11-25", 10], ["2026-12-01", 10.2], ["2026-12-02", 10.2]] };
  t("a 2% headline can still say Momentum Flat", isFlat(qualifyChips(smallRead, smallCtx, chipRules)));
  const atLine = qualifyChips({ ...smallRead, id: "move-line", headline: "Up 3% in a week: Oddish went from $10.00 on Nov 25 to $10.30 on Dec 2." }, smallCtx, chipRules);
  t("a headline move at flatAbs is not flat", !isFlat(atLine));
  const noLine = { ...chipRules, move: { preferDays: [7], slackDays: 0, minDays: 2 } };
  t("a missing flatAbs does not wipe Flat from a small headline", isFlat(qualifyChips(smallRead, smallCtx, noLine)));
  const nullLine = { ...chipRules, move: { ...chipRules.move, flatAbs: null } };
  t("a null flatAbs does not wipe Flat from a small headline", isFlat(qualifyChips(smallRead, smallCtx, nullLine)));

  t("an explicit from and to pair gives the move", headlinePricePct("Faux Card went from $50.58 on Nov 25 to $71.65 on Dec 2.") === 41.7);
  t("a dated pair gives the move", headlinePricePct("Faux Card: $15.54 (Nov 25) to $28.20 (Dec 2) on TCGplayer market. Up 81%.") === 81.5);
  t("a to, from headline is not a pair", headlinePricePct("Faux Card #1/10. TCGplayer market: $15.12 (Dec 2), from $13.11 (Nov 25).") === null);
  t("a set total is not a second price", headlinePricePct("Faux Card is $15.12 on TCGplayer market. Faux Set has 12 priced cards that add up to $400.00.") === null);
  t("two different pairs are ambiguous", headlinePricePct("Faux Card went from $10.00 to $12.00. Last night it went from $11.00 to $12.00.") === null);
  t("a stored change that disagrees with the one headline pair is replaced", alignChangeToHeadline({ headline: "Faux Card went from $50.58 on Nov 25 to $71.65 on Dec 2.", changePct: 94.1 }).changePct === 41.7);
  t("a headline with no single pair keeps its stored change", alignChangeToHeadline({ headline: "Up 42% in a week.", changePct: 94.1 }).changePct === 94.1);
  const flipCtx = { ...emptyCtx(new Map([["faux-set", { total: 400, priced: 12 }]])), series, rows, setRel: new Map([["faux-set", "2024-03-01"]]) };
  const toFrom = {
    id: "move-tcgcsv-1-7", sku: "tcgcsv-1", readKind: "single", kind: "single", name: "Faux Card", asOf,
    headline: "Faux Card #1/10. TCGplayer market: $71.65 (Dec 2), from $50.58 (Nov 25). Quoted on TCGplayer market.",
    price: 71.65, changePct: 41.7, windowDays: 7, startDate: "2026-11-25", endDate: asOf,
  };
  const keptFlip = synthesizeReads([toFrom], flipCtx, loose).reads[0];
  t("a to, from headline keeps its changePct sign", keptFlip.changePct === 41.7);
  const totalSecond = { ...toFrom, id: "move-tcgcsv-1-8", headline: "Faux Card is $71.65 on TCGplayer market. Faux Set adds up to $400.00.", changePct: 41.7 };
  const keptTotal = synthesizeReads([totalSecond], flipCtx, loose).reads[0];
  t("a set total as the second dollar figure keeps its changePct", keptTotal.changePct === 41.7);
  t("a printing range is not a percent move", headlinePricePct("Every Faux card we price: 6 cards, from $2.25 to $9,200.00 tonight.") === null);
  const spread = alignChangeToHeadline({ id: "deep-printings-faux", deep: "printings", headline: "Every Faux card we price: 6 cards, from $2.25 to $9,200.00 tonight.", changePct: 408788.9 });
  t("a printing spread keeps the dollar range and drops the percent", spread && spread.changePct == null && /from \$2\.25 to \$9,200\.00/.test(spread.headline) && !/\bUp\b|\bDown\b/.test(spread.headline));
  t("a printing spread written as Up is withheld", alignChangeToHeadline({ deep: "printings", headline: "Every Faux card we price: 6 cards, from $2.25 to $9,200.00. Up 408788.9%." }) === null);
  setHeadlineMoveCap(80);
  t("a stated percent over the fixture cap is withheld", alignChangeToHeadline({ headline: "Up 90% in a week: Faux Card went from $10.00 to $19.00.", changePct: 90 }) === null);
  t("a stated percent under the fixture cap stays", alignChangeToHeadline({ headline: "Up 40% in a week: Faux Card went from $10.00 to $14.00.", changePct: 40 }).changePct === 40);
  setHeadlineMoveCap(null);

  const ceiling = 500;
  const over = { id: "fake-over", name: "Over Box", setId: "over", price: 900, priceCeiling: ceiling, contentsEV: 40, priceAsOf: asOf, packs: 36 };
  const under = { id: "fake-under", name: "Under Box", setId: "under", price: 120, priceCeiling: ceiling, contentsEV: 40, priceAsOf: asOf, packs: 36 };
  const held = ripReads({ asOf, rows: [over, under] });
  const overProduct = productPriceState({ kind: "sealed", id: over.id, price: over.price, priceCeiling: ceiling });
  const underProduct = productPriceState({ kind: "sealed", id: under.id, price: under.price, priceCeiling: ceiling });
  t("a price over the fake ceiling builds no rip read", held.length === 1 && held[0].id === "rip-fake-under");
  t("the over-ceiling product says Price being checked", overProduct.label === PRICE_CHECKING && overProduct.price == null && overProduct.priceStatus === "checking");
  t("a price under the fake ceiling still builds the rip read", underProduct.priceStatus === "publish" && /rip value/.test(held[0].headline));
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("read-check.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
