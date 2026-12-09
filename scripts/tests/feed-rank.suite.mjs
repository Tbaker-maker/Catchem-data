// Feed lead rank and the cheap-move floor. Fixture cutoffs only.
import { readFileSync } from "node:fs";
import { interestScore, leadIds, leadMove, lowValueMove, readMove, rotateLead } from "../lib/feed-rank.mjs";

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };
  const cent = {
    id: "solddown-cheap",
    readKind: "solddown",
    kind: "solddown",
    name: "Cheap ex",
    price: 0.9,
    receipt: { fromPrice: 0.91, toPrice: 0.9 },
    headline: "Cheap ex went from $0.91 to $0.90.",
  };
  const box = {
    id: "sealed-box",
    readKind: "sealed",
    kind: "sealed",
    name: "Mini Tin Display",
    price: 1800,
    changePct: -17,
    receipt: { from: 2200, to: 1800 },
    headline: "Mini Tin Display: $2,200 to $1,800. Down 17%.",
    href: "/p/mini-tin",
    signals: [{ kind: "move", strength: 5 }],
  };
  const mid = {
    id: "single-mid",
    readKind: "single",
    kind: "single",
    name: "Mid",
    price: 12,
    changePct: 40,
    receipt: { from: 8, to: 12 },
    headline: "Mid: $8 to $12. Up 40%.",
  };
  t("a cent move scores under a sealed dollar move", interestScore(cent) > 0 && interestScore(cent) < interestScore(mid) && interestScore(mid) < interestScore(box));
  t("the dollar move is the receipt pair, not a long window chip", readMove(cent).dollars < 0.05 && readMove(box).dollars === 400);
  const floor = { maxCheapPrice: 10, maxCheapMove: 1 };
  t("the fixture floor drops the cent move and keeps the mid move", lowValueMove(cent, floor) === true && lowValueMove(mid, floor) === false && lowValueMove(box, floor) === false);
  t("no floor means no drop", lowValueMove(cent, null) === false);
  const ids = leadIds([cent, mid, box, { id: "news-1", readKind: "news", headline: "A note." }], floor, 8);
  t("the lead ids skip the cheap move and open on the sealed read", ids[0] === "sealed-box" && ids[1] === "single-mid" && !ids.includes("solddown-cheap") && !ids.includes("news-1"));
  const solgaleo = { id: "turned-solgaleo", readKind: "turned", kind: "turned", name: "Solgaleo GX", price: 15.5, changePct: -30.8, windowDays: 7, receipt: { from: 14.06, to: 15.5 }, headline: "Solgaleo GX went from $14.06 to $15.50." };
  const sm = readMove(solgaleo);
  t("the percent is computed from the displayed pair, not a stored changePct", sm.from === 14.06 && sm.to === 15.5 && Math.abs(sm.pct - 10.2) < 0.1);
  const longWindow = { id: "high-long", readKind: "high", kind: "high", name: "Long Window", price: 104.37, changePct: 494.3, windowDays: 365, receipt: { from: 20, to: 104.37 }, headline: "Up 113% over 87 days: Card went from $49.00 to $104.37." };
  const lm = readMove(longWindow);
  t("the headline pair wins on a move read, so a pill cannot contradict the body", lm.from === 49 && lm.to === 104.37 && Math.abs(lm.pct - 113) < 0.2);
  const umbreon = { id: "umbreon", sku: "tcgcsv-umbreon", name: "Umbreon", price: 40, changePct: 20, fromPrice: 30, readKind: "single", receipt: { from: 30, to: 40 } };
  const golbat = { id: "golbat", sku: "tcgcsv-golbat", name: "Golbat", price: 40, changePct: 100, fromPrice: 20, readKind: "single", receipt: { from: 20, to: 40 } };
  const prior = [{ id: "tcgcsv-umbreon", on: "2026-11-03" }, { id: "tcgcsv-umbreon", on: "2026-11-04" }];
  const held = rotateLead([umbreon, golbat], prior, "2026-11-05", 1.5);
  t("the same card does not lead a third day", held[0].sku === "tcgcsv-golbat" && leadMove(umbreon) < leadMove(golbat) * 1.5);
  const clear = { ...umbreon, price: 80, fromPrice: 20, changePct: 300, receipt: { from: 20, to: 80 } };
  t("a clear margin keeps the biggest move in the lead", rotateLead([clear, golbat], prior, "2026-11-05", 1.5)[0].sku === "tcgcsv-umbreon" && leadMove(clear) >= leadMove(golbat) * 1.5);
  t("one prior day is not a rotation", rotateLead([umbreon, golbat], [{ id: "tcgcsv-umbreon", on: "2026-11-04" }], "2026-11-05", 1.5)[0].sku === "tcgcsv-umbreon");
  const src = readFileSync(new URL("../lib/feed-rank.mjs", import.meta.url), "utf8") + readFileSync(new URL("../lib/feed-floor.mjs", import.meta.url), "utf8");
  t("public rank files do not bake a cutoff", !/maxCheapPrice\s*[:=]\s*\d/.test(src) && !/maxCheapMove\s*[:=]\s*\d/.test(src) && !/leadMargin\s*[:=]\s*\d/.test(src));
  return fail;
}
