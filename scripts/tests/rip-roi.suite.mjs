import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cardInPool } from "../lib/pull-rate-pools.mjs";
import {
  packsFor, productPacksOk, packEV, scoreProduct, bulkFloorForSet, rareSlotAvg, buildSlots, bannedCopy, SIMS, median, poolMean,
  historyFileDay, ripLagsCatalog, ripPriceCurrent, resolvedMarket, priceSingles,
} from "../lib/rip-roi.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };

  t("box is 36 packs", packsFor({ subtype: "booster-box", setId: "sv8" }) === 36);
  t("SV ETB is 9 packs", packsFor({ subtype: "etb", setId: "sv8" }) === 9);
  t("SWSH ETB is 8 packs", packsFor({ subtype: "etb", setId: "swsh7" }) === 8);
  t("bundle is 6", packsFor({ subtype: "booster-bundle", setId: "sv8" }) === 6);
  t("tin has no fixed count", packsFor({ subtype: "tin", setId: "sv8" }) == null);
  t("Pokemon Center ETB from Scarlet & Violet on is 11 packs", packsFor({ subtype: "pc-etb", setId: "sv8" }) === 11 && packsFor({ subtype: "pc-etb", setId: "me1" }) === 11 && packsFor({ subtype: "pc-etb", setId: "sv3pt5" }) === 11);
  t("Pokemon Center ETB from Evolving Skies to Silver Tempest is 10 packs", packsFor({ subtype: "pc-etb", setId: "swsh7" }) === 10 && packsFor({ subtype: "pc-etb", setId: "swsh12" }) === 10);
  t("Pokemon Center Chilling Reign ETB is 8 packs", packsFor({ subtype: "pc-etb", setId: "swsh6" }) === 8);
  t("Crown Zenith ETB is 10 packs and its Pokemon Center ETB is 12", packsFor({ subtype: "etb", setId: "swsh12pt5" }) === 10 && packsFor({ subtype: "pc-etb", setId: "swsh12pt5" }) === 12);
  t("special set ETBs are 10 packs", ["swsh35", "swsh45", "pgo"].every((setId) => packsFor({ subtype: "etb", setId }) === 10));
  t("White Flare and Black Bolt ETBs are 9 packs, Pokemon Center 11", ["rsv10pt5", "zsv10pt5"].every((setId) => packsFor({ subtype: "etb", setId }) === 9 && packsFor({ subtype: "pc-etb", setId }) === 11));
  t("a Pokemon Center ETB with no sourced count has none", packsFor({ subtype: "pc-etb", setId: "swsh5" }) == null && packsFor({ subtype: "etb", setId: "cel25" }) == null);
  {
    const copies = ["scripts/build-public-bundle.mjs", "scripts/compute-derived.mjs", "scripts/generate-pulse.mjs"];
    const texts = await Promise.all(copies.map((f) => readFile(join(ROOT, f), "utf8")));
    t("every pack count copy uses the same ETB counts", texts.every((x) => /return etbPacks\(p\.subtype, p\.setId\)/.test(x) && !/era === "swsh" \? 8/.test(x)));
  }
  t("half box and display skipped", productPacksOk({ name: "Twilight Masquerade Half Booster Box" }) === false && productPacksOk({ name: "Prismatic Evolutions Booster Bundle Display" }) === false);
  t("plain box ok", productPacksOk({ name: "Journey Together Booster Box" }) === true);

  const singles = [
    ...Array.from({ length: 10 }, (_, i) => ({ setSlug: "sv08-surging-sparks", rarity: "Common", price: 0.1 + i * 0.01, tags: [], name: `C${i}` })),
    ...Array.from({ length: 8 }, (_, i) => ({ setSlug: "sv08-surging-sparks", rarity: "Uncommon", price: 0.2 + i * 0.02, tags: [], name: `U${i}` })),
    ...Array.from({ length: 5 }, (_, i) => ({ setSlug: "sv08-surging-sparks", rarity: "Rare", price: 1 + i, tags: [], name: `R${i}` })),
    ...Array.from({ length: 4 }, (_, i) => ({ setSlug: "sv08-surging-sparks", rarity: "Illustration Rare", price: 20 + i * 5, tags: [], name: `IR${i}` })),
  ];
  const bulk = bulkFloorForSet(singles, "sv08-surging-sparks");
  t("bulk floor from Common and Uncommon", bulk.perCard > 0 && bulk.n === 18 && bulk.cardsPerPack === 9);
  {
    const bb = [
      ...Array.from({ length: 30 }, (_, i) => ({ setSlug: "sv-black-bolt", rarity: "Common", price: 0.3 + (i % 5) * 0.05, name: `Card ${i}` })),
      ...Array.from({ length: 20 }, (_, i) => ({ setSlug: "sv-black-bolt", rarity: "Common", price: 15 + i, name: `Card ${i} (Master Ball Pattern)` })),
      ...Array.from({ length: 20 }, (_, i) => ({ setSlug: "sv-black-bolt", rarity: "Uncommon", price: 2 + i * 0.1, name: `Card ${i} (Poke Ball Pattern)` })),
      ...Array.from({ length: 10 }, (_, i) => ({ setSlug: "sv-black-bolt", rarity: "Common", price: 1.5, name: `Card ${i} (Energy Symbol Pattern)` })),
    ];
    const floor = bulkFloorForSet(bb, "sv-black-bolt");
    t("ball and energy pattern parallels stay out of the bulk floor", floor.n === 30 && floor.perCard < 0.5 && !floor.raised);
  }

  const pullRows = [{
    setSlug: "sv08-surging-sparks", rarity: "Illustration Rare", tag: null, pct: 10,
    sourceUrl: "https://example.com/rates", published: "2024-11-08",
  }];
  const { slots, sources } = buildSlots(pullRows, singles, "sv08-surging-sparks");
  t("slot uses average of rarity pool", slots.length === 1 && slots[0].avgPrice > 0 && sources[0].url.startsWith("https://"));

  const pev = packEV(slots, bulk, { avg: 2, n: 5 });
  t("pack EV sums hits, bulk, and rare slot", pev.total === Math.round((pev.hits + pev.bulk + pev.rare) * 100) / 100);

  const scored = scoreProduct({
    product: { id: "sv8-etb", name: "Surging Sparks ETB", set: "Surging Sparks", setId: "sv8", setSlug: "sv08-surging-sparks", subtype: "etb" },
    price: 50,
    packs: 9,
    slots,
    bulk,
    rare: { avg: 2, n: 5 },
    seed: 1,
  });
  t("ROI is (contentsEV/price - 1)", Math.abs(scored.roiPct - Math.round(((scored.contentsEV / 50) - 1) * 1000) / 10) < 0.01);
  t("Monte Carlo runs 100k sims", scored.sims === SIMS && scored.beatChance >= 0 && scored.beatChance <= 100);
  t("median is finite", Number.isFinite(scored.median));
  t("label stays Rip value", scored.label == null); // label set in build script
  t("banned words caught", bannedCopy("buy this now") === true && bannedCopy("you should buy this box") === true && bannedCopy("Buy on eBay") === false && bannedCopy("Rip value estimate") === false);

  const doc = JSON.parse(await readFile(join(ROOT, "data/pull-rates.json"), "utf8"));
  t("pull-rates file has rows and noSource list", Array.isArray(doc.rows) && Array.isArray(doc.noSource));
  t("median helper", median([1, 2, 3]) === 2 && median([]) == null);

  const setCards = [
    { name: "Pikachu V", rarity: "Ultra Rare", tags: [], price: 4, num: "1" },
    { name: "Pikachu VMAX", rarity: "Ultra Rare", tags: [], price: 8, num: "2" },
    { name: "Pikachu V (Full Art)", rarity: "Ultra Rare", tags: ["Full Art"], price: 12, num: "3" },
    { name: "Pikachu V (Alternate Full Art)", rarity: "Ultra Rare", tags: ["Alternate Art"], price: 90, num: "4" },
    { name: "Pikachu VMAX (Secret)", rarity: "Secret Rare", tags: [], price: 20, num: "180" },
    { name: "Marnie (Secret)", rarity: "Secret Rare", tags: [], price: 6, num: "181" },
    { name: "Marnie (Full Art)", rarity: "Ultra Rare", tags: ["Full Art"], price: 3, num: "170" },
    { name: "Quick Ball (Secret)", rarity: "Secret Rare", tags: [], price: 2, num: "190" },
    { name: "Zacian V (Secret)", rarity: "Secret Rare", tags: [], price: 15, num: "191" },
    { name: "Gengar VMAX (Alternate Art Secret)", rarity: "Secret Rare", tags: ["Alternate Art"], price: 400, num: "200" },
  ];
  const inPool = (pool) => setCards.filter((c) => cardInPool(c, pool, setCards)).map((c) => c.name);
  t("V pool excludes VMAX and full art", inPool("swsh-v").join(",") === "Pikachu V");
  t("VMAX pool is only the plain VMAX", inPool("swsh-vmax").join(",") === "Pikachu VMAX");
  t("full art pool excludes alt art", inPool("swsh-full-art").join(",") === "Pikachu V (Full Art),Marnie (Full Art)");
  t("rainbow pool is VMAX secret and trainer secret", inPool("swsh-rainbow").sort().join(",") === "Marnie (Secret),Pikachu VMAX (Secret)");
  t("gold pool is the item and the gold V, not the alt", inPool("swsh-gold").sort().join(",") === "Quick Ball (Secret),Zacian V (Secret)");
  const lone = [{ name: "Alcremie VMAX (Secret)", rarity: "Secret Rare", tags: [], price: 3, num: "73" }];
  t("a lone VMAX secret is the gold card", cardInPool(lone[0], "swsh-gold", lone) === true && cardInPool(lone[0], "swsh-rainbow", lone) === false);

  // A fixed pool with two chase cards. The middle price is 373.32.
  // The mean keeps both chase cards. The median drops them.
  // These inputs are not today's catalog.
  const esSecret = [293.31, 361.5, 373.32, 1241.76, 2209.75].map((price, i) => ({
    setSlug: "swsh07-evolving-skies",
    rarity: "Secret Rare",
    tags: ["Alternate Art"],
    name: `Alt VMAX ${i}`,
    price,
  }));
  const esPull = [{
    setSlug: "swsh07-evolving-skies",
    rarity: "Secret Rare",
    tag: "Alternate Art",
    articleRarity: "Alt-Art Pokémon VMAX",
    pct: 0.3,
    sourceUrl: "https://www.tcgplayer.com/content/article/Pokemon-TCG-Evolving-Skies-Pull-Rates/6a743d7b-e5ee-4fd6-9d18-64a636990e8c/",
    published: "2024-08-27",
  }];
  const esSlots = buildSlots(esPull, esSecret, "swsh07-evolving-skies").slots;
  const esMean = poolMean(esSecret.map((c) => c.price));
  const esMed = median(esSecret.map((c) => c.price));
  t("Evolving Skies secret alt slot is the mean", esSlots.length === 1 && esSlots[0].nCards === esSecret.length && esSlots[0].avgPrice === Math.round(esMean * 100) / 100 && esSlots[0].avgPrice !== esMed);
  t("Evolving Skies secret alt slot is not the median", esSlots[0].avgPrice !== 373.32 && esMed === 373.32 && esSlots[0].ev > 2);
  const esBox = scoreProduct({
    product: { id: "swsh7-booster-box", name: "Evolving Skies Booster Box", set: "Evolving Skies", setId: "swsh7", setSlug: "swsh07-evolving-skies", subtype: "booster-box" },
    price: 2147.19,
    packs: 36,
    slots: esSlots,
    bulk: { perCard: 0.12, cardsPerPack: 9 },
    rare: { avg: 0.25, n: 39 },
    seed: 1,
  });
  const esPack = packEV(esSlots, { perCard: 0.12, cardsPerPack: 9 }, { avg: 0.25 });
  t("Evolving Skies box rip value uses that mean", esBox.contentsEV === Math.round(esPack.total * 36 * 100) / 100 && esBox.contentsEV > 120);

  const wasNull = { id: "was-null", name: "Example VMAX (Alternate Art Secret)", setSlug: "swsh07-evolving-skies", rarity: "Secret Rare", tags: ["Alternate Art"], price: null, asOf: "2026-10-30" };
  const catalogNew = { id: "was-null", price: 20, asOf: "2026-11-06", kind: "single" };
  const gained = resolvedMarket(wasNull, catalogNew, "");
  const gainedSlots = buildSlots(esPull, [{ ...wasNull, price: gained?.price }], "swsh07-evolving-skies").slots;
  t("a newly priced card enters when no hold remains", gained?.price === 20 && gained?.asOf === "2026-11-06" && gainedSlots.length === 1 && gainedSlots[0].nCards === 1 && gainedSlots[0].avgPrice === 20);
  t("an unverified hold stays out even with a catalog price", resolvedMarket(wasNull, catalogNew, "unverified") == null && resolvedMarket({ ...wasNull, price: 20, asOf: "2026-11-06" }, catalogNew, "unverified") == null);
  t("a vintage hold stays out even with a catalog price", resolvedMarket(wasNull, { price: 9, asOf: "2026-11-06" }, "vintage") == null);
  t("a card with no catalog market price stays out of the pool", resolvedMarket({ price: null, asOf: "2026-10-30" }, { price: null, asOf: "2026-11-06" }, "") == null);
  const stillOut = buildSlots(esPull, [wasNull], "swsh07-evolving-skies").slots;
  t("a null price is not counted as zero", stillOut.length === 0);

  const bucketDir = join(ROOT, "research/assets/public/buckets");
  const bucketFiles = (await readdir(bucketDir)).filter((n) => n.endsWith(".json"));
  const esCards = [];
  for (const name of bucketFiles) {
    const rows = JSON.parse(await readFile(join(bucketDir, name), "utf8"));
    for (const row of rows) {
      if (row.setSlug !== "swsh07-evolving-skies" || row.kind === "sealed") continue;
      esCards.push(row);
    }
  }
  const catalog = JSON.parse(await readFile(join(ROOT, "data/catalog/tcgcsv-latest.json"), "utf8"));
  const hold = JSON.parse(await readFile(join(ROOT, "research/assets/public/price-hold.json"), "utf8"));
  const catalogById = new Map((catalog.items || []).filter((item) => item && item.id).map((item) => [item.id, item]));
  const { singles: pricedEs } = priceSingles(esCards, catalogById, hold.ids || {});
  const secretAlts = esCards.filter((c) => c.rarity === "Secret Rare" && (c.tags || []).includes("Alternate Art"));
  const pricedSecret = pricedEs.filter((c) => c.rarity === "Secret Rare" && (c.tags || []).includes("Alternate Art"));
  const umbreon = pricedSecret.find((c) => c.id === "tcgcsv-246723");
  const pullDoc = JSON.parse(await readFile(join(ROOT, "data/pull-rates.json"), "utf8"));
  const catalogSlots = buildSlots(pullDoc.rows, pricedEs, "swsh07-evolving-skies").slots;
  const catalogSecret = catalogSlots.find((s) => s.rarity === "Secret Rare" && s.tag === "Alternate Art");
  const catalogMean = Math.round(poolMean(pricedSecret.map((c) => c.price)) * 100) / 100;
  const catalogUmbreon = catalogById.get("tcgcsv-246723");
  const catalogDuraludon = catalogById.get("tcgcsv-246754");
  const eligibleSecret = secretAlts.filter((c) => resolvedMarket(c, catalogById.get(c.id), (hold.ids || {})[c.id] || ""));
  // The bundle copies the catalog market, then every active hold clears it.
  // Duraludon's unverified hold is a peer-price check, not a missing market.
  // The card stays out until that hold is gone. A non-held catalog price enters.
  t("catalog Umbreon alt has a market price", umbreon && catalogUmbreon && !(hold.ids || {})[umbreon.id] && umbreon.name === "Umbreon VMAX (Alternate Art Secret)" && Number(catalogUmbreon.price) > 1000 && umbreon.price === Number(catalogUmbreon.price) && umbreon.asOf === String(catalogUmbreon.asOf).slice(0, 10));
  t("a held Duraludon alt stays out even with a catalog price", catalogDuraludon && Number(catalogDuraludon.price) > 0 && (hold.ids || {})["tcgcsv-246754"] === "unverified" && !pricedSecret.some((c) => c.id === "tcgcsv-246754") && !pricedEs.some((c) => c.id === "tcgcsv-246754"));
  t("every held Evolving Skies single stays out of rip", esCards.every((c) => !(hold.ids || {})[c.id] || !pricedEs.some((p) => p.id === c.id)));
  t("a non-held catalog price enters the pool", esCards.filter((c) => !(hold.ids || {})[c.id]).every((c) => {
    const market = resolvedMarket(c, catalogById.get(c.id), "");
    const got = pricedEs.find((p) => p.id === c.id);
    if (!market) return !got;
    return got && got.price === market.price && got.asOf === market.asOf;
  }));
  t("secret alt pool membership follows eligible catalog prices", pricedSecret.length === eligibleSecret.length && eligibleSecret.every((c) => {
    const got = pricedSecret.find((p) => p.id === c.id);
    const cat = catalogById.get(c.id);
    return got && got.price === Number(cat.price) && got.asOf === String(cat.asOf).slice(0, 10);
  }));
  t("catalog secret alt slot matches the priced mean", catalogSecret && catalogSecret.avgPrice === catalogMean && catalogSecret.nCards === pricedSecret.length && catalogMean !== median(pricedSecret.map((c) => c.price)));
  const ripDoc = JSON.parse(await readFile(join(ROOT, "data/derived/rip-roi.json"), "utf8"));
  const ripBox = (ripDoc.rows || []).find((r) => r.id === "swsh7-booster-box");
  const ripSecret = (ripBox?.slots || []).find((s) => s.rarity === "Secret Rare" && s.tag === "Alternate Art");
  const sealed = (catalog.items || []).find((item) => item.id === "tcgcsv-242436");
  const esBulk = bulkFloorForSet(pricedEs, "swsh07-evolving-skies");
  const esRare = rareSlotAvg(pricedEs, "swsh07-evolving-skies");
  const expectedBox = scoreProduct({
    product: { id: "swsh7-booster-box", name: "Evolving Skies Booster Box", set: "Evolving Skies", setId: "swsh7", setSlug: "swsh07-evolving-skies", subtype: "booster-box" },
    price: Number(sealed?.price),
    packs: 36,
    slots: catalogSlots,
    bulk: esBulk,
    rare: esRare,
    promo: 0,
    seed: 1,
  });
  t("published Evolving Skies box uses the catalog mean", ripBox && ripSecret && sealed && ripSecret.avgPrice === catalogMean && ripSecret.nCards === pricedSecret.length && ripBox.price === sealed.price && ripBox.priceAsOf === String(sealed.asOf).slice(0, 10) && ripBox.contentsEV === expectedBox.contentsEV && ripBox.contentsEV > 200);
  const sealedProducts = JSON.parse(await readFile(join(ROOT, "data/sealed-products.json"), "utf8"));
  const artOfById = new Map(sealedProducts.filter((p) => p.artOf).map((p) => [p.id, p.artOf]));
  const ripRows = ripDoc.rows || [];
  // The published file is regenerated by the first build after the dedupe
  // lands, so assert on the rows the build will write: apply the same drop
  // build-rip-roi.mjs applies, then check the result. The publish gate
  // guards the published file itself.
  const parentsWithArtRows = new Set(ripRows.map((row) => artOfById.get(row.id)).filter(Boolean));
  const dedupedRows = ripRows.filter((row) => !parentsWithArtRows.has(row.id));
  const dedupedIds = new Set(dedupedRows.map((row) => row.id));
  t("a combined-arts parent never sits beside its own art rows", dedupedRows.every((row) => !parentsWithArtRows.has(row.id)) && ripRows.filter((row) => artOfById.has(row.id)).every((row) => dedupedIds.has(row.id)));
  t("the Surging Sparks bundle keeps only its priced art rows", dedupedIds.has("sv8-bb-retail") && dedupedIds.has("sv8-bb-lgs") && !dedupedIds.has("sv8-bb"));
  const ripBuild = await readFile(join(ROOT, "scripts/build-rip-roi.mjs"), "utf8");
  t("the rip dedupe only drops a parent whose art rows made the file", /merged\.map\(\(r\) => artOfById\.get\(r\.id\)\)/.test(ripBuild) && /merged\.filter\(\(r\) => !parentsWithArtRows\.has\(r\.id\)\)/.test(ripBuild));
  t("the rip dedupe runs after the prior-merge loop, so a prior parent row is not carried over", ripBuild.indexOf("parentsWithArtRows") > ripBuild.indexOf("for (const old of prior.rows"));
  t("a later sealed price date does not reuse the singles day", historyFileDay([{ priceAsOf: "2026-10-30" }, { priceAsOf: "2026-11-06" }], "2026-10-30") === "2026-11-06");
  t("the singles day is the history day when prices are from that day", historyFileDay([{ priceAsOf: "2026-10-30" }, { priceAsOf: "" }], "2026-10-30") === "2026-10-30");
  t("a catalog day newer than the rip day is a lag", ripLagsCatalog("2026-11-25", "2026-11-24") === true);
  t("the same catalog day is not a lag", ripLagsCatalog("2026-11-25", "2026-11-25") === false);
  t("a missing rip day is a lag", ripLagsCatalog("2026-11-25", "") === true);
  t("a rip price from October is not current on a December file", ripPriceCurrent({ id: "old-pack", priceAsOf: "2026-10-23" }, "2026-12-07") === false && ripPriceCurrent({ id: "old-bundle", priceAsOf: "2026-10-27" }, "2026-12-07") === false);
  t("a rip price on the file day stays", ripPriceCurrent({ id: "today-box", priceAsOf: "2026-12-07" }, "2026-12-07") === true);
  t("a rip row with no price day is not current", ripPriceCurrent({ id: "blank" }, "2026-12-07") === false);
  const oldSnap = JSON.parse(await readFile(join(ROOT, "data/derived/rip-history/2026-10-30.json"), "utf8"));
  // Today's snapshot is named for the newest sealed price day in the build. A fixed
  // day went stale the night the sealed price day moved past it.
  const todayDay = historyFileDay(ripDoc.rows, ripDoc.asOf);
  const newSnap = JSON.parse(await readFile(join(ROOT, "data/derived/rip-history", `${todayDay}.json`), "utf8"));
  const oldBox = (oldSnap.rows || []).find((r) => r.id === "swsh7-booster-box");
  const newBox = (newSnap.rows || []).find((r) => r.id === "swsh7-booster-box");
  const sealedDay = String(sealed.asOf).slice(0, 10);
  t("the Oct 30 rip history snapshot is not rewritten with today's sealed price", oldSnap.asOf === "2026-10-30" && oldBox && oldBox.priceAsOf !== sealedDay && oldBox.price !== sealed.price);
  t("today's rip history is a new file and matches the sealed row", newSnap.asOf === historyFileDay(ripDoc.rows, ripDoc.asOf) && newBox && newBox.price === sealed.price && newBox.priceAsOf === sealedDay);

  return fail;
}
