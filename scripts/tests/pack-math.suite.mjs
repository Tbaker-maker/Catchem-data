// Pack math. Fixture cuts only. The live cuts stay in catchem-data-private.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  packCountFor, pickLoosePack, buildPackMathRow, flagFor, boxToCardsRatio, assertNoBanned, FLAG_BREAK, FLAG_PREMIUM, FLAG_NEAR,
} from "../lib/pack-math.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const FAKE = {
  breakDownAbove: 0.2,
  sealedPremiumAbove: 0.05,
  nearEitherWay: 0.04,
  maxAgeDays: 2,
  feeRate: 0.1,
  minLooseListings: 3,
  minSamplePacks: 99999,
};

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };

  t("a 6 pack at 12 is 2.00 per pack", (() => {
    const built = buildPackMathRow({
      product: { id: "bundle", name: "Fixture Bundle", set: "Fixture", setId: "fx", subtype: "booster-bundle" },
      packs: 6,
      sealed: { price: 12, asOf: "2026-12-01", source: "TCGplayer market" },
      loose: { id: "pack", name: "Fixture Pack", price: 2, asOf: "2026-12-01", source: "TCGplayer market" },
      listings: 10,
      rip: null,
      samplePacks: null,
      cfg: FAKE,
      today: "2026-12-01",
    });
    return built.row && built.row.sealedPerPack === 2 && built.row.looseTotal === 12 && built.row.gapUsd === 0;
  })());

  t("an unknown product type is held", packCountFor({ subtype: "tin", setId: "sv8", name: "Fixture Tin" }) == null
    && packCountFor({ subtype: "booster-box", setId: "sv8", name: "Fixture Half Booster Box" }) == null
    && packCountFor({ subtype: "booster-box", setId: "sv8", name: "Fixture Enhanced Booster Box" }) == null);

  t("reviewed counts stay on the type table", packCountFor({ subtype: "booster-box", setId: "sv8", name: "Fixture Booster Box" }) === 36
    && packCountFor({ subtype: "booster-bundle", setId: "sv8", name: "Fixture Booster Bundle" }) === 6
    && packCountFor({ subtype: "etb", setId: "sv8", name: "Fixture Elite Trainer Box" }) === 9
    && packCountFor({ subtype: "build-and-battle", setId: "sv8", name: "Fixture Build and Battle Box" }) === 4
    && packCountFor({ subtype: "booster-pack", setId: "sv8", name: "Fixture Booster Pack" }) == null);

  t("a plain booster pack is the loose pack, a sleeved pack is not", (() => {
    const picked = pickLoosePack([
      { id: "tcgcsv-2", subtype: "booster-pack", name: "Fixture Sleeved Booster Pack" },
      { id: "tcgcsv-3", subtype: "booster-pack", name: "Fixture Booster Pack Art Bundle [Set of 4]" },
      { id: "fx-pack", subtype: "booster-pack", name: "Fixture Booster Pack" },
    ]);
    return picked && picked.id === "fx-pack";
  })());

  const base = {
    product: { id: "box", name: "Fixture Booster Box", set: "Fixture", setId: "fx", subtype: "booster-box" },
    packs: 36,
    sealed: { price: 100, asOf: "2026-12-01", source: "TCGplayer market" },
    loose: { id: "pack", name: "Fixture Booster Pack", price: 4, asOf: "2026-12-01", source: "TCGplayer market" },
    listings: 10,
    rip: { contentsEV: 40, median: 30, priceAsOf: "2026-12-01" },
    samplePacks: 100000,
    cfg: FAKE,
    today: "2026-12-01",
  };
  // loose total 144, gap +44%. Fake break cut is 0.2, so this is a break down read.
  const hot = buildPackMathRow(base);
  t("loose total well above the box takes the break down read", hot.row && hot.row.flag === FLAG_BREAK && hot.row.looseTotal === 144 && hot.row.gapPct === 44);
  t("net uses the fixture fee, not a live rate", hot.row && hot.row.netSealed === 90 && hot.row.netLoose === 129.6);

  const stale = buildPackMathRow({ ...base, today: "2026-12-10" });
  t("a stale price has no flag", stale.row && !stale.row.flag && /older than the private age limit/.test(stale.row.flagNote || ""));

  const split = buildPackMathRow({ ...base, loose: { ...base.loose, asOf: "2026-11-30" } });
  t("different price days have no flag", split.row && !split.row.flag && /different days/.test(split.row.flagNote || ""));

  const thin = buildPackMathRow({ ...base, listings: 1 });
  t("a thin loose pack has no flag", thin.row && !thin.row.flag && /thin/.test(thin.row.flagNote || ""));

  const missingCount = buildPackMathRow({ ...base, listings: null });
  t("a missing listings count has no flag", missingCount.row && !missingCount.row.flag && /not on file/.test(missingCount.row.flagNote || ""));

  const under = buildPackMathRow({ ...base, samplePacks: 10 });
  t("a pull-rate sample under the fixture floor leaves cards inside off", under.row && under.row.cardsInsideAvg == null && /does not pass the private floor/.test(under.row.cardsInsideNote || ""));

  const passed = buildPackMathRow(base);
  t("a sample at the fixture floor keeps cards inside", passed.row && passed.row.cardsInsideAvg === 40 && passed.row.cardsInsideMedian === 30 && passed.row.cardsInsideAsOf === "2026-12-01");

  const near = flagFor({ sealedPrice: 100, looseTotal: 103, sealedAsOf: "2026-12-01", looseAsOf: "2026-12-01", today: "2026-12-01", listings: 10, cfg: FAKE });
  t("under the fixture near line is near breakeven", near.flag === FLAG_NEAR);

  const premium = flagFor({ sealedPrice: 120, looseTotal: 100, sealedAsOf: "2026-12-01", looseAsOf: "2026-12-01", today: "2026-12-01", listings: 10, cfg: FAKE });
  t("a box above the fixture premium line is sealed premium", premium.flag === FLAG_PREMIUM);

  const between = flagFor({ sealedPrice: 100, looseTotal: 110, sealedAsOf: "2026-12-01", looseAsOf: "2026-12-01", today: "2026-12-01", listings: 10, cfg: FAKE });
  t("a gap between the fixture lines has no flag", !between.flag && /between the private near line/.test(between.flagNote || ""));

  t("no condition label and no dash on a row", assertNoBanned(hot.row) === "" && !JSON.stringify(hot.row).includes("null"));
  t("cards inside ratio is box over the average", boxToCardsRatio(80, 40) === 2 && boxToCardsRatio(80, 0) == null);

  const src = await readFile(join(ROOT, "scripts/lib/pack-math.mjs"), "utf8");
  t("the public module does not store a live cut", !/0\.15|0\.13|minSamplePacks"\s*:\s*\d/.test(src));

  const workflow = await readFile(join(ROOT, ".github/workflows/update-sealed-prices.yml"), "utf8");
  t("the nightly calls pack math beside rip value", workflow.includes("step build-pack-math.mjs") && workflow.includes("node scripts/build-pack-math.mjs"));

  return fail;
}
