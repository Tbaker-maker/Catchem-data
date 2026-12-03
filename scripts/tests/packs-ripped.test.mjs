import { buildPacksRipped } from "../lib/packs-ripped.mjs";

let fail = 0;
const t = (name, ok) => {
  console.log((ok ? "ok   " : "FAIL ") + name);
  if (!ok) fail++;
};

const secret = 1237;
const snaps = [
  { date: "2026-10-20", graders: { PSA: { total: 400 }, BGS: { total: 10 }, TAG: { total: 99999 } } },
  { date: "2026-11-22", graders: { PSA: { total: secret }, BGS: { total: 20 }, CGC: { total: 3 }, SGC: { total: 1 } } },
];
const item = {
  id: "tcgcsv-1",
  name: "Fixture Lugia",
  set: "Fixture Set",
  setSlug: "fixture",
  pullSource: "https://example.com/rates",
  pullDate: "2026-10-13",
  basisPoints: 100,
  rarityCount: 10,
  snaps,
};

const closed = buildPacksRipped({ asOf: "2026-12-02", capture: null, minGraded: 1, items: [item] });
const closedText = JSON.stringify(closed);
t("null capture publishes nothing", closed.published === false && closed.rows.length === 0 && closed.reason === "not published: capture rate is not on file");
t("null capture does not leak the fixture pop", !closedText.includes(String(secret)) && !closedText.includes("99999") && !closedText.includes("graders"));
t("1 day and 90 day windows say why", closed.windows["1d"].reason.includes("weekly") && closed.windows["90d"].reason.includes("2027-01-19"));

const open = buildPacksRipped({
  asOf: "2026-12-02",
  capture: { low: 0.1, mid: 0.2, high: 0.4 },
  minGraded: 100,
  window: "all",
  items: [item],
});
const openText = JSON.stringify(open);
t("a cleared row is an estimate range with the source line", open.rows.length === 1 && open.rows[0].estimateLow < open.rows[0].estimateMid && open.rows[0].estimateMid < open.rows[0].estimateHigh && open.rows[0].source === "Source: PkmnPrices (GemRate)");
t("the public row does not carry the raw pop", !openText.includes(String(secret)) && !openText.includes("99999") && !openText.includes("total_population"));
t("TAG is not part of the graded copies", open.rows[0].estimateMid === Math.round((secret + 20 + 3 + 1) / 0.2 / (100 / 10000 / 10)));

const thin = buildPacksRipped({
  asOf: "2026-12-02",
  capture: { low: 0.1, mid: 0.2, high: 0.4 },
  minGraded: 100000,
  items: [item],
});
t("a row under the private minimum is not ranked and hides the count", thin.rows.length === 0 && thin.unranked[0].reason === "not ranked: graded copies are under the private minimum" && !JSON.stringify(thin).includes(String(secret)));

const noSource = buildPacksRipped({
  asOf: "2026-12-02",
  capture: { low: 0.1, mid: 0.2, high: 0.4 },
  minGraded: 1,
  items: [{ ...item, pullSource: "" }],
});
t("no pull rate source is not ranked and says so", noSource.unranked[0].reason === "not published: no pull rate source on file");

const week = buildPacksRipped({
  asOf: "2026-12-02",
  capture: { low: 0.1, mid: 0.2, high: 0.4 },
  minGraded: 1,
  window: "7d",
  items: [item],
});
t("7 day publishes when snapshots are at least 7 days apart", week.rows.length === 1 && !JSON.stringify(week).includes(String(secret)));
const tight = buildPacksRipped({
  asOf: "2026-12-02",
  capture: { low: 0.1, mid: 0.2, high: 0.4 },
  minGraded: 1,
  window: "7d",
  items: [{ ...item, snaps: [{ date: "2026-11-20", graders: { PSA: { total: 100 } } }, { date: "2026-11-22", graders: { PSA: { total: 110 } } }] }],
});
t("7 day stays unpublished when the gap is under 7 days", tight.unranked[0].reason.includes("at least 7 days"));

const month = buildPacksRipped({
  asOf: "2026-12-02",
  capture: { low: 0.1, mid: 0.2, high: 0.4 },
  minGraded: 1,
  window: "30d",
  items: [item],
});
t("30 day publishes when the snapshots are far enough apart", month.rows.length === 1 && month.rows[0].from === "2026-10-20" && month.rows[0].to === "2026-11-22");

if (fail) {
  console.log(fail + " failed");
  process.exit(1);
}
console.log("packs ripped ok");
