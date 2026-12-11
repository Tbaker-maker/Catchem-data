// Remaining substance layers, plus the learning kind. Every number in a
// layer has to already be on the row. Year and high claims need 10 dated
// points and 30 days. Newsline is left alone. Rotation gets three layers.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { addRestSubstance, addRestSubstanceAll, yearFloorOk } from "../lib/read-substance-rest.mjs";
import { learningReads } from "../lib/learning-reads.mjs";
import { meaningPasses } from "../lib/read-substance.mjs";
import { publicBoardKindOk } from "../lib/read-quality.mjs";
import { classifyRead } from "../lib/read-type.mjs";
import { checkRead } from "../lib/publish-gate.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const clone = (o) => JSON.parse(JSON.stringify(o));

function chart(n, start) {
  const points = [];
  let t = Date.parse(`${start}T00:00:00Z`);
  for (let i = 0; i < n; i += 1) {
    const price = i === 0 ? 10 : i === n - 1 ? 12 : 11;
    points.push([new Date(t).toISOString().slice(0, 10), price]);
    t += 3 * 86400000;
  }
  return { points };
}

function nums(text) {
  return [...String(text).matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
}

function corpusHas(row, value) {
  const found = nums(JSON.stringify(row));
  return found.some((n) => Math.abs(n - value) < 0.001);
}

function layersOf(row) {
  return [row.plain, row.meaning, row.teach, row.recall, row.watch].filter((s) => typeof s === "string").join("\n");
}

function numbersHold(before, after) {
  const text = layersOf(after);
  return nums(text).every((n) => corpusHas(before, n));
}

const PLAIN = {
  id: "plain-1", kind: "plain", readKind: "plain", board: "hist", name: "Card",
  headline: "Card: $8.00 (Nov 10) to $7.00 (Dec 10) on TCGplayer market. Down 12% in 30 days.",
  changePct: -12.5, windowDays: 30, asOf: "2026-12-10",
  receipt: { from: 8, to: 7, days: 30, startDate: "2026-11-10" },
  tiles: { price: { pct: 12.5, dir: "down", days: 30 } },
};

const CONFLICT = {
  id: "plain-conflict", kind: "plain", readKind: "plain", board: "hist", name: "Card",
  headline: "Card: $6.23 (Nov 10) to $11.58 (Dec 10) on TCGplayer market. Up 15% in 30 days.",
  changePct: 15, windowDays: 30, asOf: "2026-12-10",
  receipt: { from: 8.41, to: 11.58, days: 30 },
};

function setRow(id) {
  return {
    id, kind: "set", readKind: "set", board: "hist", name: "Demo Set",
    headline: "Demo Set, about 30 days: 9 of 31 priced cards up 10% or more, 4 down 10% or more.",
    asOf: "2026-12-10",
    receipt: { set: "Demo Set", priced: 31, up: 9, down: 4, lead: { id: "c1", from: 5, to: 8, start: "2026-11-10" } },
  };
}

export async function run() {
  let fail = 0;
  const t = (name, ok, detail = "") => {
    if (ok) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}${detail ? " :: " + detail : ""}`); }
  };

  const yearAgo = {
    id: "ya-short", kind: "year-ago", readKind: "year-ago", board: "v3", name: "Card",
    headline: "A year ago it was $10.00 on Dec 10, 2025, now $12.00 on Dec 10, 2026 (up 15%).",
    chart: { points: [["2025-12-10", 10], ["2026-12-10", 12]] },
    receipt: { then: { date: "2025-12-10", price: 10 }, now: { date: "2026-12-10", price: 12 }, pct: 15 },
  };
  t("two-point year-ago fails the floor", yearFloorOk(yearAgo) === false);
  const yearAgoOut = addRestSubstance(clone(yearAgo));
  t("two-point year-ago stays unlayered", yearAgoOut.plain == null && yearAgoOut.shape == null);
  t("two-point year-ago does not gain a 1-year high claim", !/new 1-year high/i.test(JSON.stringify(yearAgoOut)));

  const highShort = {
    id: "high-short", kind: "high", readKind: "high", board: "hist", name: "Card",
    headline: "Highest on file: Card, $12.00.",
    price: 12,
    chart: { points: [["2026-01-01", 10], ["2026-12-01", 12]] },
    receipt: { yearExtreme: { date: "2026-06-01", price: 10 }, now: { date: "2026-12-01", price: 12 } },
  };
  const highShortOut = addRestSubstance(clone(highShort));
  t("two-point high stays unlayered", highShortOut.plain == null);
  t("two-point high does not gain a new 1-year high", !/new 1-year high/i.test(JSON.stringify(highShortOut)));

  const highLong = {
    id: "high-long", kind: "high", readKind: "high", board: "hist", name: "Card",
    headline: "Highest on file, back to Jan 2026: Card, $12.00 on TCGplayer market.",
    price: 12,
    chart: chart(12, "2026-01-01"),
    receipt: { startDate: "2026-01-01", yearExtreme: { date: "2026-01-15", price: 10 }, now: { date: "2026-02-03", price: 12 } },
  };
  t("ten points across 30 days pass the floor", yearFloorOk(highLong) === true);
  const highLongOut = addRestSubstance(clone(highLong));
  t("a floored high is layered", !!highLongOut.plain && highLongOut.shape === "Climb", highLongOut.plain || "");
  t("a floored high may repeat highest and does not invent a new 1-year high",
    /highest/i.test(highLongOut.plain || "") && !/new 1-year high/i.test(layersOf(highLongOut)));
  t("floored high numbers stay on the row", numbersHold(highLong, highLongOut));

  const longChart = chart(12, "2026-01-01");
  const lowLong = addRestSubstance({
    id: "low-long", kind: "low", readKind: "low", board: "hist", name: "Card",
    headline: "Lowest on file: Card, $9.00.", price: 9, chart: longChart,
    receipt: { yearExtreme: { price: 11, date: "2026-01-04" }, now: { price: 9, date: "2026-02-03" } },
  });
  const yearLong = addRestSubstance({
    id: "year-long", kind: "year", readKind: "year", board: "hist", name: "Card",
    headline: "One year on: Card, $10.00 to $12.00. Up 15%.", changePct: 15, windowDays: 365, chart: longChart,
    receipt: { from: 10, to: 12, days: 365 },
  });
  const agoLong = addRestSubstance({
    id: "ya-long", kind: "year-ago", readKind: "year-ago", board: "v3", name: "Card",
    headline: "A year ago it was $10.00, now $12.00 (up 15%).", chart: longChart,
    receipt: { then: { price: 10 }, now: { price: 12 }, pct: 15 },
  });
  const rangeLong = addRestSubstance({
    id: "range-long", kind: "year-range", readKind: "year-range", board: "v3", name: "Card",
    headline: "Near the low end of its 12-month range: Card, $4.50.", chart: longChart,
    receipt: { edge: "low", low: { price: 4 }, high: { price: 9 }, now: { price: 4.5 }, spanDays: 33 },
  });
  t("low, year, year-ago, and year-range layer once the floor holds",
    !!lowLong.plain && lowLong.shape === "Collapse" && !!yearLong.plain && !!agoLong.plain && !!rangeLong.plain && rangeLong.meaning.includes("$4.00") && !/new 1-year high/i.test([lowLong, yearLong, agoLong, rangeLong].map(layersOf).join("\n")));

  const rangeShort = {
    id: "range-short", kind: "year-range", readKind: "year-range", board: "v3", name: "Card",
    headline: "Near the low end of its 12-month range: Card, $4.50.",
    chart: { points: [["2026-01-01", 4], ["2026-06-01", 9], ["2026-12-01", 4.5]] },
    receipt: { edge: "low", low: { price: 4 }, high: { price: 9 }, now: { price: 4.5 }, spanDays: 300 },
  };
  t("a 3-point year-range stays unlayered", addRestSubstance(clone(rangeShort)).plain == null);

  const tile = addRestSubstance(clone(PLAIN));
  const tileText = layersOf(tile);
  t("unsigned tile pct renders down 12.5%", tileText.includes("down 12.5%"), tileText);
  t("unsigned tile pct does not render a minus", !/-12\.5/.test(tileText) && !/\u2212/.test(tileText));
  t("plain layers pass the strip test", meaningPasses(tile.meaning || ""));
  t("plain numbers stay on the row", numbersHold(PLAIN, tile));

  const conflict = addRestSubstance(clone(CONFLICT));
  const conflictText = layersOf(conflict);
  t("headline dollars win when the receipt disagrees", conflictText.includes("$6.23") && conflictText.includes("$11.58") && !conflictText.includes("8.41"), conflictText);
  t("watch does not invent a 20% bar", !!conflict.watch && !/20%/.test(conflict.watch), conflict.watch || "");

  const sets = addRestSubstanceAll([setRow("set-a"), setRow("set-b")]);
  t("set meaning does not open with the set-total boilerplate", sets.every((row) => !/^The set has\b/i.test(row.meaning || "")) && sets.every((row) => /^\d+ of \d+/.test(row.meaning || "")));
  t("neighboring set reads do not share a meaning template", sets[0].meaning !== sets[1].meaning, `${sets[0].meaning} || ${sets[1].meaning}`);
  t("set meaning names 9 of 31 and the lead prices stay in teach", sets[0].meaning.includes("9 of 31") && (sets[0].teach.includes("$5.00") || sets[1].teach.includes("$5.00")));
  t("set numbers stay on the row", numbersHold(setRow("set-a"), sets[0]));

  const season = addRestSubstance({
    id: "season-1", kind: "season", readKind: "season", board: "v3", name: "Card",
    headline: "Card: in the same 30 days last year, $4.00 on Nov 1 to $5.00 on Dec 1 (up 25%).",
    receipt: { mode: "calendar", start: { price: 4, date: "2025-11-01" }, end: { price: 5, date: "2025-12-01" }, pct: 25 },
  });
  t("season layers without a year-high claim", !!season.plain && season.shape === "Season" && !/1-year high|year high/i.test(layersOf(season)), layersOf(season));

  const back = addRestSubstance({
    id: "back-1", kind: "backto", readKind: "backto", board: "hist", name: "Card",
    headline: "Back to its Jan 1 price: Card, $10.00 (Dec 10), $10.00 then. In between it reached $16.00.",
    receipt: { then: 10, now: 10, between: { date: "2026-06-01", price: 16 } },
  });
  t("backto layers from its three prices", !!back.plain && back.meaning.includes("$16.00") && back.recall.endsWith("?"), layersOf(back));

  const band = addRestSubstance({
    id: "rarity-1", kind: "rarity-band", readKind: "rarity-band", board: "v3", name: "Demo",
    headline: "Illustration Rare cards in Demo: 8 of 10 fell, median -4.2%.",
    receipt: { set: "Demo", rarity: "Illustration Rare", n: 10, up: 2, down: 8, median: -4.2 },
  });
  t("signed band median renders down 4.2% with no minus", layersOf(band).includes("down 4.2%") && !/-4\.2/.test(layersOf(band)), layersOf(band));

  const artist = addRestSubstance({
    id: "artist-1", kind: "artist-band", readKind: "artist-band", board: "v3", name: "Sample Artist",
    headline: "Cards illustrated by Sample Artist: 8 of 10 rose, median +5%.",
    receipt: { artist: "Sample Artist", n: 10, up: 8, down: 1, median: 5 },
  });
  t("artist layer restates the name and does not say creator", layersOf(artist).includes("Sample Artist") && !/\bcreator\b/i.test(layersOf(artist)), layersOf(artist));

  const cycle = addRestSubstance({
    id: "cycle-1", kind: "release-cycle", readKind: "release-cycle", board: "v3", name: "Demo",
    headline: "Demo is 60 days after release. Median +5.5% on 9 cards. Earlier sets median -3% across 4 sets.",
    receipt: { slug: "demo", age: 60, own: 5.5, peers: -3, peerN: 4 },
  });
  t("release-cycle watch uses the row median and not a 20% bar", !!cycle.watch && !/20%/.test(cycle.watch) && !/\bpeers?\b/i.test(layersOf(cycle)), layersOf(cycle));

  const rotation = addRestSubstance({
    id: "rot-1", kind: "rotation", readKind: "rotation", board: "v3", name: "Rotation",
    headline: "Standard right now: 12 sets, marks G, H.",
    path: "Standard right now: 12 sets, marks G, H.",
    receipt: { sets: 12, marks: ["G", "H"], asOf: "2026-12-10" },
  });
  t("rotation has plain, teach, and recall only",
    !!rotation.plain && !!rotation.teach && rotation.recall.endsWith("?") && rotation.meaning == null && rotation.watch == null && rotation.shape == null,
    JSON.stringify({ plain: rotation.plain, meaning: rotation.meaning, watch: rotation.watch, shape: rotation.shape }));

  const news = { id: "news-1", kind: "newsline", readKind: "newsline", board: "v3", headline: "A title (Source, Dec 10).", path: "A title (Source, Dec 10)." };
  t("newsline is unchanged", JSON.stringify(addRestSubstance(clone(news))) === JSON.stringify(news));

  const deep = { id: "deep-1", kind: "deep", deep: "steady", headline: "A deep row.", path: "A deep row." };
  t("the first-pass kinds are left to that pass", JSON.stringify(addRestSubstance(clone(deep))) === JSON.stringify(deep));

  const again = addRestSubstance(clone(tile));
  t("the pass is idempotent", JSON.stringify(again) === JSON.stringify(tile));

  const learned = learningReads({
    sets: { sets: [
      { slug: "new-gap", name: "New Gap", release: "2024-06-01", single: 10, priced: 12 },
      { slug: "old-gap", name: "Old Gap", release: "2020-01-01", single: 8, priced: 9 },
      { slug: "mid", name: "Mid Match", release: "2022-01-01", single: 7, priced: 7 },
      { slug: "also", name: "Also Gap", release: "2023-01-01", single: 6, priced: 8 },
      { slug: "no-date", name: "No Date", single: 5, priced: 5 },
      { slug: "empty", name: "Empty", release: "2024-01-01", single: 0, priced: 4 },
    ] },
    cards: {
      a: { name: "Pikachu", setId: "s1" },
      b: { name: "Pikachu", setId: "s2" },
      c: { name: "Pikachu", setId: "s1" },
      d: { name: "Abra", setId: "s1" },
      e: { name: "Abra", setId: "s2" },
    },
    asOf: "2026-12-10",
    maxSets: 3,
  });
  t("fixture learning reads are more than zero", learned.length === 4, String(learned.length));
  const names = learned.map((row) => row.receipt.slug || row.receipt.name);
  t("learning skips a missing release and a zero single count", !names.includes("no-date") && !names.includes("empty") && !names.includes("No Date"));
  t("learning keeps the three newest complete sets", names.slice(0, 3).join(",") === "new-gap,also,mid", names.join(","));
  const nameRow = learned.find((row) => row.receipt.cards);
  t("the repeated name is the one on more cards", nameRow && nameRow.receipt.name === "Pikachu" && nameRow.receipt.cards === 3 && nameRow.receipt.sets === 2);
  const fixtureBlob = JSON.stringify({
    sets: [10, 12, 8, 9, 7, 6, 8],
    cards: { Pikachu: 3, sets: 2 },
  });
  t("every headline number on the fixture is a fixture number", learned.every((row) => nums(row.headline).every((n) => nums(fixtureBlob).some((v) => Math.abs(v - n) < 0.001) || [2024, 6, 1, 2020, 2022, 2023, 2026, 12, 10].includes(n))));

  const tie = learningReads({
    cards: {
      a: { name: "Pikachu", setId: "s1" },
      b: { name: "Pikachu", setId: "s2" },
      c: { name: "Abra", setId: "s3" },
      d: { name: "Abra", setId: "s4" },
    },
    asOf: "2026-12-10",
  });
  t("an equal name count tie-breaks by name", tie.length === 1 && tie[0].receipt.name === "Abra");

  const layeredLearn = addRestSubstanceAll(learned);
  t("learning rows gain all five layers", layeredLearn.every((row) => row.plain && row.meaning && row.teach && row.recall.endsWith("?") && row.watch && row.shape));
  t("learning meaning is not set-total boilerplate", layeredLearn.every((row) => !/^The set has\b/i.test(row.meaning)));
  t("learning copy has no em dash, no sold, no creator", layeredLearn.every((row) => !/[\u2014\u2013]/.test(layersOf(row)) && !/\b(?:sold|sales|creator|collectr)\b/i.test(layersOf(row))));
  t("learning numbers in the layers are on the row", layeredLearn.every((row, i) => numbersHold(learned[i], row)));
  t("learning is a public kind and not an unknown lead type",
    learned.every((row) => publicBoardKindOk(row)) && classifyRead({ kind: "learning" }).where === "unmapped");
  const gated = checkRead(layeredLearn[0]);
  t("a learning read passes the publish gate", gated.read && !gated.flags.some((f) => f.action === "drop"), gated.flags.map((f) => `${f.rule}:${f.note || f.phrase || ""}`).join("; "));

  const setsDoc = JSON.parse(await readFile(join(ROOT, "research/assets/public/sets.json"), "utf8"));
  const cat = JSON.parse(await readFile(join(ROOT, "data/card-catalogue.json"), "utf8"));
  const live = learningReads({ sets: setsDoc, cards: cat.cards, asOf: "2026-12-10", maxSets: 3 });
  t("real sets and the catalogue produce learning reads", live.length > 0, String(live.length));
  const bySlug = new Map((setsDoc.sets || []).map((s) => [s.slug, s]));
  t("real set reads copy single, priced, and release", live.filter((row) => row.receipt.slug).every((row) => {
    const set = bySlug.get(row.receipt.slug);
    return set && row.receipt.single === set.single && row.receipt.priced === set.priced && row.receipt.release === set.release;
  }));
  const counted = new Map();
  for (const card of Object.values(cat.cards || {})) {
    const name = String(card?.name || "").trim();
    const setId = String(card?.setId || "").trim();
    if (!name || !setId) continue;
    let hit = counted.get(name);
    if (!hit) { hit = { n: 0, sets: new Set() }; counted.set(name, hit); }
    hit.n += 1;
    hit.sets.add(setId);
  }
  let best = null;
  for (const [name, hit] of counted) {
    if (name.length < 2 || name.length > 80 || /[\u2014\u2013]/.test(name) || /\b(?:sold|sales|creator|collectr)\b/i.test(name)) continue;
    if (hit.n < 2 || hit.sets.size < 2) continue;
    if (!best || hit.n > best.n || (hit.n === best.n && hit.sets.size > best.sets) || (hit.n === best.n && hit.sets.size === best.sets && name < best.name)) {
      best = { name, n: hit.n, sets: hit.sets.size };
    }
  }
  const liveName = live.find((row) => row.receipt.cards);
  t("the catalogue name read matches an independent count", !!liveName && !!best && liveName.receipt.name === best.name && liveName.receipt.cards === best.n && liveName.receipt.sets === best.sets, `${liveName?.receipt?.name} ${liveName?.receipt?.cards} vs ${best?.name} ${best?.n}`);
  const liveLayers = addRestSubstanceAll(live);
  t("real learning rows layer with no invented number", liveLayers.every((row, i) => row.plain && row.recall.endsWith("?") && numbersHold(live[i], row) && !/\b(?:sold|creator|collectr)\b/i.test(layersOf(row))));

  console.log(`read substance rest suite: ${fail} failed`);
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("read-substance-rest.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
