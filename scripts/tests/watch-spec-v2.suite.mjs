import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  crossingAlert, dryRunWatchSpecs, isOwnThreshold, isPercentMultiplier, validateWatchSpec, watchSpecsFromHistory, withWatchSpec,
} from "../lib/watch-spec-v2.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

const V1_SHA = {
  "scripts/lib/watch-alerts.mjs": "ef4a4daf6588f891ae120612deee29f6aa6deb983f18e55d874a52e1fc12befe",
  "scripts/lib/watch-data.mjs": "a8d1b7765c2a4be737f856a8d7cc35275a511ca8d1cb1a1d8e8e14fb1cd59117",
  "scripts/lib/watch-ledger.mjs": "80b9df2b64b46bedd5f348a59763d042001db440a66f9324d3ae761ad21ad815",
  "scripts/watch-alerts-dry-run.mjs": "1aff1d9aa52b6efd88648c9337f26aff411fd17019ed9fb72ecd4c9d1d97f78f",
  "scripts/watch-alerts-ledger.mjs": "0188a035e2c80a05171b5f9612fd9ec41bcb6c52050ecd68696ab6a69636bdc0",
  "scripts/watch-alerts-pick.mjs": "a16230f49806f61357d3da05a49306475aabb3278da5656c3feaaf9a4f53edd8",
};

async function sha(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

export async function run() {
  let fail = 0;
  const t = (name, cond, detail = "") => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}${detail ? " " + detail : ""}`); }
  };

  for (const [rel, pin] of Object.entries(V1_SHA)) {
    t(`${rel} sha256 is unchanged`, await sha(join(ROOT, rel)) === pin);
  }
  const cfg = JSON.parse(await readFile(join(ROOT, "config/watch-alerts-test.json"), "utf8"));
  t("the v1 rule pin still matches the file", await sha(join(ROOT, cfg.rule)) === cfg.ruleSha256);
  t("the v1 watchlist pin still matches the file", await sha(join(ROOT, cfg.watchlist)) === cfg.watchlistSha256);

  const flags = JSON.parse(await readFile(join(ROOT, "data/flags.json"), "utf8"));
  t("WATCH_ALERTS stays off in flags.json", flags.flags.WATCH_ALERTS.value === false);

  const series = [10, 14, 15];
  t("plus 20 percent of the current print is not this item's number", !isOwnThreshold(15 * 1.2, series) && isPercentMultiplier(15, 15 * 1.2));
  t("minus 20 percent of the current print is not this item's number", !isOwnThreshold(15 * 0.8, series) && isPercentMultiplier(15, 15 * 0.8));
  t("the prior peak is this item's number", isOwnThreshold(14, series));
  const invented = validateWatchSpec({ item: "tcgcsv-1", kind: "price", direction: "over", threshold: 15 * 1.2, pct: 20 }, series);
  t("a user percent and a synthetic line are rejected", invented.ok === false && invented.errors.includes("no user configuration") && invented.errors.includes("threshold is not from this item"));
  const badKind = validateWatchSpec({ item: "tcgcsv-1", kind: "pct", direction: "up", threshold: 14 }, series);
  t("kind and direction must be the v2 pair", badKind.ok === false && badKind.errors.includes("kind") && badKind.errors.includes("direction"));
  const good = validateWatchSpec({ item: "tcgcsv-1", kind: "price", direction: "over", threshold: 14, basis: "prior-peak" }, series);
  t("a prior peak spec is valid", good.ok === true);

  const read = {
    id: "tcgcsv-1",
    pts: [["2026-12-08", 10], ["2026-12-09", 12], ["2026-12-10", 11]],
    listings: [["2026-12-08", 20], ["2026-12-09", 18], ["2026-12-10", 9]],
    grading: { breakEven: 14 },
  };
  const wrapped = withWatchSpec(read);
  const thresholds = wrapped.watchSpec.map((spec) => `${spec.kind}:${spec.direction}:${spec.threshold}`).sort();
  t("the read watch layer uses only its own peak, floor, break-even, and listings counted bounds", JSON.stringify(thresholds) === JSON.stringify([
    "price:over:12",
    "price:over:14",
    "price:under:10",
    "supply:over:20",
    "supply:under:18",
  ].sort()));
  t("no spec is a 20 percent line off the latest price", wrapped.watchSpec.every((spec) => !isPercentMultiplier(11, spec.threshold)));

  const over = { item: "tcgcsv-1", kind: "price", direction: "over", threshold: 12 };
  t("a cross from below the prior peak fires", crossingAlert(over, 11, 13)?.fired === true && crossingAlert(over, 11, 13)?.sent === false);
  t("a day that stays above does not fire again", crossingAlert(over, 13, 14) == null);
  t("a day that stays below does not fire", crossingAlert(over, 9, 11) == null);
  const under = { item: "tcgcsv-1", kind: "supply", direction: "under", threshold: 10 };
  t("listings counted fire only when the count crosses under its own low", crossingAlert(under, 18, 9)?.fired === true);
  t("a second day still under does not fire again", crossingAlert(under, 9, 8) == null);

  const tape = [
    { date: "2026-12-08", item: "tcgcsv-1", price: 10, listings: 20 },
    { date: "2026-12-09", item: "tcgcsv-1", price: 11, listings: 18 },
    { date: "2026-12-10", item: "tcgcsv-1", price: 13, listings: 9 },
    { date: "2026-12-11", item: "tcgcsv-1", price: 14, listings: 8 },
  ];
  const specs = watchSpecsFromHistory({
    item: "tcgcsv-1",
    prices: tape.map((row) => [row.date, row.price]),
    listings: tape.map((row) => [row.date, row.listings]),
  });
  // History for the builder includes the last day, so the peak is the prior days only.
  // Evaluate the same specs against the tape. The price cross is 11 to 13 over the peak of the earlier days.
  const first = dryRunWatchSpecs({ specs, tape, watchAlerts: false });
  const priceHits = first.alerts.filter((row) => row.kind === "price" && row.direction === "over");
  const supplyHits = first.alerts.filter((row) => row.kind === "supply" && row.direction === "under");
  t("the dry run fires the price cross once", priceHits.length === 1 && priceHits[0].date === "2026-12-10" && priceHits[0].sent === false);
  t("the dry run fires the listings counted cross once", supplyHits.length === 1 && supplyHits[0].date === "2026-12-10");
  t("the dry run does not repeat either cross the next day", first.alerts.every((row) => row.date === "2026-12-10"));
  t("the dry run sends nothing while the flag is off", first.sent === false && first.watchAlerts === false);

  const forced = dryRunWatchSpecs({ specs, tape, watchAlerts: true });
  t("a true flag still does not send", forced.sent === false && forced.alerts.every((row) => row.sent === false));

  const dir = await mkdtemp(join(tmpdir(), "watch-spec-v2-"));
  try {
    const fixture = join(dir, "fixture.json");
    await writeFile(fixture, JSON.stringify({
      reads: [read],
      tape: [
        { date: "2026-12-08", item: "tcgcsv-1", price: 10, listings: 20, breakEven: 14 },
        { date: "2026-12-09", item: "tcgcsv-1", price: 11, listings: 18, breakEven: 14 },
        { date: "2026-12-10", item: "tcgcsv-1", price: 11.5, listings: 16, breakEven: 14 },
      ],
      specs: [
        { item: "tcgcsv-1", kind: "price", direction: "under", threshold: 10 },
        { item: "tcgcsv-1", kind: "price", direction: "over", threshold: 13.8 },
      ],
    }));
    const old = process.env.WATCH_ALERTS;
    process.env.WATCH_ALERTS = "0";
    const child = spawnSync(process.execPath, ["scripts/watch-spec-v2-dry-run.mjs", fixture], { cwd: ROOT, encoding: "utf8" });
    if (old == null) delete process.env.WATCH_ALERTS;
    else process.env.WATCH_ALERTS = old;
    t("the dry run script exits 0 with the flag off", child.status === 0, child.stderr || "");
    const ledger = JSON.parse(child.stdout || "{}");
    t("the script ledger sends nothing and drops the synthetic line", ledger.sent === false && ledger.watchAlerts === false && ledger.rejected.some((row) => row.errors.includes("threshold is not from this item")) && ledger.alerts.length === 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  const src = await readFile(join(ROOT, "scripts/watch-spec-v2-dry-run.mjs"), "utf8") + await readFile(join(ROOT, "scripts/lib/watch-spec-v2.mjs"), "utf8");
  t("v2 does not import a sender", !/send-discord-alerts|deliverWatchAlerts|pushWatches|fetch\s*\(/.test(src));
  t("v2 copy has no em or en dash", !/[\u2013\u2014]/.test(src));

  return fail;
}
