import { barLabel, cardTitle, ebayAskPhrase, hasNumber, insertNumber, labelPrices, nameWithTags, tcgPriceLine, CONDITION_NOTE } from "../lib/card-face.mjs";
import { cardLabel } from "../lib/public-bundle.mjs";
import { stampReadsDoc } from "../lib/card-face-stamp.mjs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function run() {
  let fail = 0;
  const t = (name, cond) => { if (cond) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };
  t("title keeps the full collector number", cardTitle({ name: "Lugia EX (Team Plasma)", set: "Plasma Storm", number: "108/135" }) === "Lugia EX (Team Plasma) (Plasma Storm) 108/135");
  t("a shiny legend is not folded into the plain name", cardTitle({ name: "Deoxys (Shiny)", set: "Call of Legends", number: "SL1" }) === "Deoxys (Shiny) (Call of Legends) SL1");
  t("a variant tag and a set are added only once", cardTitle({
    name: "Thundurus EX (Full Art) (Next Destinies) (Plasma Storm) (Legendary Treasures) (Dark Explorers)",
    set: "BW: Plasma Storm",
    number: "110/108",
  }) === "Thundurus EX (Full Art) (Plasma Storm) 110/108");
  t("Golbat keeps one variant and its own set", nameWithTags("Golbat (Delta Species) (Fossil) (Skyridge) (Expedition)", "SK: Skyridge") === "Golbat (Delta Species) (Skyridge)");
  t("Rayquaza does not stack the same set", cardLabel({
    name: "Rayquaza VMAX (Alternate Art) (Shining Fates) (Shining Fates)",
    set: "Shining Fates",
    number: "198/189",
  }) === "Rayquaza VMAX (Alternate Art) (Shining Fates) 198/189");
  t("calling the name builder twice does not stack parentheses", (() => {
    const once = cardTitle({ name: "Thundurus EX", set: "Plasma Storm", number: "110/108" });
    return cardTitle({ name: once, set: "Plasma Storm", number: "110/108" }) === once && (once.match(/\(/g) || []).length === 1;
  })());
  t("a full art number is not shortened to the left side", cardTitle({ name: "Mega Gengar ex - 284/217", set: "Ascended Heroes", number: "284/217" }) === "Mega Gengar ex (Ascended Heroes) 284/217");
  t("bar labels shorten the name and keep the number", barLabel({ name: "Special Delivery Charizard", number: "SWSH144" }, 14).endsWith(" SWSH144") && !barLabel({ name: "Special Delivery Charizard", number: "SWSH144" }, 14).includes("SWSH14") === false || barLabel({ name: "Special Delivery Charizard", number: "SWSH144" }, 14).endsWith("SWSH144"));
  const bar = barLabel({ name: "Special Delivery Charizard", number: "284/217" }, 12);
  t("the shortened bar still ends with the full number", bar.endsWith("284/217") && bar.includes("..."));
  t("a market price names the date and not a condition", tcgPriceLine(108.65, "2026-10-13") === "$108.65 · TCGplayer market, 2026-10-13");
  t("NM is added only when the row is NM", tcgPriceLine(108.65, "2026-10-13", undefined, { condition: "NM" }) === "$108.65 NM · TCGplayer market, 2026-10-13");
  t("an ask with no condition says any condition", ebayAskPhrase() === "eBay asking, any condition" && ebayAskPhrase("Near Mint") === "eBay asking, Near Mint");
  t("insert puts the number after the set", insertNumber("Snorlax (Team Plasma) (Plasma Storm), $8.15", "Snorlax (Team Plasma)", "101/135").startsWith("Snorlax (Team Plasma) (Plasma Storm) 101/135"));
  t("a variant word stays in front of the number", insertNumber("Team Rocket's Moltres ex Special Illustration Rare (Destined Rivals), $74.61", "Team Rocket's Moltres ex - 229/182", "229/182").includes("Special Illustration Rare (Destined Rivals) 229/182"));
  const mixed = labelPrices("151 UPC: eBay asks ($100.00) sit $20.00 over TCGplayer market ($80.00).");
  t("eBay asks are not marked Near Mint", mixed.includes("eBay asking, any condition") && mixed.includes("($80.00)") && !/asks \(\$100\.00 NM\)/.test(mixed) && !mixed.includes("NM") && mixed.includes("sit $20.00 over"));
  t("a TCGplayer sentence does not invent NM", labelPrices("Together: $5.00 (Oct 13) to $8.00 (Oct 13), TCGplayer market.") === "Together: $5.00 (Oct 13) to $8.00 (Oct 13), TCGplayer market.");
  t("an NM row keeps Near Mint", labelPrices("Card $10.00 NM on TCGplayer market.", { condition: "NM" }) === "Card $10.00 NM on TCGplayer market.");
  t("the condition note does not call every price NM", CONDITION_NOTE === "A condition is shown only when the price is for that condition. Graded and played copies can differ." && !CONDITION_NOTE.includes("\u2014"));
  {
    const root = await mkdtemp(join(tmpdir(), "card-face-count-"));
    const doc = { asOf: "2026-12-12", count: 2, reads: [
      { id: "deep-x", readKind: "deep", deep: true, name: "Pikachu", headline: "Pikachu deep read", sku: "tcgcsv-1", lines: ["1. Pikachu 999/998 at $5.00.", "2. Another 123/456 at $4.00.", "3. Third 111/222 at $3.00.", "4. Fourth kept line."] },
      { id: "plain-y", readKind: "plain", name: "Eevee", headline: "Eevee", lines: ["Eevee held."] },
    ] };
    await stampReadsDoc(doc, root);
    t("a deep read the card face omits leaves the board count equal to the rows", doc.reads.length === 1 && doc.count === doc.reads.length);
  }
  t("hasNumber wants the full fraction", hasNumber("Lugia #108", "108/135") === false && hasNumber("Lugia 108/135", "108/135") === true);
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("card-face.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
  console.log("card face ok");
}
