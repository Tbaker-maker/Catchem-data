import { indexLine } from "../lib/public-index-line.mjs";

let fail = 0;
const t = (name, cond, detail = "") => {
  if (cond) console.log("  ok ", name);
  else { fail++; console.error("  FAIL", name, detail); }
};

const card = (rows) => ({ hist: rows });
const ten = (rows) => Array.from({ length: 10 }, () => card(rows));

{
  // Sep 28 has no file. It must be a gap, not a carried-forward level.
  const r = indexLine(ten([["2026-09-26", 10], ["2026-09-27", 11], ["2026-09-29", 12.1]]));
  const by = Object.fromEntries(r.points.map((p) => [p.d, p]));
  t("missing day is a gap (v null)", by["2026-09-28"] && by["2026-09-28"].v === null);
  t("move across the gap is measured from the last real day", by["2026-09-29"].v === 121 && by["2026-09-29"].from === "2026-09-27");
  t("card count is stated", r.cards === 10 && r.gaps === 1 && r.links === 2);
}
{
  // A thin day is a gap, not a link that moves the level and carries it forward.
  // August dates stay off the five catalog gap days, which the index always nulls.
  const full = Array.from({ length: 95 }, () => card([["2026-08-26", 10], ["2026-08-27", 10], ["2026-08-29", 10], ["2026-08-30", 10]]));
  const few = Array.from({ length: 20 }, () => card([["2026-08-26", 10], ["2026-08-27", 10], ["2026-08-28", 5], ["2026-08-29", 10], ["2026-08-30", 10]]));
  const r = indexLine([...full, ...few]);
  const by = Object.fromEntries(r.points.map((p) => [p.d, p]));
  t("a thin day is a gap", by["2026-08-28"] && by["2026-08-28"].v === null, JSON.stringify(by["2026-08-28"]));
  t("a thin day does not move the level", by["2026-08-30"] && by["2026-08-30"].v === 100, JSON.stringify(by["2026-08-30"]));
}
{
  // Under 60% of the group linked is a gap too, not the old level repeated.
  const r = indexLine([...Array.from({ length: 5 }, () => card([["2026-01-01", 10], ["2026-01-02", 20]])), ...Array.from({ length: 5 }, () => card([["2026-01-01", 10]]))]);
  t("too few cards is a gap", r.points[1].v === null && r.points[1].n === 5 && r.cards === 0);
}
{
  // A set with 4 sealed products still gets a line (151 had one point on file).
  const r = indexLine(Array.from({ length: 4 }, () => card([["2026-09-25", 10], ["2026-09-26", 11]])));
  t("a small sealed group links", r.points[1].v === 110 && r.points[1].n === 4);
}
{
  // Small daily moves compound; the level is not rounded between days.
  const rows = Array.from({ length: 31 }, (_, i) => [`2026-05-${String(i + 1).padStart(2, "0")}`, 100 * 1.0004 ** i]);
  const r = indexLine(ten(rows));
  t("0.04% a day is not rounded away", r.points.at(-1).v === 101.2, String(r.points.at(-1).v));
}
{
  // Value-weighted: 8 cards flat at $1 and 2 cards $100 -> $110 move the line by
  // (8 + 220) / (8 + 200) = 109.6, not the median move (0%).
  const flat = Array.from({ length: 8 }, () => card([["2026-01-01", 1], ["2026-01-02", 1]]));
  const big = Array.from({ length: 2 }, () => card([["2026-01-01", 100], ["2026-01-02", 110]]));
  const r = indexLine([...flat, ...big]);
  t("a day is the sum of prices over the same cards' sum the day before", r.points[1].v === 109.6 && r.points[1].n === 10, String(r.points[1].v));
}
{
  // A card priced on only one of the two days is not in that day's sums.
  const both = Array.from({ length: 8 }, () => card([["2026-01-01", 10], ["2026-01-02", 10]]));
  const newcomer = card([["2026-01-02", 500]]);
  const r = indexLine([...both, newcomer]);
  t("a card new on the day does not move the line", r.points[1].v === 100 && r.points[1].n === 8);
}

{
  // One early member alone cannot anchor the line: it starts when enough members are priced.
  const early = card([["2025-09-30", 50], ["2026-09-26", 55], ["2026-09-27", 56]]);
  const rest = Array.from({ length: 4 }, () => card([["2026-09-26", 10], ["2026-09-27", 11]]));
  const r = indexLine([early, ...rest]);
  t("line starts on the first day enough members are priced", r.points[0].d === "2026-09-26" && r.points[1].v !== null);
}

{
  // Archive prices on the five missing catalog days must not link the index.
  const rows = [
    ["2026-09-27", 10],
    ["2026-09-28", 12],
    ["2026-09-29", 11],
    ["2026-09-30", 13],
    ["2026-10-01", 14],
    ["2026-10-02", 15],
    ["2026-10-03", 16],
    ["2026-10-04", 17],
    ["2026-10-05", 18],
  ];
  const r = indexLine(ten(rows), { gapDays: ["2026-09-28", "2026-09-30", "2026-10-01", "2026-10-02", "2026-10-04"] });
  const by = Object.fromEntries(r.points.map((p) => [p.d, p]));
  const gaps = ["2026-09-28", "2026-09-30", "2026-10-01", "2026-10-02", "2026-10-04"];
  t("catalog gap days stay null when every card has a price that day", gaps.every((d) => by[d] && by[d].v === null), JSON.stringify(gaps.map((d) => by[d])));
  t("the day after a catalog gap is measured from the last real day", by["2026-09-29"].v === 110 && by["2026-09-29"].from === "2026-09-27", JSON.stringify(by["2026-09-29"]));
  t("october 3 stays a real day between the catalog gaps", by["2026-10-03"].v === 160 && by["2026-10-03"].from === "2026-09-29", JSON.stringify(by["2026-10-03"]));
  t("october 5 is measured from october 3, not from the archive day", by["2026-10-05"].v === 180 && by["2026-10-05"].from === "2026-10-03", JSON.stringify(by["2026-10-05"]));
}

{
  const r = indexLine(ten([["2026-10-31", 10], ["2026-11-01", 11], ["2026-11-06", 12]]));
  const by = Object.fromEntries(r.points.map((p) => [p.d, p]));
  t("november 1 to 5 stay null because those files are archive fills", by["2026-11-01"].v === null && by["2026-11-06"].v === 120 && by["2026-11-06"].from === "2026-10-31", JSON.stringify(by["2026-11-01"]));
}

if (fail) { console.error(`public-index-line: ${fail} failed`); process.exit(1); }
console.log("public-index-line: all passed");
