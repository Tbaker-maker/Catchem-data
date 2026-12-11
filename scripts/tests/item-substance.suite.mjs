// The per-item substance layers (item-substance.mjs): the reads' five-layer
// breakdown stamped onto published item rows. A qualifying single (price
// route) and a qualifying sealed item (listings route) must carry plain,
// meaning, teach, recall, watch and a stamped shape; the meaning must pass
// the anti-tautology strip test; the recall answer and the watch threshold
// must be numbers from the item's own data; the sold wiring obeys the
// reads' gates; a non-qualifying item ships byte-identical; and the stamp
// is idempotent and self-cleaning across bucket and set files.
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyLayers, itemLayers, stampItemFiles } from "../lib/item-substance.mjs";
import { meaningPasses, SHAPES } from "../lib/read-substance.mjs";

const clone = (o) => JSON.parse(JSON.stringify(o));
const DAY = 86400000;

// A single with 25 own price points over 336 days, climbing to a new high.
const CLIMB_HIST = (() => {
  const start = Date.parse("2026-01-08T00:00:00Z");
  return Array.from({ length: 25 }, (_, i) => [
    new Date(start + i * 14 * DAY).toISOString().slice(0, 10),
    40 + i * 2.5,
  ]);
})();

const SINGLE = {
  id: "tcgcsv-101", name: "Fixture ex (Fixture Set) 1/100", num: "1/100",
  kind: "single", subtype: "pokemon", rarity: "Special Illustration Rare",
  price: 100, pct: 1.2, hist: CLIMB_HIST, sold: null,
  set: "SV: Fixture Set", setSlug: "fixture-set", release: "2025-01-01",
  source: "TCGplayer market", asOf: "2026-12-10",
};
const FRESH_DEPTH = { sold: { n: 12, median: 120, p25: 110, p75: 130, first: "2026-11-20", last: "2026-12-08" }, graded: [], pop: null };
const STALE_DEPTH = { sold: { n: 12, median: 120, p25: 110, p75: 130, first: "2026-08-01", last: "2026-09-01" }, graded: [], pop: null };
const THIN_DEPTH = { sold: { n: 3, median: 120, p25: 110, p75: 130, first: "2026-12-01", last: "2026-12-08" }, graded: [], pop: null };
const LISTINGS = { n: 42, date: "2026-12-09" };

const SEALED = {
  id: "tcgcsv-202", name: "Fixture Set Booster Box", num: "",
  kind: "sealed", subtype: "booster-box", rarity: "",
  price: 300, pct: 0, hist: [["2026-12-01", 300], ["2026-12-10", 300]], sold: null,
  set: "SV: Fixture Set", setSlug: "fixture-set", release: "2025-01-01",
  source: "TCGplayer market", asOf: "2026-12-10",
};
const SEALED_LISTINGS = { n: 84, date: "2026-12-08" };

function gate(t, label, layers, item) {
  for (const f of ["plain", "meaning", "teach", "recall", "watch", "numbers"]) {
    t(`${label}: ${f} present and non-empty`, typeof layers?.[f] === "string" && layers[f].trim().length > 0);
  }
  t(`${label}: shape stamped from the taxonomy`, SHAPES.includes(layers?.shape));
  t(`${label}: meaning passes the strip test`, meaningPasses(layers?.meaning || ""));
  t(`${label}: recall is a question`, (layers?.recall || "").trim().endsWith("?"));
  const own = JSON.stringify([item.price, item.hist, item.asOf]);
  const namesOwn = (text) => (String(text).match(/\$[\d,]+(?:\.\d+)?|\b\d+(?:\.\d+)?/g) || [])
    .some((tok) => own.includes(tok.replace(/[$,]/g, "")) || layers.numbers.includes(tok));
  t(`${label}: recall answer is a number in the item's data`, namesOwn(layers?.recall || ""));
  t(`${label}: watch names a number from the item`, namesOwn(layers?.watch || ""));
  t(`${label}: no banned or disclaimer copy in the layers`,
    !/A listing is not a sale|not advice|A take, not a rule/i.test([layers?.plain, layers?.meaning, layers?.teach, layers?.recall, layers?.watch, layers?.numbers].join(" ")));
  t(`${label}: no em or en dash in the layers`, !/[\u2014\u2013]/.test([layers?.plain, layers?.meaning, layers?.teach, layers?.recall, layers?.watch, layers?.numbers].join(" ")));
}

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };

  // --- price route: a qualifying single ----------------------------------
  {
    const layers = itemLayers(clone(SINGLE), { depth: FRESH_DEPTH, listings: LISTINGS });
    gate(t, "single", layers, SINGLE);
    t("single: shape is the climb its history tells", layers.shape === "Climb");
    t("single: plain carries the new high and the low", layers.plain.includes("$100.00") && layers.plain.includes("$40.00"));
    t("single: numbers carry the listings count, available and dated",
      layers.numbers.includes("Listings available on eBay: 42 on Dec 9."));
    t("single: numbers carry the sold median, labelled sold with its date",
      layers.numbers.includes("Sold: median $120.00 across 12 eBay sold comps, last Dec 8."));
    t("single: the sold block is stamped from the depth entry",
      layers.sold?.median === 120 && layers.sold?.n === 12 && layers.sold?.last === "2026-12-08");
  }

  // --- sold gating ---------------------------------------------------------
  {
    const stale = itemLayers(clone(SINGLE), { depth: STALE_DEPTH, listings: LISTINGS });
    t("sold: a stale depth entry is not wired in", !!stale && !/Sold: median/.test(stale.numbers) && !stale.sold);
    const thin = itemLayers(clone(SINGLE), { depth: THIN_DEPTH, listings: LISTINGS });
    t("sold: a thin depth entry is not wired in", !!thin && !/Sold: median/.test(thin.numbers) && !thin.sold);
    const none = itemLayers(clone(SINGLE), { depth: null, listings: null });
    t("sold: no depth and no listings, price layers still land", !!none && none.shape === "Climb" && !/Sold: median/.test(none.numbers));
  }

  // --- listings route: a qualifying sealed item -----------------------------
  {
    const layers = itemLayers(clone(SEALED), { depth: null, listings: SEALED_LISTINGS });
    gate(t, "sealed", layers, SEALED);
    t("sealed: shape is Quiet", layers.shape === "Quiet");
    t("sealed: numbers are the listings count, available and dated",
      layers.numbers === "Listings available on eBay: 84 on Dec 8.");
    t("sealed: plain counts offers, never sales", layers.plain.includes("84 listings on Dec 8") && layers.plain.includes("never sales"));
    const stale = itemLayers(clone(SEALED), { depth: null, listings: { n: 84, date: "2026-10-01" } });
    t("sealed: a stale listings count does not qualify", stale === null);
    const thin = itemLayers(clone(SEALED), { depth: null, listings: { n: 3, date: "2026-12-08" } });
    t("sealed: a thin listings count does not qualify", thin === null);
  }

  // --- non-qualifying items ship byte-identical -----------------------------
  {
    const thinSingle = { ...clone(SINGLE), id: "tcgcsv-303", hist: CLIMB_HIST.slice(0, 3) };
    t("thin history does not qualify", itemLayers(thinSingle, { depth: FRESH_DEPTH, listings: null }) === null);
    const offPrice = { ...clone(SINGLE), id: "tcgcsv-404", price: 130 };
    t("a history that disagrees with the published price does not qualify",
      itemLayers(offPrice, { depth: null, listings: null }) === null);
    const flatHist = CLIMB_HIST.map(([d]) => [d, 55]);
    const flatSingle = { ...clone(SINGLE), id: "tcgcsv-505", price: 55, hist: flatHist };
    t("a zero-range history gets no price layers",
      itemLayers(flatSingle, { depth: FRESH_DEPTH, listings: null }) === null);
    const flatLayered = itemLayers(flatSingle, { depth: null, listings: LISTINGS });
    t("a zero-range history can still take the listings route",
      !!flatLayered && flatLayered.shape === "Quiet");
    const item = clone(thinSingle);
    const before = JSON.stringify(item);
    t("applying no layers to an unstamped item changes nothing",
      applyLayers(item, null) === false && JSON.stringify(item) === before);
  }

  // --- applying layers changes no pre-existing field -------------------------
  {
    const item = clone(SINGLE);
    const layers = itemLayers(clone(SINGLE), { depth: FRESH_DEPTH, listings: LISTINGS });
    applyLayers(item, layers);
    const kept = Object.keys(SINGLE).every((k) => k === "sold" || JSON.stringify(item[k]) === JSON.stringify(SINGLE[k]));
    t("no pre-existing field changes value (sold aside, stamped from depth)", kept);
    t("the stamped sold matches the depth entry", item.sold?.median === 120 && item.sold?.n === 12);
  }

  // --- idempotence and self-cleaning -----------------------------------------
  {
    const item = clone(SINGLE);
    const layers = itemLayers(clone(SINGLE), { depth: FRESH_DEPTH, listings: LISTINGS });
    applyLayers(item, layers);
    const once = JSON.stringify(item);
    t("a second identical stamp is a no-op", applyLayers(item, layers) === false && JSON.stringify(item) === once);
    applyLayers(item, null);
    t("losing qualification strips the layers and restores sold to null",
      JSON.stringify(item) === JSON.stringify(SINGLE));
  }

  // --- the nightly stamp over real files --------------------------------------
  {
    const root = await mkdtemp(join(tmpdir(), "item-substance-"));
    const pub = join(root, "research/assets/public");
    await mkdir(join(pub, "buckets"), { recursive: true });
    await mkdir(join(pub, "sets"), { recursive: true });
    await mkdir(join(pub, "market-depth"), { recursive: true });
    await mkdir(join(root, "data/derived/listing-counts"), { recursive: true });
    await writeFile(join(pub, "buckets", "01.json"), JSON.stringify([clone(SINGLE)]));
    await writeFile(join(pub, "buckets", "02.json"), JSON.stringify([clone(SEALED)]));
    await writeFile(join(pub, "sets", "fixture-set.json"), JSON.stringify({ slug: "fixture-set", items: [clone(SINGLE), clone(SEALED)] }));
    await writeFile(join(pub, "market-depth", "meta.json"), JSON.stringify({ asOf: "2026-12-10" }));
    await writeFile(join(pub, "market-depth", "01.json"), JSON.stringify({ items: { "tcgcsv-101": FRESH_DEPTH } }));
    await writeFile(join(root, "data/derived/listing-counts", "latest.json"),
      JSON.stringify({ rows: { "tcgcsv-101": { listingsCounted: 42, date: "2026-12-09" }, "tcgcsv-202": { listingsCounted: 84, date: "2026-12-08" } } }));

    const summary = await stampItemFiles(root);
    t("stamp: both fixture items are layered", summary.layered === 2 && summary.items === 2);
    const bucket1 = JSON.parse(await readFile(join(pub, "buckets", "01.json"), "utf8"))[0];
    const bucket2 = JSON.parse(await readFile(join(pub, "buckets", "02.json"), "utf8"))[0];
    t("stamp: the bucket single carries the layers and the sold block",
      bucket1.shape === "Climb" && bucket1.sold?.median === 120 && bucket1.numbers.includes("Listings available on eBay: 42 on Dec 9."));
    t("stamp: the bucket sealed item carries the listings layers",
      bucket2.shape === "Quiet" && bucket2.numbers === "Listings available on eBay: 84 on Dec 8.");
    const setDoc = JSON.parse(await readFile(join(pub, "sets", "fixture-set.json"), "utf8"));
    t("stamp: the set copies agree with the bucket copies",
      setDoc.items[0].plain === bucket1.plain && setDoc.items[0].sold?.median === 120 && setDoc.items[1].plain === bucket2.plain);
    const again = await stampItemFiles(root);
    t("stamp: a second run writes no files", again.filesWritten === 0 && again.layered === 2);
  }

  return fail;
}
