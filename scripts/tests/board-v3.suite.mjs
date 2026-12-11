import { cleanCopy, eraOf, laggingFor, groupClimbReads, listingReads, newsReads, releaseReads, rotationSetReads, rotationPhrase, mixBoard, isPriceRead, buildSealedLag, sealedEra, fillSlots, fitBoard, PRICE_SHARE_MAX, keepPriceRead, keepReleaseRead, priceBoardDay, loadRawProducts, buildCardLag, breadthReads, setBreadthReads } from "../lib/board-mix.mjs";
import { gzipSync } from "node:zlib";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function run() {
  let fail = 0;
  const t = (name, cond) => { if (cond) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };

  t("advice phrases are caught", !cleanCopy("buy now") && !cleanCopy("you should sell") && !cleanCopy("load up on boxes") && !cleanCopy("a \u2014 b"));
  t("shopping words pass", cleanCopy("Buy on eBay") && cleanCopy("a play here") && cleanCopy("price target") && cleanCopy("Shop the set"));
  t("thin-market triple is dropped", keepPriceRead({ readKind: "sealed", headline: "Since Sep 26, X went from $10.00 to $35.00, up 250%.", price: 35 }) === false);
  t("a normal 8% move is kept", keepPriceRead({ readKind: "sealed", headline: "Since Sep 26, X went from $300.96 to $326.03, up 8.3%.", price: 326.03 }) === true);
  t("em dash is caught", !cleanCopy("a \u2014 b"));
  t("era from TCGplayer group", eraOf("SWSH07: Evolving Skies") === "SWSH" && eraOf("SM - Dragon Majesty") === "SM" && eraOf("SV09: Journey Together") === "SV" && eraOf("Base Set") === "");
  t("sealed era from set id", sealedEra("swsh7") === "SWSH" && sealedEra("sv3pt5") === "SV" && sealedEra("base1") === "");

  const card = { id: 1, from: 10, to: 20, kind: "SIR", era: "SV", group: "A" };
  const pool = [card,
    { id: 2, from: 20, to: 20.1, kind: "SIR", era: "SV", group: "A" },
    { id: 3, from: 30, to: 30, kind: "SIR", era: "SV", group: "B" },
    { id: 4, from: 20, to: 20, kind: "IR", era: "SV", group: "A" },
    { id: 5, from: 20, to: 20, kind: "SIR", era: "SWSH", group: "C" },
    { id: 6, from: 10, to: 15, kind: "SIR", era: "SV", group: "A" }];
  const lag = laggingFor(card, pool);
  t("lagging keeps same kind and era only, same set first", lag.map((p) => p.id).join(",") === "2,3");
  t("lagging never includes a mover", !lag.some((p) => p.id === 6));
  t("lagging caps at 6", laggingFor(card, Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, from: 9, to: 9, kind: "SIR", era: "SV", group: "A" }))).length === 6);

  const up = Array.from({ length: 4 }, (_, i) => ({ id: 10 + i, name: `Up${i}`, group: "G", from: 10, to: 12, kind: "SIR", era: "SV" }));
  const flat = [{ id: 20, name: "Flat", group: "G", from: 11, to: 11, kind: "SIR", era: "SV" }];
  const climbs = groupClimbReads([...up, ...flat], { start: "2026-10-05", end: "2026-10-12" });
  t("group climb names the flat id with both dates", climbs.length === 1 && climbs[0].headline.includes("Not moved yet: Flat") && climbs[0].headline.includes("Oct 5 to Oct 12"));
  t("group climb needs 4 up", groupClimbReads([...up.slice(0, 3), ...flat], { start: "2026-10-05", end: "2026-10-12" }).length === 0);

  const lc = { skippedParents: ["sv5-etb"], products: [
    { id: "a", name: "A Box", listingsCounted: { n: 168, date: "2026-10-10", prev: { n: 212, date: "2026-10-03" } } },
    { id: "sv5-etb", name: "Shared", listingsCounted: { n: 10, date: "2026-10-10", prev: { n: 90, date: "2026-10-03" } } },
    { id: "b", name: "Small", listingsCounted: { n: 3, date: "2026-10-10", prev: { n: 9, date: "2026-10-03" } } }] };
  const lr = listingReads(lc);
  t("listing line is stated exactly", lr.length === 1 && lr[0].headline.includes("eBay listings 212 to 168 (Oct 3 to Oct 10)"));
  t("listing lines never say supply alone", !lr.some((r) => /\bsupply\b/i.test(r.headline)));

  const news = { filters: { news: { items: [
    { title: "x", titleEn: "Japan: New deck", originalTitle: "y", language: "ja", region: "jp", url: "u1", date: "2026-10-11", source: "Pokémon Card (Japan)" },
    { title: "untranslated", language: "zh", region: "cn", url: "u2", date: "2026-10-11", source: "CN" },
    { title: "EN item", url: "u3", date: "2026-10-12", source: "Siliconera" }] } } };
  const nr = newsReads(news, "2026-10-12");
  t("translated news names the country, untranslated is skipped", nr.length === 2 && nr[0].headline.startsWith("Japan:") && !nr.some((r) => r.url === "u2"));

  const rel = releaseReads({ releases: [
    { name: "JP: Thing", date: "2026-10-16", source: "s", checked: "2026-10-09", market: { id: "jp-thing", name: "Japan: Thing", price: 12.5, date: "2026-10-12" } },
    { name: "JP: Thing copy", date: "2026-10-18", source: "s", checked: "2026-10-09", market: { id: "jp-thing", name: "Japan: Thing", price: 13, date: "2026-10-12" } },
    { name: "No Price Deck", date: "2026-10-20", source: "s", checked: "2026-10-09" },
    { name: "Old", date: "2026-01-01", source: "s", checked: "x" },
  ] }, "2026-10-12");
  t("release reads are upcoming only, country named", rel.length === 1 && rel[0].headline.startsWith("Japan: Thing is out Oct 16"));
  t("a release with no price is not published", !rel.some((r) => /No price/i.test(r.headline) || r.name === "No Price Deck"));
  t("one product id is one release read", rel.length === 1 && rel[0].sku === "jp-thing" && /\$12\.50/.test(rel[0].headline));

  const price = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, headline: "p" }));
  const fresh = Array.from({ length: 9 }, (_, i) => ({ id: `f${i}`, headline: "f", board: "v3", family: i % 2 ? "news" : "fact" }));
  const board = mixBoard(price, fresh, "2026-10-12");
  const share = board.filter(isPriceRead).length / board.length;
  t("price reads are at most one third of the board", share <= PRICE_SHARE_MAX + 1e-9);
  t("mix is the same for the same day", JSON.stringify(mixBoard(price, fresh, "2026-10-12")) === JSON.stringify(board));
  const spilled = fillSlots([
    { id: "m1", readKind: "mixed" },
    { id: "n1", readKind: "newsline" },
    { id: "n2", readKind: "newsline" },
  ], [{ kind: "rip", n: 2 }, { kind: "mixed", n: 1 }]);
  t("an empty kind hands its slots to the next kind", spilled.map((r) => r.id).join(",") === "m1,n1,n2");
  const fitted = fitBoard(Array.from({ length: 50 }, (_, i) => ({ id: `p${i}` })), Array.from({ length: 20 }, (_, i) => ({ id: `f${i}`, readKind: "newsline", board: "v3" })), { maxBoard: 30 });
  const fittedShare = fitted.price.length / (fitted.price.length + fitted.fresh.length);
  t("fit keeps the board inside the cap and the price share", fitted.price.length + fitted.fresh.length <= 30 && fittedShare <= PRICE_SHARE_MAX + 1e-9);

  const sealed = buildSealedLag({
    products: [{ id: "a", name: "A", subtype: "booster-box", setId: "swsh7" }, { id: "b", name: "B", subtype: "booster-box", setId: "swsh9" }, { id: "c", name: "C", subtype: "etb", setId: "swsh9" }, { id: "swsh7-etb", name: "Shared", subtype: "booster-box", setId: "swsh7" }],
    histories: new Map([["a", [{ date: "2026-10-05", market: 100 }, { date: "2026-10-12", market: 130 }]], ["b", [{ date: "2026-10-05", market: 200 }, { date: "2026-10-12", market: 201 }]], ["c", [{ date: "2026-10-05", market: 50 }, { date: "2026-10-12", market: 50 }]], ["swsh7-etb", [{ date: "2026-10-05", market: 99 }, { date: "2026-10-12", market: 99 }]]]),
    start: "2026-10-05", end: "2026-10-12" });
  t("sealed lag keeps product type and skips shared-art parents", sealed.risers.a && sealed.risers.a.lagging.map((x) => x.id).join(",") === "b");
  const withV = groupClimbReads([...up, ...flat], { start: "2026-10-05", end: "2026-10-12" })[0];
  t("climb wordings use the same numbers and pass the copy rules", withV.variants.length >= 2 && withV.variants.every((v) => cleanCopy(v) && v.includes("Flat") && v.includes("Oct 5")));
  t("release wordings pass the copy rules", rel[0].variants.length === 2 && rel[0].variants.every(cleanCopy) && rel[0].variants.every((v) => /\$12\.50/.test(v)));
  {
    const seen = new Set();
    const priced = { readKind: "release", sku: "mega-greninja-ex-league-battle-deck", headline: "Mega Greninja ex League Battle Deck is out Nov 13, 0 days from Nov 13. Mega Greninja ex League Battle Deck is listed at $44.00 on TCGplayer (Nov 13)." };
    const bare = { readKind: "release", sku: "mega-greninja-ex-league-battle-deck", headline: "Mega Greninja ex League Battle Deck is dated Nov 13 on the release file (checked Nov 13). No price on this line." };
    const other = { readKind: "deep", sku: "tcgcsv-1", headline: "A price read stays." };
    t("a no-price release does not publish", keepReleaseRead(bare, seen) === false && seen.size === 0);
    t("the same product id publishes once", keepReleaseRead(priced, seen) === true && keepReleaseRead(priced, seen) === false);
    t("a non-release read is left alone", keepReleaseRead(other, seen) === true);
  }
  {
    const root = await mkdtemp(join(tmpdir(), "board-day-"));
    await mkdir(join(root, "data/catalog"), { recursive: true });
    await mkdir(join(root, "research/assets/public/feed"), { recursive: true });
    await writeFile(join(root, "research/assets/public/feed/catalogue.json"), JSON.stringify({ asOf: "2026-11-13" }));
    await writeFile(join(root, "data/catalog/tcgcsv-latest.json"), JSON.stringify({ asOf: "2026-11-14" }));
    await writeFile(join(root, "data/sealed-prices.json"), JSON.stringify({ updatedAt: "2026-11-14T12:40:27.302Z" }));
    const lines = [];
    const orig = console.log;
    console.log = (...args) => { lines.push(args.join(" ")); };
    let stayed = "";
    try { stayed = await priceBoardDay(root, "2026-11-13"); }
    finally { console.log = orig; }
    t("the stamp stays on the catalogue day when sealed prices are newer", stayed === "2026-11-13" && lines.some((line) => line.includes("stays 2026-11-13") && line.includes("data/sealed-prices.json 2026-11-14")));
    const matched = await mkdtemp(join(tmpdir(), "board-day-"));
    await mkdir(join(matched, "research/assets/public/feed"), { recursive: true });
    await mkdir(join(matched, "data"), { recursive: true });
    await writeFile(join(matched, "research/assets/public/feed/catalogue.json"), JSON.stringify({ asOf: "2026-11-14" }));
    await writeFile(join(matched, "data/sealed-prices.json"), JSON.stringify({ updatedAt: "2026-11-14T12:40:27.302Z" }));
    const quiet = [];
    console.log = (...args) => { quiet.push(args.join(" ")); };
    let same = "";
    try { same = await priceBoardDay(matched, "2026-11-13"); }
    finally { console.log = orig; }
    t("matching catalogue and sealed days stamp that day and do not log", same === "2026-11-14" && quiet.length === 0);
    const older = await mkdtemp(join(tmpdir(), "board-day-"));
    t("with no price file the reads stamp is the fallback", await priceBoardDay(older, "2026-11-13") === "2026-11-13");
    const ahead = await mkdtemp(join(tmpdir(), "board-day-"));
    await mkdir(join(ahead, "data"), { recursive: true });
    await writeFile(join(ahead, "data/sealed-prices.json"), JSON.stringify({ updatedAt: "2026-11-14T12:40:27.302Z" }));
    const aheadLog = [];
    console.log = (...args) => { aheadLog.push(args.join(" ")); };
    let held = "";
    try { held = await priceBoardDay(ahead, "2026-11-13"); }
    finally { console.log = orig; }
    t("with no catalogue a newer sealed file does not move the reads stamp", held === "2026-11-13" && aheadLog.some((line) => line.includes("stays 2026-11-13")));
    const sets = rotationSetReads({ asOf: "2026-08-24", sets: [{ name: "SV03: Obsidian Flames", slug: "obsidian-flames", mark: "G", status: "Rotated april 10, 2026" }] }, "2026-11-14");
    t("a rotated set line capitalizes the month", rotationPhrase("Rotated april 10, 2026") === "rotated April 10, 2026" && sets.length === 1 && sets[0].headline.includes("rotated April 10, 2026") && !/april/.test(sets[0].headline));
    await rm(root, { recursive: true, force: true });
    await rm(matched, { recursive: true, force: true });
    await rm(older, { recursive: true, force: true });
    await rm(ahead, { recursive: true, force: true });
  }
  {
    // Raw products store only the groups that changed. The board pool must
    // read every group from the day the manifest names. Fake ids and prices.
    const root = await mkdtemp(join(tmpdir(), "board-raw-"));
    const raw = join(root, "data/history/tcgcsv-daily/raw");
    const gz = (rows) => gzipSync(rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
    const card = (id, gid, rarity) => ({ _groupId: gid, productId: id, groupId: gid, name: `Card ${id}`, extendedData: [{ name: "Rarity", value: rarity }, { name: "Number", value: `${id}/99` }] });
    const groups = [{ groupId: 1, name: "SV01: Fake Set One" }, { groupId: 2, name: "SV02: Fake Set Two" }];
    await mkdir(join(raw, "2026-01-01"), { recursive: true });
    await mkdir(join(raw, "2026-01-02"), { recursive: true });
    await writeFile(join(raw, "2026-01-01/groups.ndjson.gz"), gz(groups));
    await writeFile(join(raw, "2026-01-01/products.ndjson.gz"), gz([card(11, 1, "Ultra Rare"), card(12, 1, "Ultra Rare"), card(21, 2, "Ultra Rare")]));
    await writeFile(join(raw, "2026-01-01/manifest.json"), JSON.stringify({ date: "2026-01-01", productGroups: { 1: { day: "2026-01-01", count: 2 }, 2: { day: "2026-01-01", count: 1 } } }));
    await writeFile(join(raw, "2026-01-02/groups.ndjson.gz"), gz(groups));
    await writeFile(join(raw, "2026-01-02/products.ndjson.gz"), gz([card(21, 2, "Ultra Rare"), card(22, 2, "Ultra Rare")]));
    await writeFile(join(raw, "2026-01-02/manifest.json"), JSON.stringify({ date: "2026-01-02", productGroups: { 1: { day: "2026-01-01", count: 2 }, 2: { day: "2026-01-02", count: 2 } } }));
    const got = await loadRawProducts(root);
    t("raw products read every group from the day its manifest names", got && got.day === "2026-01-02" && got.products.size === 4 && got.products.get(11)?.group === "SV01: Fake Set One" && got.products.get(22)?.group === "SV02: Fake Set Two");
    const day = (date, rows) => ({ date, prices: rows.map(([id, market]) => ({ id, market })) });
    const pool = buildCardLag({ startDoc: day("2025-12-26", [[11, 10], [12, 10], [21, 10], [22, 10]]), endDoc: day("2026-01-02", [[11, 12], [12, 10], [21, 10], [22, 10]]), products: got.products, start: "2025-12-26", end: "2026-01-02" }).pool;
    t("the board pool counts both sets, not only the set that changed tonight", pool.length === 4 && new Set(pool.map((p) => p.group)).size === 2);
    const big = Array.from({ length: 60 }, (_, i) => ({ id: i, from: 10, to: i < 5 ? 12 : i < 9 ? 8 : 10.5, group: "G", kind: "Ultra Rare", era: "SV" }));
    const breadth = breadthReads(big, { start: "2025-12-26", end: "2026-01-02" });
    t("breadth counts the pool it was given", breadth.length === 1 && breadth[0].receipt.priced === 60 && breadth[0].receipt.up === 5 && breadth[0].receipt.down === 4);
    t("breadth names the middle band and the buckets sum", (() => {
      const rec = breadth[0].receipt;
      const h = breadth[0].headline;
      const sum = rec.up + rec.down + rec.flat + rec.mid + rec.unread;
      return /The rest moved 3% to 8%, or less than \$1 \(51\)/.test(h) && h.includes("5 went up 8% or more") && !/\b51 barely\b/.test(h) && rec.mid === 51 && rec.unread === 0 && sum === rec.priced;
    })());
    const hole = big.concat([{ id: "none", from: 0, to: 12, group: "G" }]);
    const holed = breadthReads(hole, { start: "2025-12-26", end: "2026-01-02" });
    t("a card with no start price is its own bucket and the buckets still sum", (() => {
      const rec = holed[0] && holed[0].receipt;
      return !!rec && rec.unread === 1 && holed[0].headline.includes("1 had no reading") && rec.up + rec.down + rec.flat + rec.mid + rec.unread === rec.priced;
    })());
    const allSharp = Array.from({ length: 60 }, (_, i) => ({ id: i, from: 10, to: i < 30 ? 12 : 8, group: "G", kind: "Ultra Rare", era: "SV" }));
    const sharp = breadthReads(allSharp, { start: "2025-12-26", end: "2026-01-02" });
    t("breadth omits the middle sentence when every counted card is in an 8% bucket", sharp.length === 1 && sharp[0].receipt.up === 30 && sharp[0].receipt.down === 30 && !/the rest moved/.test(sharp[0].headline));
    const named = Array.from({ length: 60 }, (_, i) => ({ id: 1000 + i, name: `Card ${i}`, from: 10, to: i === 7 ? 20 : i === 3 ? 5 : i === 9 ? 13 : 10.2, group: "G", kind: "Ultra Rare", era: "SV" }));
    const withMovers = breadthReads(named, { start: "2025-12-26", end: "2026-01-02" });
    t("breadth names its three biggest movers with TCGplayer pictures", withMovers.length === 1 && withMovers[0].movers.length === 3 && withMovers[0].movers[0].name === "Card 7" && withMovers[0].movers[0].pctChange === 100 && withMovers[0].movers[0].image === "https://tcgplayer-cdn.tcgplayer.com/product/1007_in_400x400.jpg" && withMovers[0].movers[1].pctChange === -50);
    await writeFile(join(raw, "2026-01-02/manifest.json"), JSON.stringify({ date: "2026-01-02", productGroups: { 1: { day: "2026-01-01", count: 2 }, 2: { day: "2026-01-02", count: 2 }, 3: { day: "2025-12-31", count: 5 } } }));
    t("a group the manifest names but no file holds fails the pool closed", (await loadRawProducts(root)) === null);
    const old = await mkdtemp(join(tmpdir(), "board-raw-old-"));
    const oldRaw = join(old, "data/history/tcgcsv-daily/raw/2025-10-01");
    await mkdir(oldRaw, { recursive: true });
    await writeFile(join(oldRaw, "groups.ndjson.gz"), gz(groups));
    await writeFile(join(oldRaw, "products.ndjson.gz"), gz([card(11, 1, "Ultra Rare"), card(21, 2, "Ultra Rare")]));
    const legacy = await loadRawProducts(old);
    t("a night with no productGroups map reads its full products file", legacy && legacy.products.size === 2);
    await rm(root, { recursive: true, force: true });
    await rm(old, { recursive: true, force: true });
  }
  {
    // Fake set and prices: one card up 8% or more.
    const rows = Array.from({ length: 16 }, (_, i) => ({ id: i, group: "SV01: Fake Set", from: 10, to: i === 0 ? 12 : 10, kind: "Ultra Rare", era: "SV" }));
    const one = setBreadthReads(rows, { start: "2026-01-01", end: "2026-01-08" })[0];
    t("one riser reads 1 chase card, not 1 chase cards", Boolean(one && one.headline.includes("1 chase card up 8% or more") && !one.headline.includes("1 chase cards")));
    rows[1].to = 12;
    const two = setBreadthReads(rows, { start: "2026-01-01", end: "2026-01-08" })[0];
    t("two risers read 2 chase cards", Boolean(two && two.headline.includes("2 chase cards up 8% or more")));
    t("a set read names the cards priced on both dates and opens its own page", Boolean(two && two.headline.includes("16 chase cards priced on both dates") && two.href === "/feed/r/breadth-set-sv01-fake-set" && !String(two.href).includes("f=set")));
  }
  return fail;
}
