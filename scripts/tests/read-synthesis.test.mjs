// Synthesized item reads. Fixture limits only. The live limits stay in the private repo.
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { leadWindowPrices, attachWindowPrices, findings, validSynth, loadContext, synthesizeReads, openingKey, isItemRead, capHeadline, HEADLINE_MAX, splitReceipts, SYNTH_FILE, compose, findingDir, retargetMarketSpan, weekSamples, itemOf, sameHomeSet, isFoldedSection, isAttachedSealed, setFacts } from "../lib/read-synthesis.mjs";

import { hasBannedWord } from "../lib/copy-rules.mjs";
import { dayNum, addDays } from "../lib/history-reads.mjs";

let fail = 0;
const t = (name, ok) => { if (ok) console.log("  ok  " + name); else { fail += 1; console.error("  FAIL " + name); } };
const CFG = validSynth(JSON.parse(readFileSync(new URL("./fixtures/read-synthesis-limits.json", import.meta.url), "utf8")));
console.log("read synthesis");
t("fixture limits load", CFG != null && JSON.parse(readFileSync(new URL("./fixtures/read-synthesis-limits.json", import.meta.url), "utf8")).fake === true);
t("the signal floor is a count", Number.isInteger(CFG.minSignals) && CFG.minSignals >= 1);
t("missing limits do not load", validSynth({}) === null && validSynth({ ...CFG, weights: {} }) === null);

// A 12 week streak and a 90 day line that does not use those dates. The 90 day line drops.
{
  const from = "2026-08-20";
  const to = "2026-11-13";
  const span = dayNum(to) - dayNum(from);
  const pct = Math.round((Math.abs(20 - 40) / 40) * 1000) / 10;
  const lead = {
    tag: "streak", type: "streakdown", window: span, score: 12,
    nums: { st: { n: 12, dir: -1, from: [from, 40], to: [to, 20] } },
    text: "Lower for 12 weeks running: Sample Card moved from $40 on Aug 20 to $20 on Nov 13.",
    short: "It has closed lower 12 weeks running, from $40 on Aug 20.",
  };
  const otherWindow = {
    tag: "trend", type: "trend90down", window: 90, score: 5,
    nums: { lead: { days: 90, asked: 90, from: ["2026-08-15", 50], to: [to, 20], pct: -60 } },
    text: "Down 60% in the last 90 days: Sample Card went from $50 on Aug 15 to $20 on Nov 13.",
    short: "Down 60% over 90 days, to $20 on Nov 13.",
  };
  const sameWindow = {
    tag: "trend", type: "trendspandown", window: span, score: 4,
    nums: { lead: { days: span, asked: span, from: [from, 40], to: [to, 20], pct: -pct } },
    text: `Down ${pct}% in ${span} days: Sample Card went from $40 on Aug 20 to $20 on Nov 13.`,
    short: `Down ${pct}% over ${span} days, to $20 on Nov 13.`,
  };
  const peak = {
    tag: "range", type: "drawdown", score: 2,
    nums: { hi: ["2025-03-27", 80], now: [to, 20] },
    text: "Still 75% under its peak of $80 on Mar 27, 2025: Sample Card is at $20 on Nov 13.",
    short: "It is still 75% under its peak of $80 on Mar 27, 2025.",
  };
  const peers = {
    tag: "peers", type: "peersAhead", score: 6,
    text: "Ahead of its set on the same dates: Sample Card from Aug 20 to Nov 13 against a +1.0% median.",
    short: "That beats its set on the same dates, Aug 20 to Nov 13.",
  };
  const item = { title: "Sample Card", kind: "backto" };
  const dropped = compose(item, [lead, otherWindow, peak, peers], CFG);
  t("a 90 day line drops when the dates differ", span !== 90 && pct === 50 && dropped && dropped.text.includes("$40") && dropped.text.includes("$20") && dropped.text.includes("Aug 20") && !/90 days/.test(dropped.text) && !/60%/.test(dropped.text) && !dropped.pick.some((f) => f.tag === "trend" && f.window === 90));
  const kept = compose(item, [lead, sameWindow, peak], CFG);
  t("a supporting line with the same window and dates stays", kept && kept.text.includes(`Down ${pct}% over ${span} days`) && kept.pick.some((f) => f.tag === "trend"));
}

{
  const item = { pts: [["2026-11-07", 10], ["2026-11-14", 10]], title: "Sample Card", asOf: "2026-11-14", set: "Sample Set", setSlug: "sample-set", release: "2023-08-11" };
  const ctx = { rotation: new Map([["sample-set", { status: "Rotated April 10, 2026" }]]), peers: new Map(), listings: new Map(), asks: new Map(), setValue: new Map(), market: null };
  const row = findings(item, ctx, CFG).find((f) => f.tag === "set");
  t("a set line capitalizes the rotation month", row && row.short.includes("rotated April 10, 2026") && !/april/.test(row.short));
}

// A synthesized price read carries its start and end price as fields, so the page can label a start price row.
t("the lead window start and end price become fields", (() => { const w = leadWindowPrices({ nums: { lead: { from: ["2025-12-04", 449.54], to: ["2026-12-02", 3010.39] } } }); return w && w.fromPrice === 449.54 && w.toPrice === 3010.39; })());
t("a high and now pair is not a window, so no start price field", leadWindowPrices({ nums: { hi: ["2026-10-01", 80], now: ["2026-11-01", 20] } }) === null);
t("a zero price is not a start price", leadWindowPrices({ nums: { lead: { from: ["2025-12-04", 0], to: ["2026-12-02", 3] } } }) === null);
{
  const kept = { id: "high-tcgcsv-86916", board: "hist", readKind: "high", kind: "high", startDate: "2025-12-04", endDate: "2026-12-02", asOf: "2026-12-02", headline: "Up 570% in 363 days: Sample went from $449.54 on Dec 4, 2025 to $3,010.39 on Dec 2." };
  const lead = { nums: { lead: { days: 363, from: ["2025-12-04", 449.54], to: ["2026-12-02", 3010.39], pct: 569.6600969880321 } } };
  const stamped = attachWindowPrices(kept, lead);
  t("a kept high read still carries the lead window prices", stamped.fromPrice === 449.54 && stamped.toPrice === 3010.39 && stamped.changePct === 569.7);
  t("a lead for a different window is not copied onto the read", attachWindowPrices({ ...kept, startDate: "2024-02-08" }, lead).fromPrice == null);
}

t("a short headline stays whole", capHeadline("Up 4% over 7 days.") === "Up 4% over 7 days.");
const longLead = "Up 214% on the year: Lugia went from $9.85 on Oct 30, 2025 to $30.90 on Oct 29.";
const longMore = `${longLead} It is up 24% over 7 days, up 33% over 30 days and up 39% over 90 days. That beats its set over 30 days, and the wider market too. That is its highest price on file, back to Feb 8, 2024, above the earlier peak.`;
const capped = capHeadline(`${longMore} ${"word ".repeat(80)}`);
t("a long headline stays at or under 300 characters", capped.length <= HEADLINE_MAX && capped.length > 40);
t("a long headline ends on a sentence when one fits", capped.endsWith(".") && capped.startsWith("Up 214%"));
const oneLong = `Word ${"alpha ".repeat(80)}end.`;
const cut = capHeadline(oneLong);
t("a single long sentence ends on a word", cut.length <= HEADLINE_MAX && !cut.endsWith("alph") && cut.split(" ").every((w) => w.length > 0));

const asOf = "2026-10-23";
const root = await mkdtemp(join(tmpdir(), "synth-"));
const pub = join(root, "research/assets/public");
await mkdir(join(pub, "hist-long"), { recursive: true });
await mkdir(join(pub, "buckets"), { recursive: true });
await mkdir(join(pub, "set-value"), { recursive: true });
await mkdir(join(root, "data"), { recursive: true });
// Twelve singles in one set with different shapes, plus one sealed product.
const T = dayNum("2026-10-23") - dayNum("2024-02-08");
const stair = (t, base) => base + (t > T - 84 ? (t - (T - 84)) * 0.5 : 0);
const shapes = [
  (t) => stair(t, 10 * (1 + t / 300)),
  (t) => stair(t, 80 * Math.exp(-t / 600)),
  (t) => stair(t, (t < 400 ? 20 + t * 0.1 : Math.max(8, 60 - (t - 400) * 0.06))),
  (t) => stair(t, (t < T - 45 ? 30 : 30 + (t - (T - 45)) * 0.4)),
];
const long = {}; const bucket = []; const reads = [];
const start = dayNum("2024-02-08");
const end = dayNum(asOf);
for (let k = 0; k < 12; k += 1) {
  const id = `tcgcsv-${1000 + k}`;
  const f = shapes[k % shapes.length];
  const priceAt = (d) => Math.round(f(d - start) * (1 + k / 10) * 100) / 100;
  const pts = [];
  for (let d = start; d <= end; d += 1) pts.push([d, priceAt(d)]);
  const cut = dayNum("2026-09-15");
  const lp = pts.filter((p) => p[0] <= cut);
  long[id] = lp.map((p) => `${p[0]}:${p[1]}`).join(",");
  const night = [];
  for (let d = cut + 1; d <= end; d += 1) night.push([new Date(d * 864e5).toISOString().slice(0, 10), priceAt(d)]);
  bucket.push({ id, name: `Card ${k}`, num: `${k + 1}/100`, kind: "single", set: "Test Set", setSlug: "test-set", release: "2023-03-31", rarity: "Illustration Rare", printing: "Holofoil", hist: night });
  reads.push({ id: `year-${id}`, sku: id, readKind: "year", kind: "year", board: "hist", family: "price", name: `Card ${k}`, set: "Test Set", asOf, headline: `One year on: Card ${k}, up.`, receipt: { startDate: addDays(asOf, -365) } });
}
const sealedNight = []; for (let d = dayNum("2026-09-26"); d <= end; d += 1) sealedNight.push([new Date(d * 864e5).toISOString().slice(0, 10), Math.round((100 + (d - dayNum("2026-09-26")) * 1.5) * 100) / 100]);
bucket.push({ id: "tcgcsv-9000", name: "Test Set Elite Trainer Box", kind: "sealed", set: "Test Set", setSlug: "test-set", hist: sealedNight });
reads.push({ id: "sealed-tcgcsv-9000", sku: "tcgcsv-9000", readKind: "sealed", kind: "sealed", name: "Test Set Elite Trainer Box", asOf, headline: "Test Set Elite Trainer Box moved." });
reads.push({ id: "set-x", readKind: "rotation", kind: "rotation", name: "Rotation", asOf, headline: "Rotation watch: Test Set." });
await writeFile(join(pub, "hist-long/00.json"), JSON.stringify({ rows: long }));
await writeFile(join(pub, "buckets/00.json"), JSON.stringify(bucket));
await writeFile(join(pub, "sets.json"), JSON.stringify({ sets: [{ slug: "test-set", name: "Test Set", release: "2023-03-31" }] }));
await writeFile(join(pub, "set-value/test-set.json"), JSON.stringify({ master: { total: 512.5, priced: 12 } }));
await writeFile(join(pub, "rotation-status.json"), JSON.stringify({ sets: [{ slug: "test-set", status: "Standard" }] }));
await writeFile(join(pub, "listings-counted.json"), JSON.stringify({ products: [
  { id: "test-etb", listingsCounted: { n: 30, date: asOf, prev: { n: 50, date: "2026-10-19" } } },
  ...Array.from({ length: 12 }, (_, k) => ({ id: `card-${k}`, listingsCounted: { n: 48, date: asOf, prev: { n: 30, date: "2026-10-16" } } })),
] }));
await writeFile(join(root, "data/sealed-prices.json"), JSON.stringify({ updatedAt: `${asOf}T10:00:00Z`, products: [
  { id: "test-etb", tcgPlayerId: "9000", ebayMedianAsk: 260, ebayMedianCount: 40 },
  ...Array.from({ length: 12 }, (_, k) => ({ id: `card-${k}`, tcgPlayerId: String(1000 + k) })),
] }));

const ctx = await loadContext(root, asOf, CFG);
const { reads: out, report } = synthesizeReads(reads, ctx, CFG);
const items = out.filter(isItemRead);
const done = items.filter((r) => r.synth);
t("every item read with data is rewritten", report.rewritten === items.length && done.length === items.length);
t("reads that are not about one item keep their copy", out.find((r) => r.id === "set-x").headline === "Rotation watch: Test Set.");

const open = new Map();
for (const r of done) { const k = openingKey(r.headline, [r.receipt.synth.title]); open.set(k, (open.get(k) || 0) + 1); }
const capN = Math.max(1, Math.floor(CFG.maxOpeningShare * items.length));
t("no single opening goes over the share cap", [...open.values()].every((n) => n <= capN));
t("the old one year opening is gone", done.every((r) => !r.headline.startsWith("One year on")));
t("a rewritten read meets the signal minimum", done.every((r) => new Set(r.receipt.synth.signals).size >= CFG.minSignals));
t("2 to 3 sentences, or one when two would pass 300 characters", done.every((r) => { const n = r.headline.split(/(?<=[.])\s(?=[A-Z])/).length; return r.headline.length <= 300 && n >= 1 && n <= 3; }));
t("no advice, dashes, sold or sales", done.every((r) => !hasBannedWord(r.headline) && !/[\u2014\u2013]/.test(r.headline) && !/\b(sold|sales)\b/i.test(r.headline)));
const etb = done.find((r) => r.sku === "tcgcsv-9000");
t("sealed never gets a condition label", etb && !/\b(NM|Near Mint)\b/.test(etb.headline));
t("sealed read says listings counted or eBay asks from the files", etb && (/Listings counted|listings counted/.test(etb.headline) || /eBay asks/.test(etb.headline)));

// Every "$X on <date>" in the copy is a real point in that item's series, the ask, or set value.
const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
let checked = 0; let bad = [];
for (const r of done) {
  const pts = ctx.series.get(r.sku);
  const ok = new Set(pts.map((p) => `${p[0]}|${p[1].toFixed(2)}`));
  for (const m of r.headline.matchAll(/\$([\d,]+\.\d{2}) on (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})(?:, (\d{4}))?/g)) {
    const iso = `${m[4] || asOf.slice(0, 4)}-${String(MON[m[2]]).padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    checked += 1;
    if (!ok.has(`${iso}|${Number(m[1].replace(/,/g, "")).toFixed(2)}`)) bad.push(`${r.id} ${m[0]}`);
  }
  const money = [...r.headline.matchAll(/\$([\d,]+\.\d{2})/g)].map((m) => Number(m[1].replace(/,/g, "")));
  const known = new Set([...pts.map((p) => p[1].toFixed(2)), "260.00", "512.50", CFG.peerMinPrice.toFixed(2)]);
  for (const v of money) if (!known.has(v.toFixed(2))) bad.push(`${r.id} $${v}`);
}
t(`dated prices match the source files (${checked} checked)`, checked > 0 && bad.length === 0);
if (bad.length) console.error(bad.slice(0, 5));
// why dollars must match the lead finding window (not a leftover board proof)
{
  let whyBad = [];
  for (const r of done) {
    const lead = (r.receipt?.synth?.facts || [])[0];
    const nums = lead?.nums || {};
    let pair = null;
    if (nums.st?.from && nums.st?.to) pair = [nums.st.from[1], nums.st.to[1]];
    else if (nums.lead?.from && nums.lead?.to) pair = [nums.lead.from[1], nums.lead.to[1]];
    if (!pair) continue;
    const m = String(r.why || "").match(/^(Up|Down) \$([\d,.]+) on those two dates\.$/);
    if (!m) { whyBad.push(r.id + " missing why"); continue; }
    const claimed = Number(m[2].replace(/,/g, ""));
    const actual = Math.abs(Number(pair[1]) - Number(pair[0]));
    if (Math.abs(actual - claimed) > 0.051) whyBad.push(`${r.id} why $${claimed} vs lead $${actual.toFixed(2)}`);
  }
  t("synth why dollars match the lead window", whyBad.length === 0);
  if (whyBad.length) console.error(whyBad.slice(0, 5));
}
await rm(root, { recursive: true, force: true });

// Wording: "in line" only for a small set gap, and a one day spike is not a peak.
{
  const W = CFG;
  const day = (n) => addDays("2026-10-23", -n);
  const series = (fn) => { const pts = []; for (let n = 600; n >= 0; n -= 1) pts.push([day(n), fn(n)]); return pts; };
  const item = (pts) => ({ id: "x", pts, title: "Test Card", asOf: "2026-10-23", set: "Test Set", setSlug: "ts" });
  const ctx = { peers: new Map([["ts", { n: 40, median: -1.6 }]]), market: { n: 9000, median: 0.4 } };
  const shorts = (pts) => findings(item(pts), ctx, W).map((f) => f.short || "").join(" ");
  // 30 day move from 100 to 83.4 is about 16.6 percent. Against a -1.6 median that is a 15 point gap.
  const wide = series((n) => (n >= 30 ? 100 : 83.4));
  const wideShort = shorts(wide);
  t("a 15 point set gap is not called in line", !/in line/.test(wideShort) && /trailing a -1\.6% median/.test(wideShort));
  const down4 = wide;
  // 100 to 94.4 is about 5.6 percent, a 4 point gap, inside the inline max.
  const small = series((n) => (n >= 30 ? 100 : 94.4));
  t("a small set gap is still in line", /in line with a -1\.6% median/.test(shorts(small)));
  const spiky = series((n) => (n === 200 ? 80 : n > 30 ? 6 : 5.5));
  const fs = findings(item(spiky), ctx, W);
  t("a one day spike is not used as the peak", !fs.some((f) => /\$80\.00/.test((f.text || "") + (f.short || ""))));
  const real = series((n) => (n > 150 && n < 220 ? 80 : n > 30 ? 6 : 5.5));
  t("a peak that held for weeks still counts", findings(item(real), ctx, W).some((f) => f.type === "drawdown" && /\$80\.00/.test(f.text)));
  const launch = series((n) => (n === 400 ? 80 : n > 30 ? 6 : 5.5));
  t("a launch day price far above the next point is not the peak", !findings(item(launch), ctx, W).some((f) => /\$80\.00/.test((f.text || "") + (f.short || ""))));
  // Launch weeks: prices in the first weeks after release are not the peak.
  const L = { ...W, launchSkipDays: 60 };
  const rel = day(390);
  const hype = series((n) => (n > 580 ? 30 : n > 200 ? 12 : 1));
  const relItem = { ...item(hype), release: rel };
  t("a launch week price is not used as the peak", !findings(relItem, ctx, L).some((f) => /\$30\.00/.test((f.text || "") + (f.short || ""))));
  t("the peak comes from after the launch weeks", findings(relItem, ctx, L).some((f) => f.type === "drawdown" && /\$12\.00/.test(f.text)));
  t("pre release prices are not the peak either", !findings({ ...relItem, release: day(385) }, ctx, L).some((f) => /\$30\.00/.test((f.text || "") + (f.short || ""))));
  t("without a release date the launch limit changes nothing", findings(item(hype), ctx, L).some((f) => f.type === "drawdown" && /\$30\.00/.test(f.text)));
  t("without the launch limit nothing changes", findings(relItem, ctx, W).some((f) => f.type === "drawdown" && /\$30\.00/.test(f.text)));
  const young = series((n) => (n > 580 ? 30 : n > 30 ? 6 : 1));
  t("no peak is claimed when every earlier point is in the launch weeks", !findings({ ...item(young), release: day(395) }, ctx, { ...L, launchSkipDays: 500 }).some((f) => ["high", "nearHigh", "drawdown"].includes(f.type)));
  t("without the private limits nothing changes", /in line/.test(findings(item(down4), ctx, { ...CFG, peerInlineMaxPts: undefined, spikeRatio: undefined }).map((f) => f.short || "").join(" ")));
}

{
  const raw = JSON.parse(readFileSync(new URL("./fixtures/read-synthesis-limits.json", import.meta.url), "utf8"));
  delete raw.streakWeekUsd;
  t("a missing week floor does not load", validSynth(raw) === null);
  const noDrop = JSON.parse(readFileSync(new URL("./fixtures/read-synthesis-limits.json", import.meta.url), "utf8"));
  delete noDrop.weights.drop;
  t("a missing drop weight does not load", validSynth(noDrop) === null);
  const weekCfg = validSynth({ ...raw, streakWeekUsd: 1.5, streakMinWeeks: 8 });
  const asOf = "2026-11-12";
  const weekly = (newestFirst) => newestFirst.map((price, i) => [addDays(asOf, -7 * i), price]).reverse();
  const itemOf = (pts) => ({ pts, title: "Sample Card", asOf });
  const flatFs = findings(itemOf(weekly([10, 10.4, 16, 16, 16, 16, 16, 16, 16])), {}, weekCfg);
  t("flat then one drop is not a streak", !flatFs.some((f) => f.tag === "streak" || /weeks running/.test(`${f.text || ""} ${f.short || ""}`)));
  t("a move that is not the latest week is not one week", !flatFs.some((f) => f.tag === "drop" || /in one week/.test(`${f.text || ""} ${f.short || ""}`)));
  const stepAsOf = "2026-11-05";
  const stepPts = [40, 50, 50, 50, 50, 50, 50, 50].map((price, i) => [addDays(stepAsOf, -7 * i), price]).reverse();
  const stepFs = findings({ pts: stepPts, title: "Sample Card", asOf: stepAsOf }, {}, weekCfg);
  const drop = stepFs.find((f) => f.type === "dropdown");
  t("flat then one drop names the size and the date", drop?.text === "Down 20% in one week: Sample Card went from $50.00 on Oct 29 to $40.00 on Nov 5.", drop?.text || "");
  t("the one drop sentence has no banned word", !!drop && !hasBannedWord(drop.text) && !/[\u2014\u2013]/.test(drop.text));
  t("the one week score is the drop weight", drop?.score === weekCfg.weights.drop);
  const eight = findings(itemOf(weekly([20, 22, 24, 26, 28, 30, 32, 34, 36])), {}, weekCfg);
  const streak = eight.find((f) => f.type === "streakdown");
  t("eight real lower weeks are still a streak", /Lower for 8 weeks running/.test(streak?.text || ""), streak?.text || "");
}

// Receipts: the full facts move to the side file, reads.json keeps a short pointer.
{
  const big = { id: "r1", sku: "tcgcsv-1", headline: "x", receipt: { from: 1, synth: { lead: "high", title: "T", signals: ["range", "trend"], now: ["2026-10-23", 5], facts: [{ tag: "range", type: "high", nums: { hi: ["2026-01-01", 4], now: ["2026-10-23", 5] } }], sources: ["a", "b"] } } };
  const plain = { id: "r2", sku: "tcgcsv-2", headline: "y", receipt: { from: 2 } };
  const { reads, side } = splitReceipts([big, plain], "2026-10-23");
  t("the full receipt is kept in the side file by read id", JSON.stringify(side.receipts.r1) === JSON.stringify(big.receipt.synth) && side.asOf === "2026-10-23" && !side.receipts.r2);
  t("reads.json keeps lead, title, signals and the closing point", reads[0].receipt.synth.lead === "high" && reads[0].receipt.synth.title === "T" && reads[0].receipt.synth.signals.length === 2 && reads[0].receipt.synth.now[1] === 5 && reads[0].receipt.synth.facts === SYNTH_FILE && reads[0].receipt.from === 1);
  t("reads without a synthesized receipt are untouched", reads[1] === plain);
  t("the pointer is smaller than the full receipt", JSON.stringify(reads[0]).length < JSON.stringify(big).length);
}

{
  const start = "2026-10-13";
  const end = "2026-11-12";
  const cases = JSON.parse(readFileSync(new URL("./fixtures/read-synthesis-sources.json", import.meta.url), "utf8"));
  for (const [id, source, want] of cases) {
    t(`${id} source keeps every clause`, retargetMarketSpan(source, start, end) === want);
  }
  const gain = compose(
    { title: "Card", kind: "single" },
    [
      { tag: "drop", type: "dropdown", score: 50, window: 7, text: "Down 20% in one week: Card went from $10 on Nov 5 to $8 on Nov 12.", short: "Down 20% in one week." },
      { tag: "trend", type: "trend30up", score: 8, window: 30, text: "Up 40% over 30 days: Card went from $5 on Oct 13 to $8 on Nov 12.", short: "Up 40% over 30 days." },
    ],
    { maxOpeningShare: 0.5, minSignals: 1, weights: { kind: 1 } },
    null,
  );
  t("a one-week drop does not lead a gain read", gain && gain.lead.tag === "trend" && gain.lead.type === "trend30up");
  t("a drop finding has a direction", findingDir({ tag: "drop", type: "dropdown" }) === -1 && findingDir({ tag: "drop", type: "dropup" }) === 1);
}

{
  // weekSamples gap tests: 1, 8, 10 days
  const asOf = "2026-11-16";
  function pts(gaps) {
    const out = [[asOf, 10]];
    let d = asOf;
    for (const g of gaps) {
      d = addDays(d, -g);
      out.push([d, 9]);
    }
    return out.reverse();
  }
  t("gap of 1 day is rejected for weeks[1]", weekSamples(pts([1]), asOf).length < 2);
  t("gap of 8 days is accepted", weekSamples(pts([8]), asOf).length >= 2);
  t("gap of 10 days is rejected", weekSamples(pts([10]), asOf).length < 2);
  t("weeks[0] is the latest point", weekSamples(pts([7]), asOf)[0][0] === asOf);
}

{
  const asOf = "2026-10-23";
  const pts = [["2026-10-16", 20], ["2026-10-23", 22]];
  const setCtx = {
    peers: new Map(),
    rotation: new Map([["parent-set", { status: "Standard" }]]),
    setValue: new Map([["parent-set", { total: 800, priced: 40 }]]),
    listings: new Map(),
    asks: new Map(),
  };
  const folded = {
    pts, title: "Greninja BREAK (30th Celebration Classic Collection) 41/122", asOf,
    set: "ME: 30th Celebration", ownSet: "ME: 30th Celebration Classic Collection",
    setSlug: "parent-set", groupId: 222, homeGroupId: 111, release: "2020-01-02",
  };
  const foldedLine = findings(folded, setCtx, CFG).find((f) => f.tag === "set");
  const foldedText = `${foldedLine?.short || ""} ${foldedLine?.text || ""}`;
  t("a different set id does not use the parent set figures", !sameHomeSet(folded) && !/800|40 priced|came out|Standard/.test(foldedText));
  const own = { ...folded, set: "ME: 30th Celebration", ownSet: "ME: 30th Celebration", groupId: 111, homeGroupId: 111 };
  const ownLine = findings(own, setCtx, CFG).find((f) => f.tag === "set");
  t("the same set id keeps that set's figures", sameHomeSet(own) && /has 40 priced cards that add up to \$800\.00/.test(ownLine?.short || "") && /came out/.test(ownLine?.short || "") && !/(^|[.!?]\s+|,\s+)its\b/.test(ownLine?.short || ""));
  const series = new Map([["tcgcsv-22", pts]]);
  const rows = new Map([["tcgcsv-22", { id: "tcgcsv-22", name: "Greninja BREAK", num: "41/122", kind: "single", set: "ME: 30th Celebration", ownSet: "ME: 30th Celebration Classic Collection", setSlug: "parent-set", groupId: 222, homeGroupId: 111, release: "2020-01-02" }]]);
  const built = itemOf({ sku: "tcgcsv-22", readKind: "year", asOf, headline: "One year on." }, { series, rows, setRel: new Map([["parent-set", "2020-01-02"]]) });

  t("the title uses the card's own set, not the parent", built && built.title.includes("Classic Collection") && built.setSlug === "" && built.release === "2020-01-02");
}


{
  const asOf = "2026-10-23";
  const pts = [["2026-09-01", 30], ["2026-10-23", 12]];
  const folded = { id: "tcgcsv-22", pts, title: "Folded Card", asOf, set: "Parent Set", ownSet: "Parent Set Section", setSlug: "parent-set", groupId: 24837, homeGroupId: 24722, release: "2020-01-02" };
  const L = { ...CFG, launchSkipDays: 60 };
  t("a fake folded card keeps the launch-peak skip", isFoldedSection(folded) && folded.release && !findings(folded, {}, L).some((f) => f.type === "drawdown" && /\$30\.00/.test(f.text || "")));
  const attached = { id: "tcgcsv-719650", pts, title: "Attached Tin", asOf, set: "Parent Set", ownSet: "Parent Set", setSlug: "parent-set", groupId: 24541, homeGroupId: 24541, release: "2020-01-02", sealed: true };
  const attachedCtx = { rotation: new Map([["parent-set", { status: "Standard" }]]), setValue: new Map([["parent-set", { total: 800, priced: 40 }]]) };
  const attachedLine = findings(attached, attachedCtx, CFG).find((f) => f.tag === "set");
  t("a fake attached sealed item keeps its parent set line", isAttachedSealed(attached) && /has 40 priced cards that add up to \$800\.00/.test(attachedLine?.short || "") && /Standard/.test(attachedLine?.short || "") && !/(^|[.!?]\s+|,\s+)its\b/.test(attachedLine?.short || ""));
}

{
  const asOf = "2026-11-18";
  const yearAgo = "2025-11-18";
  const weekBefore = "2026-11-11";
  // The year-ago point stays on file. A later week clears the fixture floors, so the rewrite has to use the current point.
  const pts = [[yearAgo, 74.66], [weekBefore, 70], [asOf, 85.17]];
  const series = new Map([["tcgcsv-9", pts]]);
  const rows = new Map([["tcgcsv-9", { id: "tcgcsv-9", name: "Sample Card", kind: "single", set: "Sample Set", setSlug: "sample", release: "2020-01-02" }]]);
  const ctx = {
    series, rows, setRel: new Map(), peers: new Map(), rotation: new Map(), setValue: new Map(), asks: new Map(),
    listings: new Map([["tcgcsv-9", { n: 48, date: asOf, prev: { n: 30, date: weekBefore } }]]),
  };
  const old = { id: "span-sample", sku: "tcgcsv-9", readKind: "season", kind: "season", asOf, headline: "Old line.", price: 74.66, startDate: yearAgo, endDate: yearAgo, source: `TCGplayer market, ${yearAgo} to ${yearAgo}` };
  const { reads } = synthesizeReads([old], ctx, CFG);
  const out = reads[0];
  t("a year-old price is never used as the current price", out.price === 85.17 && out.price !== 74.66 && !String(out.source || "").includes(yearAgo) && String(out.headline || "").includes("$85.17"));

}

if (fail) { console.error(`read synthesis: ${fail} failed`); process.exitCode = 1; }
