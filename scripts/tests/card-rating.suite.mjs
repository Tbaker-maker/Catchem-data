import { useTestSpec } from "./use-test-spec.mjs";
import { liveHoldDoc, loadCheckIds } from "../lib/price-hold-live.mjs";
import { mkdtemp, writeFile as writeFileT, rm as rmT } from "node:fs/promises";
import { tmpdir } from "node:os";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pullBands, groupIndex, peerPools, bare, RATING_WEIGHTS, peerValue, verdictOf, buildRatings, ratingReads, cleanCopy, shardOf, GROUPS, artistPremiums } from "../lib/card-rating.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let fail = 0;
const t = (name, cond) => { if (cond) console.log("  ok ", name); else { fail++; console.error("  FAIL", name); } };

export async function run() {
  useTestSpec();
  fail = 0;
  t("read names drop number and variant suffixes", bare("Pheromosa & Buzzwole GX (192) (Alternate Full Art)") === "Pheromosa & Buzzwole GX" && bare("Fuecoco ex - 147/128") === "Fuecoco ex" && bare("Houndoom (H11)") === "Houndoom" && bare("Umbreon VMAX (Alternate Art Secret)") === "Umbreon VMAX" && bare("Mr. Mime") === "Mr. Mime");
  {
    const today0 = "2026-10-12";
    const mk0 = (i, p, extra = {}) => ({ id: `tcgcsv-${900 + i}`, name: `Mon${i}`, num: `${i}/9`, kind: "single", rarity: "Illustration Rare", set: "SV: T", setSlug: "sv-t", release: "2024-01-01", printing: "Holofoil", printings: [], hist: [["2026-07-10", p / 2], ["2026-10-12", p]], asOf: today0, ...extra });
    // Pikachu headliner alone in its band against 6 low-band cards: no verdict.
    const pr0 = [{ setSlug: "sv-t", rarity: "Illustration Rare", tag: null, pct: 7.7, sourceUrl: "https://x", published: "2024-01-01" }];
    const l0 = buildRatings({ rows: [mk0(1, 50, { name: "Pikachu" }), ...Array.from({ length: 6 }, (_, i) => mk0(i + 2, 10))], today: today0, pullRates: pr0 });
    const pk = l0.find((r) => r.name === "Pikachu");
    t("unmatched popularity gives no verdict", pk.verdict === null && pk.verdictNote === "Not enough similar cards for a fair comparison" && !pk.factors.peer);
    t("near its own high is flagged", pk.nearHigh && pk.nearHigh.price === 50 && pk.nearHigh.date === today0);
    t("matched band still gets a verdict", l0.filter((r) => r.name !== "Pikachu").every((r) => r.verdict === "Priced in line with similar cards" && r.peers.matched));
    t("pool lists every comparison card with price and date", (() => { const p = (Object.entries(peerPools(l0)).find(([k]) => /~pr0~low$/.test(k))?.[1] || []); return p.length === 6 && p.every((x) => x[0] && x[4] > 0 && /^\d{4}-/.test(x[5])); })());
  }
  {
    const pts = new Map(Array.from({ length: 6 }, (_, i) => [`c${i}`, [["2026-09-28", 10 + i], ["2026-10-12", 20 + i]]]));
    const ix = groupIndex([...pts.keys()].map((id) => ({ id })), pts, "2026-10-12", "2026-09-20");
    t("index points: dated total, typical and n; no filled days", ix.length === 3 && ix[2][0] === "2026-10-12" && ix[2][1] === 135 && ix[2][2] === 22.5 && ix[2][3] === 6 && ix[0][0] === "2026-09-28");
    t("index skips days with under 5 priced cards", groupIndex([{ id: "c0" }], pts, "2026-10-12", "2026-09-20").length === 0);
  }
  t("weights add to 100", Object.values(RATING_WEIGHTS).reduce((a, b) => a + b, 0) === 100);
  t("peer value at median is 0.5", peerValue(10, 10) === 0.5);
  t("half the median scores 0.75", peerValue(5, 10) === 0.75);
  t("no median, no peer value", peerValue(5, null) === null);
  t("verdict wording", verdictOf(0.5) === "Priced below similar cards" && verdictOf(2) === "Priced above similar cards" && verdictOf(1) === "Priced in line with similar cards");
  t("advice phrases caught", !cleanCopy("you should buy these") && !cleanCopy("load up on these") && !cleanCopy("a good time to buy") && cleanCopy("Buy on eBay") && !cleanCopy("a \u2014 b") && cleanCopy("Priced below similar cards"));
  t("shard stable", shardOf("tcgcsv-130") === "02");
  const today = "2026-10-12";
  const mk = (i, p, extra = {}) => ({ id: `tcgcsv-${i}`, name: `Mon${i} - ${i}/100`, num: `${i}/100`, kind: "single", rarity: "Special Illustration Rare", set: "SV: Test", setSlug: "sv-test", release: "2024-01-01", artist: i % 2 ? "A" : "B", printing: "Holofoil", printings: [], hist: [["2026-07-10", p], ["2026-10-12", p]], asOf: today, ...extra });
  const rows = [mk(1, 2, { name: "Mon1 - 1/100" }), ...Array.from({ length: 8 }, (_, i) => mk(i + 2, 20)), mk(20, 2000), mk(30, 0.5, { rarity: "Common" })];
  const pr = [{ setSlug: "sv-test", rarity: "Special Illustration Rare", tag: null, pct: 1.1, sourceUrl: "https://x", published: "2024-01-01" }];
  const list = buildRatings({ rows, today, pullRates: pr });
  t("no sourced pull rate, no verdict", buildRatings({ rows, today }).every((r) => r.verdict === null && r.reason === "no published pull rate for this set"));
  t("pull bands split at 1.25x gaps and 1.5x spans", (() => { const b = pullBands([1, 1.1, 1.3, 1.6, 3].map((p, i) => ({ setSlug: "s" + i, rarity: "R", pct: p }))); return b.get("s0|R|").band === 0 && b.get("s2|R|").band === 0 && b.get("s3|R|").band === 1 && b.get("s4|R|").band === 2; })());
  t("index keys never mix rarity or generation", (() => { const l = buildRatings({ rows: [...rows, mk(50, 20, { set: "ME01: Mega", setSlug: "me-x", release: "2025-09-26" })], today, pullRates: pr }); const a = l.find((r) => r.id === "tcgcsv-50"), b = l.find((r) => r.id === "tcgcsv-2"); return a.index !== b.index && /mega-evolution/.test(a.index) && /scarlet-and-violet/.test(b.index) && /special-illustration-rare/.test(a.index); })());
  const a = list.find((r) => r.id === "tcgcsv-1");
  t("cheap card is below peers", a.verdict === "Priced below similar cards" && a.peers.median === 20);
  t("price carries date and source", a.price.date === today && a.price.source === "TCGplayer market");
  t("10x outlier held for a check", list.find((r) => r.id === "tcgcsv-20").check === true && list.find((r) => r.id === "tcgcsv-20").verdict === null);
  t("common is not rated", !list.find((r) => r.id === "tcgcsv-30"));
  {
    // A chase card sits far above its rarity peers by design (151 Charizard ex 199/165 was held this way).
    const nights = (p, last) => Array.from({ length: 10 }, (_, i) => [`2026-10-${String(3 + i).padStart(2, "0")}`, i === 9 ? last : p]);
    const steady = mk(21, 2000, { hist: nights(1980, 2000) });
    const jump = mk(22, 2000, { hist: nights(200, 2000) });
    const cheap = mk(23, 0.5, { hist: nights(0.5, 0.5) });
    const l2 = buildRatings({ rows: [...rows, steady, jump, cheap], today, pullRates: pr });
    const s2 = l2.find((r) => r.id === "tcgcsv-21"), j2 = l2.find((r) => r.id === "tcgcsv-22");
    t("a chase card far above peers with steady nightly prices is not held", !!s2 && !s2.check && s2.peers.ratio > 10);
    t("a peer outlier with a one-night jump is still held", !!j2 && j2.check === true && j2.verdict === null);
    t("a steady price far below peers is still held", l2.find((r) => r.id === "tcgcsv-23")?.check === true);
    const art = [...Array.from({ length: 10 }, (_, i) => mk(60 + i, 30, { artist: "Z" })), ...Array.from({ length: 10 }, (_, i) => mk(80 + i, 20, { artist: "Y" }))];
    const facts = buildRatings({ rows: art, today, pullRates: pr }).flatMap((r) => Object.values(r.factors || {}).map((f) => f.fact));
    t("rating facts never say sell or sold", facts.length > 0 && facts.every((f) => !/\b(sell|sells|sold|selling)\b/i.test(f)) && facts.some((f) => /TCGplayer market price [0-9.]+x/.test(f)));
  }
  t("every factor is 0 to 1", list.every((r) => Object.values(r.factors).every((f) => f.v >= 0 && f.v <= 1)));
  const reads = ratingReads(list, { asOf: today });
  t("group read path", reads.some((r) => /^Priced below similar Special Illustration Rares: Mon1/.test(r.headline)));
  {
    // English Gold Trainers sit far below Gold Pokemon by type, not because one card is cheap.
    // Fake names and prices. Parcel Pass must not ship as priced below its Pokemon peers.
    const todayG = "2026-10-12";
    const gold = (i, price, name) => ({ id: `tcgcsv-${700 + i}`, name, num: `${i}/191`, kind: "single", rarity: "Hyper Rare", set: "SV: Fixture Set", setSlug: "sv-fix", release: "2024-11-08", printing: "Holofoil", printings: [], hist: [["2026-07-10", price], ["2026-10-12", price]], asOf: todayG });
    const trainers = [gold(1, 1.5, "Parcel Pass"), ...Array.from({ length: 6 }, (_, i) => gold(10 + i, 8, `Field Pass ${i}`))];
    const pokemon = [gold(2, 8, "Velvet Moth"), ...Array.from({ length: 6 }, (_, i) => gold(20 + i, 40, `Moss Beetle ${i}`))];
    const rowsG = [...trainers, ...pokemon];
    const variants = Object.fromEntries(rowsG.map((r) => [r.id, { tags: ["Gold"] }]));
    const roles = new Map([...trainers.map((r) => [r.id, "trainer"]), ...pokemon.map((r) => [r.id, "pokemon"])]);
    const prG = [{ setSlug: "sv-fix", rarity: "Hyper Rare", tag: "Gold", pct: 1.1, sourceUrl: "https://example.test/pull", published: "2024-01-01" }];
    const listG = buildRatings({ rows: rowsG, variants, roles, today: todayG, pullRates: prG });
    const trainer = listG.find((r) => r.name === "Parcel Pass");
    const poke = listG.find((r) => r.name === "Velvet Moth");
    const pools = peerPools(listG);
    const trainerPool = pools[Object.keys(pools).find((k) => k.startsWith(trainer.index + "~") && k.endsWith("~all"))] || [];
    const readsG = ratingReads(listG, { asOf: todayG });
    const below = readsG.filter((r) => r.id === "deep-rating-gold-below");
    t("a trainer peer index is not a pokemon index", !!trainer && !!poke && trainer.index !== poke.index && /~trainer$/.test(trainer.index) && /~pokemon$/.test(poke.index));
    t("trainer peers include no pokemon", trainerPool.some((x) => x[0] === trainer.id) && trainerPool.every((x) => !pokemon.some((p) => p.id === x[0])));
    t("an english gold trainer is not priced below", trainer.verdict !== "Priced below similar cards");
    t("no priced-below read names the trainer", !below.some((r) => /Parcel Pass|Field Pass/.test(r.headline + "\n" + r.lines.join("\n"))));
    t("a gold pokemon below gold pokemon peers still gets a below read", poke.verdict === "Priced below similar cards" && below.some((r) => /Priced below similar Gold Pokemon cards: Velvet Moth/.test(r.headline) && !/Parcel Pass|Field Pass/.test(r.headline)));
  }
  t("reads clean and carry no advice line", reads.every((r) => cleanCopy(r.headline) && r.lines.every(cleanCopy) && r.lines.every((l) => !/not advice/.test(l))));
  t("outlier never in a read", !reads.some((r) => /Mon20/.test(r.headline)));
  t("1st Edition below unlimited is held on that printing only", (() => { const w = { ...mk(40, 50, { rarity: "Holo Rare", set: "Jungle", setSlug: "jungle", release: "1999-06-16", printing: "1st Edition Holofoil", printings: [{ name: "1st Edition Holofoil", price: 50, asOf: today }, { name: "Unlimited Holofoil", price: 90, asOf: today }] }) }; const rows = buildRatings({ rows: [w], today }); const fe = rows.find((r) => r.firstEd); const un = rows.find((r) => !r.firstEd); return !!(fe && fe.check && un && !un.check); })());
  t("groups cover the brief", ["tagteam-alt", "tagteam", "swsh-alt", "tg", "wotc-holo", "gold-star", "shining", "prism", "radiant", "gold", "ex-era-ex"].every((k) => GROUPS.some((g) => g.key === k)));
  t("artist premium needs 8 cards", artistPremiums([{ artist: "X", price: 1, setSlug: "s", rarity: "r" }]).size === 0);
  t("SM tag team alt art gets its own tag", (await import("../lib/variant-tags.mjs")).variantTags({ name: "Latias & Latios GX (Alternate Full Art)", rarity: "Secret Rare", number: "170/181" }, { subtypes: ["TAG TEAM"] }).join() === "Tag Team (Alternate Art)");
  // Label audit: every rated row's group must match the card's own variant tag, rarity or era.
  try {
    const PUBD = join(ROOT, "research/assets/public");
    const tags = JSON.parse(await readFile(join(PUBD, "feed/card-variants.json"), "utf-8")).cards || {};
    const { readdir } = await import("node:fs/promises");
    const own = new Map();
    for (const f of (await readdir(join(PUBD, "buckets"))).filter((f) => f.endsWith(".json"))) for (const r of JSON.parse(await readFile(join(PUBD, "buckets", f), "utf-8"))) own.set(r.id, r);
    const rows = [];
    for (const f of (await readdir(join(PUBD, "feed/rating"))).filter((f) => /^\d\d\.json$/.test(f))) rows.push(...JSON.parse(await readFile(join(PUBD, "feed/rating", f), "utf-8")).rows);
    const bad = [];
    for (const r of rows) {
      const g = GROUPS.find((x) => x.key === r.group);
      const tg = tags[r.id]?.tags || [];
      const card = own.get(r.id) || {};
      if (!g) continue;
      if (g.tag && !tg.includes(g.tag)) bad.push(`${r.id} in ${g.key} lacks tag ${g.tag}`);
      if (g.rarity && card.rarity !== g.rarity) bad.push(`${r.id} in ${g.key} is ${card.rarity}`);
      if (tg.some((x) => /Tag Team/.test(x)) && !/^tagteam/.test(g.key)) bad.push(`${r.id} is a Tag Team labeled ${g.key}`);
      if (g.key === "swsh-alt" && !(card.release >= "2020-02" && card.release < "2023-03")) bad.push(`${r.id} alt art outside Sword & Shield`);
      if (/\b(IR|SIR|alt arts?)\b/.test(r.groupLabel + " " + r.groupOne)) bad.push(`${r.id} public label ${r.groupLabel}`);
    }
    t(`rating labels match each card's own tag or era (${bad.slice(0, 3).join("; ")})`, rows.length > 0 && bad.length === 0);
    const ir = JSON.parse(await readFile(join(PUBD, "feed/ir-cycle.json"), "utf-8")).rows || [];
    const irBad = ir.filter((r) => ((tags[r.id]?.tags || []).some((x) => /Tag Team/.test(x)) && r.kind !== "TTALT") || (r.kind === "TTALT" && !(tags[r.id]?.tags || []).includes("Tag Team (Alternate Art)")) || r.setListings);
    t(`watchlist rows: Tag Teams never labeled IR, SIR or Alternate Art, no sealed data (${irBad.slice(0, 3).map((r) => r.id).join()})`, irBad.length === 0);
  } catch (e) { t("label audit ran: " + e.message, false); }
  // Committed indexes: single rarity, 5+ members, dated changes, sourced pull rates.
  try {
    const { readdir } = await import("node:fs/promises");
    const D = join(ROOT, "research/assets/public/feed/rating/index");
    const bad = [];
    for (const f of await readdir(D)) {
      const d = JSON.parse(await readFile(join(D, f), "utf-8"));
      if (d.members.length < 5) bad.push(f + " under 5");
      if (new Set(d.members.map((m) => m[6])).size !== 1 || d.members[0][6] !== d.rarity) bad.push(f + " mixes rarity");
      if (!d.changes?.length || !d.changes.every((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.date))) bad.push(f + " no dated changes");
      if (d.kind === "similar" && !(d.pullRates.length && d.pullRates.every((p) => /^https:/.test(p.url) && /^\d{4}-/.test(p.published) && p.pct >= d.band.lo && p.pct <= d.band.hi))) bad.push(f + " unsourced band");
      if (!d.points.every((p) => p[3] >= 5)) bad.push(f + " point under 5 cards");
      if (/\b(IR|SIR|alt arts?)\b|\u2014/.test(d.name)) bad.push(f + " name");
    }
    t(`indexes: one rarity, 5+ cards, dated changes, sourced pull rates (${bad.slice(0, 3).join("; ")})`, bad.length === 0);
  } catch (e) { t("index audit ran: " + e.message, false); }
  // Committed file: ids verified, reads clean.
  try {
    const doc = JSON.parse(await readFile(join(ROOT, "research/assets/public/feed/card-rating.json"), "utf-8"));
    t("committed reads clean", (doc.reads || []).every((r) => cleanCopy(r.headline) && r.lines.every(cleanCopy)));
    t("no supply factor", !("supply" in RATING_WEIGHTS));
    t("no weights or band cutoffs are published", !("weights" in doc) && !("bands" in doc));
  } catch { t("committed file readable", false); }
  {
    const dir = await mkdtemp(join(tmpdir(), "rating-"));
    await writeFileT(join(dir, "00.json"), JSON.stringify({ rows: [{ id: "tcgcsv-2", check: true }, { id: "tcgcsv-3" }] }));
    const hold = { asOf: "2026-11-25", ids: { "tcgcsv-1": "vintage", "tcgcsv-2": "unverified", "tcgcsv-3": "unverified", "tcgcsv-4": "unverified" } };
    const modern = (id) => id !== "tcgcsv-4";
    const live = liveHoldDoc(hold, await loadCheckIds(dir), modern);
    t("a card the rating no longer flags is released from the hold", !live.doc.ids["tcgcsv-3"] && live.released.join() === "tcgcsv-3");
    t("a card the rating still flags stays held", live.doc.ids["tcgcsv-2"] === "unverified");
    t("a vintage hold is never released by the rating", live.doc.ids["tcgcsv-1"] === "vintage");
    t("an unverified card from a vintage or undated set stays held", live.doc.ids["tcgcsv-4"] === "unverified");
    const none = liveHoldDoc(hold, await loadCheckIds(join(dir, "missing")), modern);
    t("no rating files means nothing is released", none.released.length === 0 && Object.keys(none.doc.ids).length === 4);
    await rmT(dir, { recursive: true, force: true });
    const bundle = await readFile(join(dirname(fileURLToPath(import.meta.url)), "../build-public-bundle.mjs"), "utf8");
    t("set pages read the live hold, not the frozen file", /liveHoldDoc\(holdDoc, await loadCheckIds\(.*modernIds\.has/.test(bundle));
  }
  // Live sweep Nov 25: the nightly built set pages before the rating, so a card
  // tonight's rating cleared stayed held until the next night.
  {
    const { releaseAfterRating } = await import("../lib/price-hold-live.mjs");
    const pub = await mkdtemp(join(tmpdir(), "hold-after-"));
    const { mkdir: mkdirT } = await import("node:fs/promises");
    await mkdirT(join(pub, "feed/rating"), { recursive: true });
    await mkdirT(join(pub, "sets"), { recursive: true });
    await writeFileT(join(pub, "feed/rating/00.json"), JSON.stringify({ rows: [{ id: "tcgcsv-12", check: true }, { id: "tcgcsv-11" }] }));
    await writeFileT(join(pub, "sets.json"), JSON.stringify({ sets: [{ slug: "new-set", release: "2025-03-28" }, { slug: "old-set", release: "1999-01-09" }] }));
    await writeFileT(join(pub, "sets/new-set.json"), JSON.stringify({ release: "2025-03-28", items: [{ id: "tcgcsv-11", kind: "single" }, { id: "tcgcsv-12", kind: "single" }] }));
    await writeFileT(join(pub, "sets/old-set.json"), JSON.stringify({ release: "1999-01-09", items: [{ id: "tcgcsv-13", kind: "single" }] }));
    await writeFileT(join(pub, "price-hold.json"), JSON.stringify({ asOf: "2026-11-25", ids: { "tcgcsv-11": "unverified", "tcgcsv-12": "unverified", "tcgcsv-13": "unverified" } }));
    const vintage = (rel) => rel < "2003-01-01";
    const released = await releaseAfterRating(pub, vintage);
    const after = JSON.parse(await readFile(join(pub, "price-hold.json"), "utf8"));
    t("tonight's rating releases a cleared card the same night", released.join() === "tcgcsv-11" && !after.ids["tcgcsv-11"]);
    t("tonight's rating keeps a flagged card and a vintage set card held", after.ids["tcgcsv-12"] === "unverified" && after.ids["tcgcsv-13"] === "unverified");
    await rmT(join(pub, "feed/rating"), { recursive: true, force: true });
    t("no rating files after the rating step releases nothing", (await releaseAfterRating(pub, vintage)).length === 0);
    await rmT(pub, { recursive: true, force: true });
    const wf = await readFile(join(dirname(fileURLToPath(import.meta.url)), "../../.github/workflows/update-sealed-prices.yml"), "utf8");
    const at = (s) => wf.indexOf(s);
    t("the nightly releases holds after the rating and rebuilds set pages before the commit", at("run: node scripts/write-feature-data.mjs") > 0 && at("node scripts/release-holds-after-rating.mjs") > at("run: node scripts/write-feature-data.mjs") && at("steps.holdsafter.outputs.released != '0'") > at("node scripts/release-holds-after-rating.mjs") && at("- name: Commit the rebuilt feed") > at("steps.holdsafter.outputs.released != '0'"));
  }
  return fail;
}
