// scripts/tests/price-only-inline.mjs
// The price safety checks that are written straight into scripts/tests/run-tests.mjs
// (index math, sealed premium, merge-by-date, chain-linked entry). Copied
// assertion for assertion so price-only mode still runs them without loading
// the full runner and its bare imports. scripts/tests/tests-mode.suite.mjs
// checks that each assertion line here still exists in run-tests.mjs.
import { indexLevel, sealedPremium, mergeByDate } from "../lib/instruments.mjs";
import { indexLine as publicIndexLine } from "../lib/public-index-line.mjs";
import { enterIndex } from "../lib/index-baskets.mjs";
import { keepMarch31 } from "../compute-indexes.mjs";

export async function runPriceOnlyInlineChecks(t) {
  console.log("── index math ──");
  {
    const ten = Array.from({ length: 10 }, () => ({ hist: [["2026-09-27", 10], ["2026-09-29", 11]] }));
    const line = publicIndexLine(ten);
    t("public index line: a day with no file is a gap, not a carried level", line.points[1].d === "2026-09-28" && line.points[1].v === null);
    t("public index line: the next real day moves from the last real day", line.points[2].v === 110 && line.cards === 10);
  }
  t("empty basket defaults to 100.0", indexLevel([]) === 100.0);
  t("flat basket is exactly 100.0", indexLevel([1, 1, 1]) === 100.0);
  t("symmetric moves cancel", indexLevel([1.1, 0.9]) === 100.0);
  {
    const before = indexLevel([1.1, 0.9]);
    const afterAdd = indexLevel([1.1, 0.9, 1.0]); // entrant at its own baseline
    t("composition invariance: entrant at baseline never jumps the level", before === afterAdd,
      `${before} → ${afterAdd}`);
    t("known value: [1.2, 1.0] → 110.0", indexLevel([1.2, 1.0]) === 110.0);
  }

  console.log("── sealed premium (thin-n aware) ──");
  {
    const p = sealedPremium(80.56, 54.95, 64);
    t("EvSkies math: +46.6%", p.pct === 46.6, String(p.pct));
    t("healthy n → not thin", p.thin === false);
    const thin = sealedPremium(9.19, 9.39, 7);
    t("me1 math: -2.1%", thin.pct === -2.1, String(thin.pct));
    t("n=7 → thin flag", thin.thin === true);
    t("no loose lane → null pct", sealedPremium(10, null, null).pct === null);
    t("null pct never thin", sealedPremium(10, null, null).thin === false);
  }

  console.log("── merge-by-date (8-vs-329 guard) ──");
  {
    const existing = [];
    for (let d = 1; d <= 329; d++) existing.push({ date: `2026-07-${String((d % 28) + 1).padStart(2, "0")}`, id: "p" + d, v: d });
    const todays = Array.from({ length: 8 }, (_, i) => ({ date: "2026-08-19", id: "q" + i }));
    const merged = mergeByDate(existing, todays, "2026-08-19");
    t("8 fresh rows never replace 329", merged.length === 337, String(merged.length));
    const twice = mergeByDate(merged, todays, "2026-08-19");
    t("same-day rerun is idempotent", twice.length === 337, String(twice.length));
    t("prior history survives verbatim", twice.filter((e) => e.date !== "2026-08-19").length === 329);
  }

  console.log("── chain-linked entry ──");
  {
    const prices = new Map([
      ["a", new Map([["2026-03-31", 100], ["2026-04-01", 110]])],
      ["b", new Map([["2026-04-01", 50]])],
    ]);
    const elig = new Map([["2026-03-31", new Set(["a"])], ["2026-04-01", new Set(["a", "b"])]]);
    const entered = enterIndex(["2026-03-31", "2026-04-01"], prices, elig, ["a", "b"]);
    t("new constituent does not jump a chain-linked index", entered.points[1].equal === 110 && entered.points[1].entered === 1, JSON.stringify(entered.points[1]));
    const kept = keepMarch31(
      { series: { backfill: { anchorUsed: "2026-09-25", points: [{ date: "2026-09-25", equal: 100 }] } } },
      { series: { backfill: { anchorUsed: "2026-03-31", points: [{ date: "2026-03-31", equal: 100 }] } } },
    );
    t("an earlier PPT-built series is not kept in a public build", kept.series.backfill.anchorUsed === "2026-09-25" && !kept.series.backfill.keptBecauseUnmounted);
  }
}
