import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assessWrites } from "../check-publish-writes.mjs";
import {
  ARCHIVE_SOURCE, GAP_DATES, fillGapPrices, gapDayDocument, priceForPublicDay, rowsFromPriceResults, shouldFetchArchive,
} from "../lib/price-gap-archive.mjs";

export async function run() {
  let fail = 0;
  const t = (name, cond) => { if (cond) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };

  const existing = [{ id: 10, market: 100, printing: "Normal" }];
  const before = JSON.stringify(existing[0]);
  const incoming = [
    { id: 10, market: 4, printing: "Normal" },
    { id: 11, market: 12.5, printing: "Holofoil", low: 9.5, printings: [{ name: "Holofoil", price: 12.5 }, { name: "Reverse Holofoil", price: 8 }] },
    { id: 12, market: 0, printing: "Normal" },
  ];
  const filled = fillGapPrices(existing, incoming, "2026-09-28");
  t("a filled row has the archive source and a gap date", filled.ok === true && filled.added.length === 1 && filled.added[0].source === ARCHIVE_SOURCE && GAP_DATES.includes(filled.added[0].date) && filled.added[0].date === "2026-09-28");
  t("an existing non-gap row is byte identical", JSON.stringify(existing[0]) === before && JSON.stringify(filled.prices[0]) === before && filled.prices[0].source == null);
  t("a nightly price is not replaced", filled.prices[0].market === 100 && filled.prices[0].id === 10);
  t("public history keeps a nightly price when the archive row is later", priceForPublicDay(67.51, 69.72, ARCHIVE_SOURCE) === 67.51);
  t("public history keeps an archive price when that day has no nightly price", priceForPublicDay(undefined, 69.72, ARCHIVE_SOURCE) === 69.72);
  t("a nightly price replaces an archive price on the same day", priceForPublicDay(69.72, 70.1, "TCGplayer market price") === 70.1);
  t("a zero market stays off the file", !filled.prices.some((row) => row.id === 12));
  t("low and printings are copied onto the filled row", filled.added[0].low === 9.5 && filled.added[0].printings.length === 2 && filled.added[0].printing === "Holofoil");

  const refused = fillGapPrices(existing, incoming, "2026-10-03");
  t("a date outside the gap list is refused", refused.ok === false && refused.added.length === 0 && JSON.stringify(existing[0]) === before);
  t("october 3 is not a gap date", !GAP_DATES.includes("2026-10-03") && !GAP_DATES.includes("2026-09-29") && !GAP_DATES.includes("2026-11-06"));

  const nov = fillGapPrices([], [{ id: 11, market: 12.5, printing: "Holofoil" }], "2026-11-01");
  const doc = gapDayDocument("2026-11-01", nov.prices);
  t("the day file names the archive and does not invent an unpriced count", doc.source === ARCHIVE_SOURCE && doc.date === "2026-11-01" && doc.feed === "https://tcgcsv.com/archive/tcgplayer/prices-2026-11-01.ppmd.7z" && doc.counts.priced === 1 && !("unpriced" in doc.counts) && doc.prices[0].source === ARCHIVE_SOURCE && doc.prices[0].date === "2026-11-01");

  const results = [
    { productId: 11, marketPrice: 3, subTypeName: "Holofoil", lowPrice: 2, midPrice: 2.5 },
    { productId: 11, marketPrice: 1, subTypeName: "Reverse Holofoil", lowPrice: 1 },
    { productId: 99, marketPrice: 8, subTypeName: "Normal" },
    { productId: 12, marketPrice: 4, subTypeName: "Holofoil" },
    { productId: 12, marketPrice: 5, subTypeName: "Holofoil" },
  ];
  const rows = rowsFromPriceResults(results, new Set([11, 12]));
  t("an id outside the known set stays out", rows.length === 1 && rows[0].id === 11 && rows[0].market === 3 && rows[0].printing === "Holofoil");
  t("two rows of one printing are not averaged", rowsFromPriceResults(results, new Set([12])).length === 0);
  t("a non-200 archive status does not fetch", shouldFetchArchive(200) === true && shouldFetchArchive(404) === false && shouldFetchArchive(403) === false);

  const reads = { reads: [{ id: "a" }] };
  const search = { items: [{ id: "a", name: "Pack" }] };
  const index = { singles: [{ d: "2026-09-28", v: 100, n: 8 }], sealed: [{ d: "2026-10-10", v: 4, n: 1 }] };
  t("an index value on a gap with no file still fails", assessWrites({ reads, search, index }).some((line) => line.includes("2026-09-28")));
  t("an index value is allowed once that archive day is filled", assessWrites({ reads, search, index, filledDays: ["2026-09-28"] }).length === 0);

  const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
  const lib = readFileSync(join(root, "scripts/lib/price-gap-archive.mjs"), "utf8");
  const cli = readFileSync(join(root, "scripts/backfill-price-gaps.mjs"), "utf8");
  const text = lib + "\n" + cli;
  t("new text has no em or en dash", !/[\u2013\u2014]/.test(text));
  t("the filler does not call the live catalog or a price run", !cli.includes("workflow_dispatch") && !text.includes("/tcgplayer/3") && !text.includes("backfill-tcgcsv") && lib.includes("tcgcsv.com/archive/tcgplayer/prices-"));

  return fail;
}
