// Mixed feed: a year-up flood fails. The cap, using a fake share, leaves a mix.
import { readFileSync } from "node:fs";
import { applyYearUpCap, leadIds, mixWithinCap, yearUpRead } from "../lib/feed-rank.mjs";
import { validYearUpCap } from "../lib/feed-year-up.mjs";

const FAKE_SHARE = 0.5;

function year(id, pct) {
  return {
    id,
    readKind: "high",
    windowDays: 362,
    changePct: pct,
    price: 40,
    receipt: { from: 10, to: 40 },
    headline: `Up ${pct}% in 362 days: Card ${id} went from $10.00 to $40.00.`,
  };
}

function week(id, pct) {
  return {
    id,
    readKind: "plain",
    windowDays: 7,
    changePct: pct,
    price: 12,
    receipt: { from: 10, to: 12 },
    headline: `Up ${pct}% in 7 days: Card ${id} went from $10.00 to $12.00.`,
  };
}

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };
  const onlyYear = [400, 350, 300, 250, 200, 150, 100, 80].map((pct, i) => year(`y${i}`, pct));
  t("a feed made only of year-up reads fails the mix cap", mixWithinCap(onlyYear, FAKE_SHARE) === false && onlyYear.every(yearUpRead));
  const weeks = [40, 30, 20, 15].map((pct, i) => week(`w${i}`, pct));
  const pool = onlyYear.concat(weeks);
  const open = leadIds(pool, null, 8);
  t("without the cap the biggest year-up reads take the lead", open.length === 8 && open.every((id) => id.startsWith("y")));
  const cappedIds = leadIds(pool, null, 8, { yearUpShare: FAKE_SHARE });
  const byId = new Map(pool.map((row) => [row.id, row]));
  const capped = cappedIds.map((id) => byId.get(id));
  t("the cap keeps a mixed lead inside the fake share", cappedIds.length === 8 && mixWithinCap(capped, FAKE_SHARE) && capped.some(yearUpRead) && capped.some((row) => !yearUpRead(row)));
  t("excess year-up reads are demoted and the best other reads are promoted", cappedIds.filter((id) => id.startsWith("y")).length === 4 && weeks.every((row) => cappedIds.includes(row.id)) && !cappedIds.includes("y4"));
  const closed = leadIds(pool, null, 8, { yearUpShare: 0 });
  t("a missing cap fails closed and promotes other reads", closed.length === 4 && closed.every((id) => id.startsWith("w")));
  const ranked = pool.slice().sort((a, b) => b.changePct - a.changePct);
  const applied = applyYearUpCap(ranked, FAKE_SHARE, 8);
  t("applyYearUpCap on the same pool is a mixed feed", mixWithinCap(applied, FAKE_SHARE) && !applied.every(yearUpRead));
  t("a short window is not a year-up read", yearUpRead(weeks[0]) === false);
  t("a down year window is not a year-up read", yearUpRead({ id: "down", windowDays: 362, changePct: -12, headline: "Down 12% in 362 days." }) === false);
  t("an invalid cap does not pass", validYearUpCap(null) === null && validYearUpCap({}) === null && validYearUpCap({ maxYearUpShare: 1 }) === null && validYearUpCap({ maxYearUpShare: 0 }) === null && validYearUpCap({ maxYearUpShare: FAKE_SHARE }).maxYearUpShare === FAKE_SHARE);
  const src = readFileSync(new URL("../lib/feed-rank.mjs", import.meta.url), "utf8") + readFileSync(new URL("../lib/feed-year-up.mjs", import.meta.url), "utf8");
  t("public mix files do not bake the private share", !/maxYearUpShare\s*[:=]\s*0\.\d+/.test(src));
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("feed-mix.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
