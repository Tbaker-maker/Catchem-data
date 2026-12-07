// sv3pt5-upc: junk floor, opened, and damaged lose. A clean listing wins.
// A $12 history point is under 0.3x the robust median and is dropped.
import { selectRealListings, cleanHistory, gateSealedProduct, askBoxLines, medianFacts, realTitleBad, floorAboveMedianOf, floorDropReason, cheapestBuyItNow, EBAY_MEDIAN_LABEL, TCG_LISTED_NOTE, TCG_MARKET_NOTE, ebayMedianNote } from "../lib/real-listing.mjs";
import { scoreAskFacts, scoreItems } from "../lib/tracker.mjs";

const item = (title, price, extra = {}) => ({
  title,
  price: { value: String(price), currency: "USD" },
  condition: "New",
  conditionId: "1000",
  itemWebUrl: extra.url || "",
  buyingOptions: ["FIXED_PRICE"],
  ...extra,
});

export async function run() {
  let fail = 0;
  const t = (name, cond) => { if (cond) console.log(`  ✓ ${name}`); else { fail++; console.error(`  ✗ ${name}`); } };
  const junk = item("Pokemon Scarlet Violet 151 Ultra Premium Collection UPC", 100, { url: "https://www.ebay.com/itm/100" });
  const opened = item("Pokemon 151 Ultra Premium Collection UPC opened box", 820, { url: "https://www.ebay.com/itm/820" });
  const damaged = item("Pokemon 151 Ultra Premium Collection UPC damaged box", 790, { url: "https://www.ebay.com/itm/790" });
  const clean = item("Pokemon 151 Ultra Premium Collection UPC sealed", 849.99, { url: "https://www.ebay.com/itm/850" });
  const picked = selectRealListings([junk, opened, damaged, clean], { isPack: false, market: "US" });
  t("opened and damaged lose", picked.count === 1);
  t("the $100 junk loses", picked.floorPrice === 849.99 && picked.cheapest?.price === 849.99);
  t("the clean listing wins and keeps its url", picked.cheapest?.url === "https://www.ebay.com/itm/850");
  const auction = item("Pokemon 151 Ultra Premium Collection UPC sealed", 870, { url: "https://www.ebay.com/itm/870", buyingOptions: ["AUCTION"] });
  const abroad = item("Pokemon 151 Ultra Premium Collection UPC sealed", 880, { url: "https://www.ebay.com/itm/880", itemLocation: { country: "JP" } });
  const weak = item("Pokemon 151 Ultra Premium Collection UPC sealed", 860, { url: "https://www.ebay.com/itm/860", seller: { feedbackScore: 1, feedbackPercentage: 80 } });
  const trusted = item("Pokemon 151 Ultra Premium Collection UPC sealed", 849.99, { url: "https://www.ebay.com/itm/850", seller: { feedbackScore: 40, feedbackPercentage: 100 } });
  const extraPick = selectRealListings([auction, abroad, weak, trusted], { isPack: false, market: "US", sellerMin: { minFeedbackScore: 10, minPositivePercent: 99 } });
  t("auction, no delivery estimate, and a seller under the minimum lose", extraPick.count === 1 && extraPick.cheapest?.url === "https://www.ebay.com/itm/850");
  const labeled = medianFacts({ count: 1, median: 849.99 }, { askMedian: 936.99, askRobustCount: 133 });
  t("a floor above the median is dropped (Oct 23 schema guard)", floorAboveMedianOf(45, 15.99) && floorAboveMedianOf(74.39, 12.5));
  t("a floor at or under the median stays", !floorAboveMedianOf(8.99, 15.99) && !floorAboveMedianOf(15.99, 15.99) && !floorAboveMedianOf(null, 10) && !floorAboveMedianOf(5, null));
  t("a one-listing floor is dropped with a reason", /under the proven minimum of 5/.test(floorDropReason(74.39, 1, 12.5, 5)));
  t("a floor above the median is dropped even with enough listings", floorDropReason(500, 8, 355.68, 5) === "floor above the published median");
  {
    const { oddPriceFlags } = await import("../lib/flags.mjs");
    const f = oddPriceFlags({}, {}, { products: [{ id: "sv6-pack", name: "Twilight Masquerade Booster Pack", floorDropped: "floor from 1 listing(s)" }, { id: "ok" }] });
    t("each dropped floor is logged in the flag file", f.length === 1 && f[0].key === "floor-dropped:sv6-pack" && f[0].type === "ODD_PRICE");
  }
  t("a sound floor stays", floorDropReason(8.99, 12, 15.99, 5) === "" && floorDropReason(null, 0, 10, 5) === "");
  t("a one-listing real set does not beat 133 robust asks", labeled.ebayMedianAsk === 936.99 && labeled.ebayMedianCount === 133);
  {
    const solid = medianFacts({ count: 12, median: 849.99 }, { askMedian: 936.99, askRobustCount: 133 });
    t("a real set at the proven minimum is the labeled median", solid.ebayMedianAsk === 849.99 && solid.ebayMedianCount === 12);
    const alone = medianFacts({ count: 4, median: 1541 }, { askRobustCount: 4 });
    t("a thin real set stays when nothing larger exists", alone.ebayMedianAsk === 1541);
    const sv3 = medianFacts({ count: 1, median: 7 }, { askMedian: 14, askRobustCount: 33 }, { tcgListed: 12.99 });
    t("Oct 24 sv3-pack: one $7 non-pack listing falls back to $14 of 33", sv3.ebayMedianAsk === 14 && sv3.ebayMedianCount === 33);
    t("a title saying without the product is not a real copy", realTitleBad("Mini Portfolio without Obsidian Flames Booster Pack", { isPack: true }) === "title");
  }
  {
    // Oct 23 sv3pt5-upc: 3 wrong 151 products ($185) beat a $950 robust median of 133 asks.
    const wrong = medianFacts({ count: 3, median: 185 }, { askMedian: 949.99, askRobustCount: 133 });
    t("a small real set far under the robust median falls back to it", wrong.ebayMedianAsk === 949.99 && wrong.ebayMedianCount === 133);
    const vsTcg = medianFacts({ count: 2, median: 185 }, {}, { tcgListed: 1100 });
    t("a small real set far from the TCGplayer listed median is not used", vsTcg.ebayMedianAsk !== 185);
    const big = medianFacts({ count: 40, median: 185 }, { askMedian: 949.99, askRobustCount: 133 });
    t("a large real set is trusted as is", big.ebayMedianAsk === 185);
    const tight = medianFacts({ count: 3, median: 600 }, { askMedian: 949.99, askRobustCount: 133 }, { drift: { low: 0.7 } });
    t("private drift limits apply", tight.ebayMedianAsk === 949.99);
  }
  const gated = gateSealedProduct({
    id: "sv3pt5-upc",
    askMedian: 936.99,
    priceMedian: 934,
    priceFloorClean: 100,
    priceHistory: [
      { date: "2026-06-19", price: 12.99 },
      { date: "2026-08-18", price: 950 },
      { date: "2026-10-19", price: 934 },
    ],
  });
  t("junk floor is cleared", gated.product.priceFloorClean == null && gated.product.cheapestReal == null);
  t("no $12 history point", gated.product.priceHistory.every((point) => point.price >= 900) && gated.product.priceHistory.length === 2);
  t("gate logs both rules", gated.log.some((row) => row.rule === "cheapest-under-half") && gated.log.some((row) => row.rule === "history-under-0.3"));
  const hist = cleanHistory([{ price: 12.5 }, { price: 936.99 }], 936.99);
  t("cleanHistory drops the pack point only", hist.dropped.length === 1 && hist.kept.length === 1);
  const lines = askBoxLines({
    ebayMedianAsk: 936.99,
    ebayMedianCount: 133,
    tcgListedMedian: 1090,
    cheapestReal: { price: 849.99, url: "https://www.ebay.com/itm/850" },
  }, 786.23);
  t("box order and labels", lines[0].startsWith("Cheapest real listing") && lines[1].startsWith(EBAY_MEDIAN_LABEL) && lines[1].includes(ebayMedianNote(133)) && lines[2].includes(TCG_LISTED_NOTE) && lines[3].includes(TCG_MARKET_NOTE));
  t("a TCGplayer market is not labeled as the median ask", (() => {
    const onlyMarket = askBoxLines({ priceMedian: 63.91, priceUsd: 63.91 }, 63.91);
    return onlyMarket.length === 1 && onlyMarket[0].includes(TCG_MARKET_NOTE) && !onlyMarket.join(" ").includes("Median ask");
  })());
  const noAsk = medianFacts(null, { priceMedian: 63.91, listingCount: 15 });
  t("a missing ask is not filled from the market", noAsk.ebayMedianAsk == null);
  t("a median is not called an average", !lines.join(" ").toLowerCase().includes("average") && !lines.join(" ").includes("Most listed"));
  const hidden = askBoxLines({ ebayMedianAsk: 936.99, ebayMedianCount: 133, priceFloorClean: 100 }, 786.23);
  t("no url hides the cheapest line", !hidden.some((line) => line.startsWith("Cheapest")));
  const scored = scoreItems({ listings: new Map(), prices: new Map(), asOf: "2026-10-19" });
  const ask = scoreAskFacts([{ id: "sv3pt5-upc", ebayMedianAsk: 936.99, ebayMedianCount: 133, tcgListedMedian: 1090, gapPct: -9.3 }], { proven: false });
  t("ask facts stay out of the tracker score until proven", scored.length === 0 && ask.feedScore === false && ask.rows[0].ebayMedianAsk === 936.99);
  t("proven flag is the only way into the score", scoreAskFacts(ask.rows, { proven: true }).feedScore === true);
  const ship = (price, shipping, extra = {}) => item("Pokemon 151 Ultra Premium Collection UPC sealed", price, {
    url: extra.url,
    shippingOptions: [{ shippingCost: { value: String(shipping) } }],
    ...extra,
  });
  const landed = cheapestBuyItNow([
    ship(10, 9, { url: "https://www.ebay.com/itm/10" }),
    ship(12.99, 2, { url: "https://www.ebay.com/itm/12" }),
  ], { kind: "sealed", conditionIds: ["1000"] });
  t("landed total beats a lower price with higher shipping", landed?.url === "https://www.ebay.com/itm/12" && landed.price === 12.99 && landed.shipping === 2 && landed.total === 14.99);
  const auctionOnly = cheapestBuyItNow([
    ship(5, 0, { url: "https://www.ebay.com/itm/5", buyingOptions: ["AUCTION"] }),
    ship(20, 1, { url: "https://www.ebay.com/itm/20" }),
  ], { kind: "sealed", conditionIds: ["1000"] });
  t("an auction-only item is skipped", auctionOnly?.url === "https://www.ebay.com/itm/20");
  const foreign = cheapestBuyItNow([
    ship(4, 0, { url: "https://www.ebay.com/itm/4", price: { value: "4", currency: "EUR" } }),
  ], { kind: "sealed", conditionIds: ["1000"] });
  t("a non-USD item is skipped", foreign === null);
  t("no qualifying item is null", cheapestBuyItNow([], { kind: "sealed" }) === null);
  const byPrice = [ship(10, 20, { url: "https://www.ebay.com/itm/30" }), ship(15, 0, { url: "https://www.ebay.com/itm/15" })]
    .slice().sort((a, b) => Number(a.price.value) - Number(b.price.value)).map((row) => row.itemWebUrl);
  t("item price order is not landed total order", byPrice[0] === "https://www.ebay.com/itm/30" && cheapestBuyItNow([
    ship(10, 20, { url: "https://www.ebay.com/itm/30" }),
    ship(15, 0, { url: "https://www.ebay.com/itm/15" }),
  ], { kind: "sealed", conditionIds: ["1000"] })?.url === "https://www.ebay.com/itm/15");
  return fail;
}
