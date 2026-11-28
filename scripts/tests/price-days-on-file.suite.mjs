// The Catch'em Data tile counts every real dated price on file, not only the
// 30-day spark. Fake ids and prices only.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { priceDaysOnFile, pidOf } from "../lib/price-days-on-file.mjs";
import { clearReadThinCache } from "../lib/read-thin-data.mjs";
import { layeredPricePoints, priceCounts, stampSignalChips } from "../stamp-signal-chips.mjs";
import { dataTileSource } from "../lib/signal-chips.mjs";

const AS_OF = "2026-11-28";
const RULES = {
  max: 4,
  move: { flatAbs: 10, preferDays: [7, 21], slackDays: 1, minDays: 2 },
  confidence: { cuts: [3, 8], depth: { spanCuts: [7, 30, 60, 120], priceCuts: [5, 20, 40, 80] } },
  era: { vintageBefore: "2011-01-01" },
};
const FAKE_GUARD = { minRatio: 0.5, maxRatio: 2, minDays: 2 };

const iso = (offset) => new Date(Date.parse(`${AS_OF}T00:00:00Z`) - offset * 86400000).toISOString().slice(0, 10);
const put = async (root, rel, value) => {
  const path = join(root, rel);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, typeof value === "string" ? value : JSON.stringify(value));
};

// A fake archive day for every offset from 0 to 63, three days left out.
const MISSING = new Set([5, 17, 40]);
const OFFSETS = Array.from({ length: 64 }, (_, i) => i).filter((i) => !MISSING.has(i));

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "days-on-file-"));
  const pub = "research/assets/public";
  await put(root, `${pub}/buckets/00.json`, [
    { id: "tcgcsv-9001", kind: "sealed", pid: 9001, printing: "Normal" },
    { id: "tcgcsv-9002", kind: "single", pid: 9002, printing: "Holofoil" },
    { id: "tcgcsv-9003", kind: "single", pid: 9003, printing: "Normal" },
    // wrong pid for its id: never used
    { id: "tcgcsv-9005", kind: "single", pid: 1234, printing: "Normal" },
  ]);
  for (const off of OFFSETS) {
    const date = iso(off);
    await put(root, `data/history/tcgcsv-daily/${date}.json`, {
      date,
      prices: [
        { id: 9001, market: 50 + off, printing: "Normal" },
        { id: 9002, market: 10 + off, printing: "Holofoil" },
        { id: 9002, market: 99, printing: "Normal" },
        // two printings and no bucket row: must not be guessed
        { id: 9004, market: 7, printing: "Normal" },
        { id: 9004, market: 8, printing: "Holofoil" },
        // one printing and no bucket row: safe to use
        { id: 9006, market: 3 + off, printing: "Normal" },
        // its only bucket row names another product id, so it is not trusted
        { id: 9005, market: 4, printing: "Normal" },
        { id: 9005, market: 5, printing: "Holofoil" },
      ],
    });
  }
  // A sealed market file older than the daily archive, plus one shared day.
  await put(root, "data/history/tcgplayer-market/fake-pack.json", {
    id: "fake-pack",
    tcgplayerProductId: 9001,
    points: [
      { date: iso(70), market: 40 },
      { date: iso(66), market: 41 },
      { date: iso(0), market: 1 },
    ],
  });
  await put(root, "data/history/tcgplayer-market/other-pack.json", {
    id: "other-pack", tcgplayerProductId: 55555, points: [{ date: iso(80), market: 5 }],
  });
  await put(root, "data/history/tcgplayer-market/mapping.json", { entries: [] });
  return root;
}

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };
  const root = await fixture();
  try {
    t("only tcgcsv skus carry a product id", pidOf("tcgcsv-9001") === 9001 && pidOf("swsh11-pack") === 0 && pidOf("") === 0);

    const skus = new Set(["tcgcsv-9001", "tcgcsv-9002", "tcgcsv-9003", "tcgcsv-9004", "tcgcsv-9005", "tcgcsv-9006", "swsh11-pack"]);
    const days = await priceDaysOnFile(root, skus);
    const sealed = days.get("tcgcsv-9001") || [];
    t("a sealed sku takes the sealed market file and the archive together", sealed.length === OFFSETS.length + 2 && sealed[0][0] === iso(70));
    t("the days come back sorted and one per date", sealed.every((p, i) => i === 0 || p[0] > sealed[i - 1][0]));
    t("the daily archive wins a shared date", sealed.at(-1)[0] === iso(0) && sealed.at(-1)[1] === 50);
    t("a gap in the archive stays a gap", !sealed.some((p) => p[0] === iso(5)) && !sealed.some((p) => p[0] === iso(40)));
    const holo = days.get("tcgcsv-9002") || [];
    t("a single takes only the printing its bucket row names", holo.length === OFFSETS.length && holo.every((p) => p[1] !== 99));
    t("a sku with no archive rows gets nothing", !days.has("tcgcsv-9003"));
    t("a bucket row whose pid disagrees with its id names no printing", !days.has("tcgcsv-9005"));
    t("two printings and no bucket row are not guessed", !days.has("tcgcsv-9004"));
    t("one printing and no bucket row is used", (days.get("tcgcsv-9006") || []).length === OFFSETS.length);
    t("a non-tcgcsv sku gets nothing", !days.has("swsh11-pack"));
    t("a market file for another product is not borrowed", !sealed.some((p) => p[0] === iso(80)));

    // Layers: hist-long, archive, spark.
    const spark = OFFSETS.filter((o) => o <= 29).map((o) => [iso(o), 50 + o]).reverse();
    const merged = layeredPricePoints([[], sealed, spark], AS_OF);
    t("the archive extends a 30 day spark", merged.length === sealed.length && merged[0][0] === iso(70) && merged.at(-1)[0] === AS_OF);
    t("the spark wins a shared day", merged.find((p) => p[0] === iso(3))[1] === 53);
    const tripled = [[iso(60), 10], [iso(40), 20], [iso(31), 28]];
    const rising = layeredPricePoints([[], tripled, [[iso(30), 30], [AS_OF, 40]]], AS_OF);
    t("a real climb over the overlap is not read as a different printing", rising.length === 5);
    const old = [[iso(200), 5], [iso(190), 5]];
    const other = layeredPricePoints([old, [[iso(60), 40], [iso(30), 41], [AS_OF, 42]], []], AS_OF);
    t("a different printing at the join is dropped", other.length === 3 && other[0][0] === iso(60));
    const stale = layeredPricePoints([old, [[iso(60), 40], [iso(30), 41]], []], AS_OF);
    t("a dropped join with no price today leaves nothing", stale.length === 0);

    const counts = priceCounts([[iso(200), 5]], spark, AS_OF, sealed);
    t("counts take every layer once", counts.prices === new Set([iso(200), ...spark.map((p) => p[0]), ...sealed.map((p) => p[0])]).size && counts.since === iso(200));
    const cut = iso(30);
    const recentDates = new Set([...spark, ...sealed].map((p) => p[0]).filter((d) => d >= cut));
    t("recent counts only the last 30 days", counts.recent === recentDates.size && counts.recent < counts.prices);

    // End to end: a sealed sku with a long history file is not capped at the 30 day spark.
    const pub = "research/assets/public";
    const packed = OFFSETS.filter((o) => o <= 29).map((o) => `${o}:${50 + o}`).join(",");
    await put(root, `${pub}/sparks/00.json`, { asOf: AS_OF, rows: { "tcgcsv-9001": packed } });
    await put(root, `${pub}/reads.json`, {
      asOf: AS_OF,
      count: 1,
      reads: [{ id: "fake-read-9001", sku: "tcgcsv-9001", name: "Fake Booster Display", kind: "sealed", href: "/p/tcgcsv-9001", asOf: AS_OF, price: 50, source: "TCGplayer market", headline: "Fake headline" }],
    });
    // The stamp holds a read when no thin-data limits load, so give it the fake fixture limits.
    const prior = process.env.READ_THIN_DATA_FILE;
    process.env.READ_THIN_DATA_FILE = fileURLToPath(new URL("./fixtures/read-thin-limits.json", import.meta.url));
    clearReadThinCache();
    let out;
    try { out = await stampSignalChips({ root, rules: RULES }); } finally {
      if (prior === undefined) delete process.env.READ_THIN_DATA_FILE; else process.env.READ_THIN_DATA_FILE = prior;
      clearReadThinCache();
    }
    const doc = JSON.parse(await readFile(join(root, pub, "signal-chips.json"), "utf8"));
    const tile = doc.byId["fake-read-9001"]?.tiles?.data;
    t("the stamp ran and wrote a data tile", out.wrote === true && !!tile);
    t("the tile is not capped at the 30 day spark", !!tile && tile.prices > spark.length && tile.since === iso(70));
    t("the tile counts the dated prices on file", !!tile && tile.prices === new Set([...spark.map((p) => p[0]), ...sealed.map((p) => p[0])]).size);
    t("the tile names the span in months", !!tile && tile.span === "2 mos" && tile.through === AS_OF);
    t("the tile keeps the market source and no sold wording", !!tile && tile.source === "TCGplayer market" && !/sold/i.test(JSON.stringify(tile)));
    t("a tile with no fill days stays TCGplayer market", dataTileSource("TCGplayer market", { own: 10, fill: 0, fillKey: "pokeviz" }) === "TCGplayer market");
    t("a tile with fill days names both sources and the counts", dataTileSource("TCGplayer market", { own: 55, fill: 362, fillKey: "pokeviz" }) === "TCGplayer market (55) and PokeViz (362)");

    // Approved PokeViz fill (fake values) counts in the tile, not in range chips.
    const beforePrices = tile.prices;
    const closeFill = [
      [iso(80), 9],
      [iso(5), 8],
      [iso(3), 53],
      [iso(0), 50],
    ];
    await put(root, "data/backfill/pokeviz/raw.json", { items: [{ pid: 9001, points: closeFill }] });
    await put(root, "config/fill-sources.json", {
      allowed: [{ site: "fake", key: "pokeviz", rawFile: "data/backfill/pokeviz/raw.json", chartFill: true, robotsBlocked: false }],
    });
    const stamp = async (rules) => {
      process.env.READ_THIN_DATA_FILE = fileURLToPath(new URL("./fixtures/read-thin-limits.json", import.meta.url));
      clearReadThinCache();
      try { return await stampSignalChips({ root, rules }); } finally {
        if (prior === undefined) delete process.env.READ_THIN_DATA_FILE; else process.env.READ_THIN_DATA_FILE = prior;
        clearReadThinCache();
      }
    };
    const readTile = async () => JSON.parse(await readFile(join(root, pub, "signal-chips.json"), "utf8")).byId["fake-read-9001"]?.tiles?.data;
    out = await stamp({ ...RULES, fillGuard: FAKE_GUARD });
    const fillTile = await readTile();
    t("approved fill days are counted on the tile", !!fillTile && fillTile.prices === beforePrices + 2 && fillTile.since === iso(80));
    t("a shared fill date does not replace our own day in the count", fillTile.prices === beforePrices + 2);
    t("the data tile source names both sources when fill is counted", fillTile.source === `TCGplayer market (${beforePrices}) and PokeViz (2)`);
    t("the price tile source stays TCGplayer market", JSON.parse(await readFile(join(root, pub, "signal-chips.json"), "utf8")).byId["fake-read-9001"]?.tiles?.price?.source === "TCGplayer market");
    const rangeChip = (JSON.parse(await readFile(join(root, pub, "signal-chips.json"), "utf8")).byId["fake-read-9001"]?.signals || []).find((chip) => chip.kind === "range");
    t("range chips still start from our own first day, not the fill", !rangeChip || !String(rangeChip.label || "").includes(iso(80).slice(5)));

    out = await stamp(RULES);
    const noGuard = await readTile();
    t("a missing overlap guard drops fill", noGuard.prices === beforePrices && noGuard.since === iso(70) && noGuard.source === "TCGplayer market");

    await put(root, "data/backfill/pokeviz/raw.json", { items: [{ pid: 9001, printing: "Holofoil", points: closeFill }] });
    out = await stamp({ ...RULES, fillGuard: FAKE_GUARD });
    const wrongPrint = await readTile();
    t("a Holofoil fill is dropped for a Normal sealed product", wrongPrint.prices === beforePrices && wrongPrint.source === "TCGplayer market");

    await put(root, "data/backfill/pokeviz/raw.json", { items: [{ pid: 9001, points: [[iso(80), 9], [iso(5), 8], [iso(3), 200], [iso(0), 200]] }] });
    out = await stamp({ ...RULES, fillGuard: FAKE_GUARD });
    const wild = await readTile();
    t("a fill series whose overlap jumps the fake band is dropped", wild.prices === beforePrices && wild.source === "TCGplayer market");

    await put(root, "data/backfill/pokeviz/raw.json", { items: [{ pid: 9001, points: closeFill }] });
    await put(root, "config/fill-sources.json", {
      allowed: [{ site: "fake", key: "pokeviz", rawFile: "data/backfill/pokeviz/raw.json", chartFill: false, robotsBlocked: false }],
    });
    out = await stamp({ ...RULES, fillGuard: FAKE_GUARD });
    const off = await readTile();
    t("a source with chartFill off is not counted", off.prices === beforePrices && off.since === iso(70));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  return fail;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const n = await run();
  process.exit(n ? 1 : 0);
}
