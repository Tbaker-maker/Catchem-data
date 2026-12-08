// One counted-card rule, and a Cardmarket price that names its source.
import { everyPrinting } from "../lib/deep-reads-2.mjs";
import { printingSkipReason, tallyPrintings } from "../lib/count-rule.mjs";
import { eurPrice, EUR_SOURCE, PUBLIC_EUR_KEYS } from "../lib/ppp-derive.mjs";

export async function run() {
  let fail = 0;
  const t = (name, cond) => { console.log(`${cond ? "  ok " : " FAIL"} ${name}`); if (!cond) fail++; };
  const asOf = "2026-10-13";
  const cards = Array.from({ length: 6 }, (_, i) => ({
    id: `tcgcsv-${i + 1}`,
    name: `Pikachu - ${i + 1}/100`,
    set: `SV: Test ${i}`,
    number: `${i + 1}/100`,
    rarity: "Rare",
    release: "2024-01-01",
    pts: [["2025-10-13", 4 + i], [asOf, 10 + i]],
  }));
  const cheap = { ...cards[0], id: "tcgcsv-90", pts: [["2025-10-13", 0.2], [asOf, 0.36]] };
  const blank = { ...cards[0], id: "tcgcsv-91", rarity: "", pts: [["2025-10-13", 8], [asOf, 12]] };
  const reads = everyPrinting([...cards, cheap, blank], () => [], { asOf, max: 2 });
  const read = reads[0];
  t("the headline count matches the shared rule", reads.length === 1 && read.headline === "Every Pikachu card we price: 6 cards, from $10.00 to $15.00 tonight." && read.countRule && read.countRule.count === 6);
  t("the cheap card and the unlabeled card are named, and the totals add", read.countRule.leftOut["under the $2 floor"] === 1 && read.countRule.leftOut["no rarity label"] === 1 && read.countRule.count + 2 === read.countRule.loose);
  const loose = tallyPrintings([
    ...cards.map((c) => ({ price: 10, label: "Rare", kept: true })),
    { price: 0.36, label: "Rare", kept: false },
    { price: 12, label: "", kept: false },
  ]);
  t("a second caller gets the same count and the same left-out reasons", loose.count === read.countRule.count && loose.leftOut["under the $2 floor"] === 1 && loose.leftOut["no rarity label"] === 1 && loose.sums);
  t("the floor reason is the shared function", printingSkipReason(0.36, "Rare", 2) === "under the $2 floor" && printingSkipReason(12, "", 2) === "no rarity label" && printingSkipReason(10, "Rare", 2) === "");

  const eur = eurPrice({ prices: [{ source: "cardmarket", currency: "EUR", market_price: 12.5, condition: "Near Mint", created_at: "2026-12-03T00:00:00Z" }] }, { kind: "single" });
  t("a euro price names Europe and Cardmarket", eur && eur.market === 12.5 && eur.source === EUR_SOURCE && eur.label === "Europe market price in EUR" && eur.asOf === "2026-12-03");
  t("the public eur keys keep the source and the label", ["market", "asOf", "source", "label"].every((k) => PUBLIC_EUR_KEYS.has(k)));
  t("no euro row means no bare number", eurPrice({ prices: [] }, { kind: "single" }) === null);

  const long = Array.from({ length: 6 }, (_, i) => ({
    id: `tcgcsv-${300 + i}`,
    name: `Pikachu - ${i + 1}/110`,
    set: "EX Holon Phantoms",
    number: `${i + 1}/110`,
    rarity: "Rare",
    release: "2006-05-03",
    pts: [["2025-10-13", 20 + i], [asOf, 30 + i]],
  }));
  const longRead = everyPrinting(long, () => [], { asOf, max: 2 })[0];
  const labels = (longRead && longRead.chart && longRead.chart.bars || []).map((bar) => bar[0]);
  t("a chart label keeps the full set name", labels.includes("EX Holon Phantoms") && !labels.includes("EX Holon Phantom"));
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("count-rule.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
