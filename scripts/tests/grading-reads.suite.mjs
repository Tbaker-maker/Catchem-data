// Grading reads: the fifth kind. Fixture market-depth files only; the real
// published files are not read here. Every figure in the fixtures is made
// up, and the suite checks the shape of the read, never a real price.
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectGradingReads, gradingRowFor, PSA_VALUE_FEE } from "../lib/grading-reads.mjs";
import { publicBoardKindOk } from "../lib/read-quality.mjs";
import { viewOf, productIdOf } from "../lib/read-views.mjs";
import { readTypeOf } from "../lib/read-type.mjs";
import { gradingEligible, nonPriceEligible, validEligibility } from "../lib/feed-eligible.mjs";
import { gateReads, datedSoldOnRead } from "../lib/publish-gate.mjs";
import { flagLine } from "../lib/copy-rules.mjs";

const AS_OF = "2026-12-09";
const DEPTH_AS_OF = "2026-12-09";

const FULL = {
  sold: { n: 20, read: 20, median: 145, p25: 139.99, p75: 160.88, first: "2026-10-30", last: "2026-12-07", dropped: 0, days: 90, currency: "USD", truncated: true },
  graded: [
    { label: "PSA 10", n: 12, median: 360, last: "2026-12-05" },
    { label: "PSA 9", n: 5, median: 160.89, last: "2026-12-07" },
    { label: "CGC 10", n: 4, median: 300, last: "2026-12-01" },
  ],
  pop: { variant: "Holofoil", variants: 1, total: 16614, gems: 8352, gemRate: 50.27, graders: {}, asOf: "2026-11-29", changed: null },
};

const item = (id, extra = {}) => ({
  id, name: `Card ${id}`, set: "Fixture Set", setSlug: "fixture-set", kind: "single",
  href: `/c/${id}`, image: "https://catchemtcg.com/og.png", ...extra,
});

export async function run() {
  let fail = 0;
  const t = (name, ok) => {
    if (ok) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}`); }
  };

  // The happy path: every figure on file, every date inside its window.
  const row = gradingRowFor(item("tcgcsv-1"), FULL, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF });
  t("a complete card gets a grading read", !!row);
  t("kind and readKind are grading, board is v3", row?.kind === "grading" && row?.readKind === "grading" && row?.board === "v3");
  t("the numbers box carries raw, PSA 9 and PSA 10", row?.grading?.raw === 145 && row?.grading?.psa9 === 160.89 && row?.grading?.psa10 === 360);
  t("the fee is the PSA Value tier", row?.grading?.fee === PSA_VALUE_FEE && PSA_VALUE_FEE === 39.99);
  t("break even is raw plus the fee", row?.grading?.breakEven === 184.99);
  t("gem rate and pop ride along", row?.grading?.gemRate === 50.27 && row?.grading?.pop === 16614);
  t("the sold block carries its dates", row?.sold?.n === 20 && row?.sold?.first === "2026-10-30" && row?.sold?.last === "2026-12-07");
  t("no price or percent is stamped on a grading read", row?.price == null && row?.changePct == null);

  // Missing or thin pieces: no read, never a filled-in one.
  const noNine = { ...FULL, graded: FULL.graded.filter((g) => g.label !== "PSA 9") };
  t("no PSA 9 line, no read", gradingRowFor(item("tcgcsv-2"), noNine, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF }) === null);
  const thinRaw = { ...FULL, sold: { ...FULL.sold, n: 4 } };
  t("raw under the comp floor, no read", gradingRowFor(item("tcgcsv-3"), thinRaw, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF }) === null);
  const thinNine = { ...FULL, graded: FULL.graded.map((g) => (g.label === "PSA 9" ? { ...g, n: 2 } : g)) };
  t("PSA 9 under the comp floor, no read", gradingRowFor(item("tcgcsv-4"), thinNine, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF }) === null);
  const staleRaw = { ...FULL, sold: { ...FULL.sold, last: "2026-10-20" } };
  t("raw last comp too old, no read", gradingRowFor(item("tcgcsv-5"), staleRaw, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF }) === null);
  const staleTen = { ...FULL, graded: FULL.graded.map((g) => (g.label === "PSA 10" ? { ...g, last: "2026-08-01" } : g)) };
  t("PSA 10 last comp outside the sold window, no read", gradingRowFor(item("tcgcsv-6"), staleTen, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF }) === null);
  const noGem = { ...FULL, pop: { ...FULL.pop, gemRate: null } };
  t("pop with no gem rate, no read", gradingRowFor(item("tcgcsv-7"), noGem, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF }) === null);
  const noPopDate = { ...FULL, pop: { ...FULL.pop, asOf: null } };
  t("pop with no date, no read", gradingRowFor(item("tcgcsv-8"), noPopDate, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF }) === null);
  t("sealed never gets a grading read", gradingRowFor(item("tcgcsv-9", { kind: "sealed" }), FULL, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF }) === null);
  t("no depth entry, no read", gradingRowFor(item("tcgcsv-10"), null, { asOf: AS_OF, depthAsOf: DEPTH_AS_OF }) === null);

  // Copy rules: no advice, no dashes, no filler, sold only with its dates.
  const copyFields = [row.headline, row.path, row.why, row.source, row.grading.source, ...row.lines];
  t("every copy line passes the copy rules", copyFields.every((line) => flagLine(line, { house: true }).length === 0));
  t("no em or en dash anywhere in the copy", copyFields.every((line) => !/[—–]/.test(line)));
  t("every line that says sold carries a date", row.lines.filter((line) => /sold/i.test(line)).every((line) => /\d{4}-\d{2}-\d{2}/.test(line)));
  t("the copy never tells anyone to grade or not grade", copyFields.every((line) => !/\b(should|worth|go for|send (it|them|yours)|do not grade|don't grade)\b/i.test(line)));
  t("the fee and break even are in the lines", row.lines.some((line) => line.includes("$39.99")) && row.lines.some((line) => line.includes("$184.99")));
  t("the PSA 10 gap and PSA 9 gap are both stated", row.lines.some((line) => line.includes("PSA 10 median sits $175.01 above")) && row.lines.some((line) => line.includes("PSA 9 median sits $24.10 below")));

  // The gates the board and the lead run the row through.
  t("the public kind gate passes a grading read", publicBoardKindOk(row) === true);
  t("the view is reads", viewOf(row) === "reads");
  t("the five-kinds type is grading", readTypeOf(row) === "grading");
  t("the product identity is stamped from the sku", productIdOf(row) === "tcgcsv-1");

  const floors = validEligibility({
    markets: { minPriced: 5 }, liquidity: { minStartCount: 10 }, demand: { minPriced: 15 },
    grading: { minGradedCompsPerGrade: 3, minRawSoldComps: 5, minPopTotal: 1 },
  });
  t("the eligibility file validates with grading floors", !!floors && floors.grading?.minGradedCompsPerGrade === 3);
  t("a grading read at the floors is lead eligible", gradingEligible(row, floors) === true && nonPriceEligible(row, floors, false) === true);
  const highPop = validEligibility({
    markets: { minPriced: 5 }, liquidity: { minStartCount: 10 }, demand: { minPriced: 15 },
    grading: { minGradedCompsPerGrade: 3, minRawSoldComps: 5, minPopTotal: 20000 },
  });
  t("a pop under the floor is not lead eligible", gradingEligible(row, highPop) === false);
  const noGrading = validEligibility({ markets: { minPriced: 5 }, liquidity: { minStartCount: 10 }, demand: { minPriced: 15 } });
  t("a file with no grading floors still validates, grading closed", !!noGrading && noGrading.grading === null && gradingEligible(row, noGrading) === false);
  t("a file missing a core floor still fails closed", validEligibility({ markets: { minPriced: 5 } }) === null);

  // The publish gate: dated sold data opens the sold door, nothing else does.
  t("the grading read itself counts as dated sold data", datedSoldOnRead(row) === true);
  t("a listings receipt is not dated sold data", datedSoldOnRead({ receipt: { n: 12, date: AS_OF } }) === false);
  const gated = gateReads([row], { asOf: AS_OF, prev: {}, chips: {} });
  t("the publish gate keeps the grading read", gated.kept.length === 1 && gated.dropped === 0);
  const bareSold = { id: "bare-1", kind: "single", readKind: "plain", name: "Card bare-1", headline: "This card sold well last week.", sku: "tcgcsv-99", href: "/c/tcgcsv-99" };
  const gatedBare = gateReads([bareSold], { asOf: AS_OF, prev: {}, chips: {} });
  t("sold copy with no dated sold data is still dropped", gatedBare.kept.length === 0 && gatedBare.log.some((l) => l.rule === "sold"));

  // The collector: fixture files on disk, the strongest pop first, capped.
  const root = await mkdtemp(join(tmpdir(), "grading-reads-"));
  const dir = join(root, "research/assets/public/market-depth");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "meta.json"), JSON.stringify({ asOf: DEPTH_AS_OF, buckets: ["00"] }));
  await writeFile(join(dir, "00.json"), JSON.stringify({
    asOf: DEPTH_AS_OF,
    items: {
      "tcgcsv-1": FULL,
      "tcgcsv-2": noNine,
      "tcgcsv-3": { ...FULL, pop: { ...FULL.pop, total: 900 } },
    },
  }));
  const items = [item("tcgcsv-1"), item("tcgcsv-2"), item("tcgcsv-3")];
  const { reads, summary } = await collectGradingReads({ root, asOf: AS_OF, items });
  t("the collector keeps only complete cards", reads.length === 2 && summary.eligible === 2 && summary.published === 2);
  t("the strongest population leads", reads[0]?.sku === "tcgcsv-1" && reads[1]?.sku === "tcgcsv-3");
  const capped = await collectGradingReads({ root, asOf: AS_OF, items, max: 1 });
  t("the cap holds", capped.reads.length === 1);
  const empty = await collectGradingReads({ root: join(root, "nowhere"), asOf: AS_OF, items });
  t("a missing market-depth folder reads as no grading reads", empty.reads.length === 0);

  console.log(`grading reads suite: ${fail} failed`);
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("grading-reads.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
