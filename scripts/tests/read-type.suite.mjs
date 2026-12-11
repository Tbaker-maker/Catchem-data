// Five lead types. Fixture floors only. The private file is not read here.
import { readFileSync } from "node:fs";
import { classifyRead, readTypeOf } from "../lib/read-type.mjs";
import { PATHWAYS } from "../lib/ppp-reads/pathways.mjs";
import { demandEligible, liquidityEligible, marketsEligible, validEligibility } from "../lib/feed-eligible.mjs";
import { interestScore, leadIds, yearUpRead } from "../lib/feed-rank.mjs";

const FAKE_SHARE = 0.5;
const FAKE_FLOORS = { markets: { minPriced: 4 }, liquidity: { minStartCount: 3 }, demand: { minPriced: 4 } };

function price(id, extra) {
  return {
    id,
    readKind: "plain",
    kind: "plain",
    windowDays: 7,
    changePct: 12,
    price: 12,
    receipt: { from: 10, to: 12 },
    headline: `Up 12% in 7 days: Card ${id} went from $10.00 to $12.00.`,
    ...extra,
  };
}

function year(id) {
  return price(id, {
    readKind: "high",
    kind: "high",
    windowDays: 362,
    changePct: 80,
    price: 40,
    receipt: { from: 10, to: 40 },
    headline: `Up 80% in 362 days: Card ${id} went from $10.00 to $40.00.`,
  });
}

export async function run() {
  let fail = 0;
  const t = (name, ok) => {
    if (ok) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}`); }
  };

  t("a plain move is prices and a news line is not a type", readTypeOf(price("p")) === "prices" && readTypeOf({ id: "n", kind: "newsline", readKind: "newsline" }) === "");
  t("a kind that is not in the table stays unknown", classifyRead({ kind: "fresh-kind" }).where === "unknown");
  t("an invalid eligibility file fails closed", validEligibility(null) === null && validEligibility({}) === null && validEligibility({ markets: { minPriced: 0 }, liquidity: { minStartCount: 3 }, demand: { minPriced: 4 } }) === null);
  t("a valid fake file passes", validEligibility(FAKE_FLOORS).demand.minPriced === FAKE_FLOORS.demand.minPriced);

  const heat = { id: "heat", kind: "setheat", readKind: "setheat", startDate: "2026-12-01", endDate: "2026-12-08", asOf: "2026-12-08", receipt: { priced: 10, n: 2, start: "2026-12-01", end: "2026-12-08" } };
  const listed = { id: "listed", kind: "listings", readKind: "listings", asOf: "2026-12-08", receipt: { n: 8, prev: 6, date: "2026-12-08", prevDate: "2026-12-07" } };
  const broad = { id: "broad", kind: "breadth", readKind: "breadth", receipt: { priced: 10, up: 2, down: 3, flat: 4, mid: 1, unread: 0 } };
  const broken = { id: "broken", kind: "breadth", readKind: "breadth", receipt: { priced: 10, up: 2, down: 3, flat: 1, mid: 1, unread: 0 } };
  const floors = validEligibility(FAKE_FLOORS);
  t("setheat, listings and breadth can be eligible under fake floors", marketsEligible(heat, floors, true) && liquidityEligible(listed, floors) && demandEligible(broad, floors));
  t("breadth whose buckets do not sum is not eligible", demandEligible(broken, floors) === false);
  t("setheat is not eligible when the meter is unpublished", marketsEligible(heat, floors, false) === false);
  t("setheat is not eligible when the file is missing", marketsEligible(heat, null, true) === false);
  const quietPrice = { id: "quiet-price", kind: "plain", readKind: "plain", headline: "A card." };
  t("prices still need a scored move", !(interestScore(quietPrice) > 0) && !leadIds([quietPrice, heat], null, 8, { yearUpShare: FAKE_SHARE, eligibility: FAKE_FLOORS, meterPublished: true }).includes("quiet-price"));

  const pool = [year("y0"), year("y1"), year("y2"), year("y3"), price("w0"), price("w1", { changePct: 9 }), heat, listed, broad];
  const turn = { yearUpShare: FAKE_SHARE, eligibility: FAKE_FLOORS, meterPublished: true };
  const ids = leadIds(pool, null, 8, turn);
  const byId = new Map(pool.map((row) => [row.id, row]));
  const picked = ids.map((id) => byId.get(id));
  t("every lead row has one of the five types", picked.every((row) => ["markets", "prices", "liquidity", "demand", "grading"].includes(readTypeOf(row))));
  t("the lead holds each eligible type", ["markets", "prices", "liquidity", "demand"].every((type) => picked.some((row) => readTypeOf(row) === type)));
  const firstRepeat = (() => {
    const seen = new Set();
    for (let i = 0; i < picked.length; i += 1) {
      const type = readTypeOf(picked[i]);
      if (seen.has(type)) return i;
      seen.add(type);
    }
    return picked.length;
  })();
  const typesBefore = new Set(picked.slice(0, firstRepeat).map(readTypeOf));
  const typesAll = new Set(picked.map(readTypeOf));
  t("one of each type comes before any type repeats", [...typesAll].every((type) => typesBefore.has(type)));
  t("a past-year-up read does not lead and does not sit back to back", !yearUpRead(picked[0]) && picked.every((row, i) => i === 0 || !(yearUpRead(row) && yearUpRead(picked[i - 1]))));
  const yearCount = picked.filter(yearUpRead).length;
  t("the fake share holds", yearCount / picked.length <= FAKE_SHARE + 1e-9);
  t("a missing cap keeps year-up reads out", leadIds(pool, null, 8, { yearUpShare: 0, eligibility: FAKE_FLOORS, meterPublished: true }).every((id) => !yearUpRead(byId.get(id))));
  t("the same input returns the same lead", JSON.stringify(leadIds(pool, null, 8, turn)) === JSON.stringify(ids));

  t("a sealed chase is a prices read and a deep market count is a demand read", readTypeOf({ id: "chase", kind: "sealedchase", readKind: "sealedchase" }) === "prices" && classifyRead({ id: "dm", kind: "deep", readKind: "deep", deep: "market" }).type === "demand");
  // Dec 11, 2026: the rebuilt board carried a long-history "low" row the table
  // did not know, and the nightly withheld every read.
  t("every long-history kind the board mixes is typed", ["high", "low", "year", "plain", "backto", "set"].every((k) => classifyRead({ kind: k, readKind: k, board: "hist" }).where !== "unknown"));
  t("every PkmnPrices fact pathway is typed", PATHWAYS.every((p) => classifyRead({ kind: p.id, readKind: p.id }).where !== "unknown"));
  t("the fact pathways land in their lanes", readTypeOf({ kind: "sold-gap" }) === "prices" && readTypeOf({ kind: "range52" }) === "prices" && readTypeOf({ kind: "sold-pace" }) === "demand" && readTypeOf({ kind: "sell-through" }) === "liquidity" && readTypeOf({ kind: "graded-spread" }) === "grading" && readTypeOf({ kind: "gem-rate" }) === "grading");

  const manyPrices = [];
  for (let i = 0; i < 12; i += 1) {
    const to = 12 + i;
    manyPrices.push(price("rp" + i, { changePct: (to - 10) * 10, price: to, receipt: { from: 10, to }, headline: `Up ${(to - 10) * 10}% in 7 days: Card rp${i} went from $10.00 to $${to.toFixed(2)}.` }));
  }
  const rotPool = [...manyPrices,
    { ...heat, id: "heat-a" }, { ...heat, id: "heat-b" }, { ...heat, id: "heat-c" },
    { ...listed, id: "listed-a" }, { ...listed, id: "listed-b" }, { ...listed, id: "listed-c" },
    { ...broad, id: "broad-a" }, { ...broad, id: "broad-b" }, { ...broad, id: "broad-c" }];
  const rotIds = leadIds(rotPool, null, 20, turn);
  const rotById = new Map(rotPool.map((row) => [row.id, row]));
  const rotPicked = rotIds.map((id) => rotById.get(id));
  const rotTypes = rotPicked.map((row) => readTypeOf(row));
  t("a skewed pool still rotates: the first 12 hold three of each eligible type", ["markets", "prices", "liquidity", "demand"].every((type) => rotTypes.slice(0, 12).filter((x) => x === type).length === 3));
  t("the first four lead reads are four different types", new Set(rotTypes.slice(0, 4)).size === 4);
  t("prices fill only after the other eligible types run out", rotTypes.filter((x) => x === "prices").length === 11 && rotPicked.length === 20);

  const live = JSON.parse(readFileSync(new URL("../../research/assets/public/reads.json", import.meta.url), "utf8"));
  const unknown = (live.reads || []).filter((row) => classifyRead(row).where === "unknown");
  t("every checked-in read is mapped or on the unmapped list", unknown.length === 0);
  const liveIds = leadIds(live.reads, null, 20, turn);
  const liveAgain = leadIds(live.reads, null, 20, turn);
  t("the checked-in lead order is deterministic", JSON.stringify(liveIds) === JSON.stringify(liveAgain));
  const liveById = new Map((live.reads || []).map((row) => [row.id, row]));
  const livePicked = liveIds.map((id) => liveById.get(id)).filter(Boolean);
  const eligibleTypes = new Set();
  for (const row of live.reads || []) {
    const type = readTypeOf(row);
    if (type === "prices" && interestScore(row) > 0) eligibleTypes.add(type);
    if (type === "markets" && marketsEligible(row, floors, true)) eligibleTypes.add(type);
    if (type === "liquidity" && liquidityEligible(row, floors)) eligibleTypes.add(type);
    if (type === "demand" && demandEligible(row, floors)) eligibleTypes.add(type);
  }
  const first20 = livePicked.slice(0, 20);
  t("the checked-in first 20 holds every type that is eligible", [...eligibleTypes].every((type) => first20.some((row) => readTypeOf(row) === type)));
  t("grading stays out of the lead pool", !first20.some((row) => readTypeOf(row) === "grading"));

  console.log(`read type suite: ${fail} failed`);
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("read-type.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
