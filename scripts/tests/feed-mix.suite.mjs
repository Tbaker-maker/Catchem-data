// Mixed feed: a year-up flood fails. The cap, using a fake share, leaves a mix.
import { readFileSync } from "node:fs";
import { applyYearUpCap, leadIds, mixKinds, mixWithinCap, orderMixedFeed, yearUpRead } from "../lib/feed-rank.mjs";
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
  t("the lead is not a year-up read when another read is eligible", cappedIds[0].startsWith("w"));
  const backToBack = (ids) => ids.some((id, i) => i > 0 && id.startsWith("y") && ids[i - 1].startsWith("y"));
  t("year-up reads are not back to back when another read can separate them", backToBack(cappedIds) === false);
  const shortWeeks = [40, 30].map((pct, i) => week(`s${i}`, pct));
  const shortIds = leadIds(onlyYear.concat(shortWeeks), null, 8, { yearUpShare: FAKE_SHARE });
  t("a short mix stays under the cap instead of refilling with year-up reads", shortIds.length === 4 && shortIds.filter((id) => id.startsWith("y")).length === 2 && shortIds[0].startsWith("s") && backToBack(shortIds) === false);
  t("only year-up candidates publish none rather than an all year-up lead", leadIds(onlyYear, null, 8, { yearUpShare: FAKE_SHARE }).length === 0);
  t("since last year is a year-up read and a 30 day last-year line is not", yearUpRead({ id: "since", changePct: 5, headline: "Up 5% since last year: Card went from $10.00 to $12.00." }) === true && yearUpRead({ id: "season", windowDays: 30, changePct: 5, headline: "In the 30 days after its release date last year: up 5%." }) === false);
  const prior = [{ id: "w0", on: "2026-12-06" }, { id: "w0", on: "2026-12-07" }];
  const rotated = leadIds(pool, null, 8, { yearUpShare: FAKE_SHARE, history: prior, asOf: "2026-12-08", margin: 1.5 });
  t("a repeat lead moves to another non year-up read", rotated[0] !== "w0" && rotated[0].startsWith("w") && backToBack(rotated) === false);
  function move(partial) {
    return {
      price: 12,
      changePct: partial.changePct,
      receipt: { from: 10, to: 12 },
      headline: partial.headline,
      ...partial,
    };
  }
  const kinds = [
    move({ id: "k7", readKind: "plain", family: "plain", set: "Set A", sku: "sku-7", windowDays: 7, changePct: 11, headline: "Up 11% in 7 days: Card k7 went from $10.00 to $12.00." }),
    move({ id: "k30", readKind: "plain", family: "thirty", set: "Set B", sku: "sku-30", windowDays: 30, changePct: 12, headline: "Up 12% in 30 days: Card k30 went from $10.00 to $12.00." }),
    move({ id: "kdown", readKind: "plain", family: "down", set: "Set C", sku: "sku-down", windowDays: 14, changePct: -9, headline: "Down 9% in 14 days: Card kdown went from $12.00 to $10.00." }),
    move({ id: "kgrade", readKind: "grading", family: "grading", set: "Set D", sku: "sku-grade", windowDays: 14, changePct: 8, headline: "Up 8% in 14 days: Card kgrade went from $10.00 to $12.00." }),
    move({ id: "kmkt", readKind: "mktmove", family: "market", set: "Set E", sku: "sku-mkt", windowDays: 14, changePct: 7, headline: "Up 7% in 14 days: Card kmkt went from $10.00 to $12.00." }),
    move({ id: "kheat", readKind: "setheat", family: "heatmap", set: "Set F", sku: "sku-heat", windowDays: 14, changePct: 6, headline: "Up 6% in 14 days: Card kheat went from $10.00 to $12.00." }),
    move({ id: "krip", readKind: "rip", family: "pack-destruction", set: "Set G", sku: "sku-rip", windowDays: 14, changePct: 5, headline: "Up 5% in 14 days: Card krip went from $10.00 to $12.00." }),
    move({ id: "ksupply", readKind: "listings", family: "supply", set: "Set H", sku: "sku-supply", windowDays: 14, changePct: 4, headline: "Up 4% in 14 days: Card ksupply went from $10.00 to $12.00." }),
    move({ id: "klearn", readKind: "learning", family: "learning", set: "Set I", sku: "sku-learn", windowDays: 14, changePct: 3, headline: "Up 3% in 14 days: Card klearn went from $10.00 to $12.00." }),
  ];
  const mixed = orderMixedFeed(kinds, FAKE_SHARE, 9);
  const mixedIds = mixed.rows.map((row) => row.id);
  t("one real candidate per kind is published and none is a placeholder", mixedIds.length === 9 && kinds.every((row) => mixedIds.includes(row.id)) && mixedIds.every((id) => !id.includes("placeholder")));
  const noLearn = orderMixedFeed(kinds.filter((row) => row.id !== "klearn"), FAKE_SHARE, 9);
  t("a kind with no candidate is absent", noLearn.rows.length === 8 && !noLearn.rows.some((row) => mixKinds(row).includes("learning")));
  const quiet = { id: "learn-quiet", readKind: "learning", family: "learning", headline: "A note about a mechanic." };
  t("a learning row that fails the interest gate stays out", !leadIds([kinds[0], quiet], null, 8, { yearUpShare: FAKE_SHARE }).includes("learn-quiet"));
  const spread = orderMixedFeed([
    move({ id: "a", readKind: "plain", family: "alpha", set: "Same", sku: "card-a", windowDays: 7, changePct: 20, headline: "Up 20% in 7 days: Card a went from $10.00 to $12.00." }),
    move({ id: "b", readKind: "plain", family: "beta", set: "Same", sku: "card-b", windowDays: 7, changePct: 18, headline: "Up 18% in 7 days: Card b went from $10.00 to $12.00." }),
    move({ id: "c", readKind: "plain", family: "gamma", set: "Other", sku: "card-c", windowDays: 7, changePct: 16, headline: "Up 16% in 7 days: Card c went from $10.00 to $12.00." }),
  ], FAKE_SHARE, 3);
  t("similar reads are not neighbours when the pool can separate them", spread.variety.ok === true && spread.rows[0].set !== spread.rows[1].set);
  const stuck = orderMixedFeed([
    move({ id: "d1", readKind: "plain", family: "plain", set: "Only", sku: "card-1", windowDays: 7, changePct: 20, headline: "Up 20% in 7 days: Card d1 went from $10.00 to $12.00." }),
    move({ id: "d2", readKind: "plain", family: "plain", set: "Only", sku: "card-2", windowDays: 7, changePct: 18, headline: "Up 18% in 7 days: Card d2 went from $10.00 to $12.00." }),
    move({ id: "d3", readKind: "plain", family: "plain", set: "Only", sku: "card-3", windowDays: 7, changePct: 16, headline: "Up 16% in 7 days: Card d3 went from $10.00 to $12.00." }),
  ], FAKE_SHARE, 3);
  t("similar reads sit together only when nothing else can separate them", stuck.variety.ok === false && /nothing else/.test(stuck.variety.reason));
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("feed-mix.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
