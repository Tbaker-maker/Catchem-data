// Tyler's chokehold removals (2026-12-10): the three held lanes publish,
// and a private config that fails to load falls back to its last known
// good values with a loud warning instead of silently switching a lane
// off. Fixture numbers only; the live numbers stay in catchem-data-private.
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearEligibilityLastGood, loadEligibility } from "../lib/feed-eligible.mjs";
import { clearYearUpLastGood, loadYearUpCap } from "../lib/feed-year-up.mjs";
import { clearReadThinCache, loadReadThinData } from "../lib/read-thin-data.mjs";
import { loadSynth } from "../lib/read-synthesis.mjs";
import { loadPathways } from "../lib/read-pathways.mjs";
import { READERS } from "../lib/public-sources.mjs";

const ROOT = join(import.meta.dirname, "..", "..");
const THIN_FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/read-thin-limits.json", import.meta.url), "utf8"));

let fail = 0;
const t = (name, cond, detail = "") => {
  if (cond) console.log("  ok ", name);
  else { fail += 1; console.log("  FAIL", name, detail); }
};

function captureErrors() {
  const lines = [];
  const orig = console.error;
  console.error = (...args) => lines.push(args.map(String).join(" "));
  return { lines, restore: () => { console.error = orig; } };
}

async function tempRoot() {
  return mkdtemp(join(tmpdir(), "catchem-config-fallback-"));
}

export async function run() {
  fail = 0;
  const savedEnv = { ...process.env };
  delete process.env.PRIVATE_DATA_TOKEN;
  try {
    // The three flags Tyler held are gone; the licence flags stay.
    const flagsDoc = JSON.parse(await readFile(join(ROOT, "data", "flags.json"), "utf8"));
    for (const key of ["supply.leadReads", "set.valueReads", "editor.todayBanner"]) {
      t(`${key} is removed from flags.json`, !(key in flagsDoc.flags));
    }
    for (const key of ["ppt.publicDisplay", "ppp.publicDisplay", "graded.publish", "reads.volume", "WATCH_ALERTS"]) {
      t(`${key} stays in flags.json`, key in flagsDoc.flags);
    }
    for (const row of READERS) {
      if (row.flag) t(`${row.flag} named by public-sources exists in flags.json`, row.flag in flagsDoc.flags);
    }

    // D2: feed eligibility falls back to the last known good floors.
    {
      const root = await tempRoot();
      const file = join(root, "feed-eligibility.json");
      process.env.FEED_ELIGIBILITY_FILE = join(root, "missing.json");
      clearEligibilityLastGood();
      let cap = captureErrors();
      const cold = await loadEligibility(root);
      cap.restore();
      t("eligibility with no config and no last good copy returns null and warns loudly",
        cold === null && cap.lines.some((l) => /WARNING: feed eligibility config not loaded and no last known good/.test(l)), cap.lines.join(" | "));
      await writeFile(file, JSON.stringify({ markets: { minPriced: 111 }, liquidity: { minStartCount: 22 }, demand: { minPriced: 333 } }));
      process.env.FEED_ELIGIBILITY_FILE = file;
      const good = await loadEligibility(root);
      t("eligibility loads from the private file", good?.markets.minPriced === 111 && good?.liquidity.minStartCount === 22 && good?.demand.minPriced === 333);
      const cache = JSON.parse(await readFile(join(root, "data", "derived", "last-good", "feed-eligibility.json"), "utf8"));
      t("a successful load writes the last good copy", cache?.markets?.minPriced === 111);
      process.env.FEED_ELIGIBILITY_FILE = join(root, "missing.json");
      cap = captureErrors();
      const again = await loadEligibility(root);
      cap.restore();
      t("a failed load falls back to the last known good floors and warns loudly",
        again?.markets.minPriced === 111 && again?.demand.minPriced === 333 && cap.lines.some((l) => /WARNING: feed eligibility config not loaded .*last known good floors/.test(l)), cap.lines.join(" | "));
      clearEligibilityLastGood();
      cap = captureErrors();
      const fromDisk = await loadEligibility(root);
      cap.restore();
      t("the last good copy on disk serves a fresh process too", fromDisk?.markets.minPriced === 111 && cap.lines.some((l) => /last known good floors/.test(l)));
      await rm(root, { recursive: true, force: true });
    }

    // D3: the year-up cap falls back to the last known good value.
    {
      const root = await tempRoot();
      const file = join(root, "feed-year-up.json");
      process.env.FEED_YEAR_UP_FILE = join(root, "missing.json");
      clearYearUpLastGood();
      let cap = captureErrors();
      const cold = await loadYearUpCap(root);
      cap.restore();
      t("year-up cap with no config and no last good copy returns null and warns loudly",
        cold === null && cap.lines.some((l) => /WARNING: feed year-up config not loaded and no last known good/.test(l)), cap.lines.join(" | "));
      await writeFile(file, JSON.stringify({ maxYearUpShare: 0.25 }));
      process.env.FEED_YEAR_UP_FILE = file;
      const good = await loadYearUpCap(root);
      t("year-up cap loads from the private file", good?.maxYearUpShare === 0.25);
      process.env.FEED_YEAR_UP_FILE = join(root, "missing.json");
      cap = captureErrors();
      const again = await loadYearUpCap(root);
      cap.restore();
      t("a failed load falls back to the last known good cap and warns loudly",
        again?.maxYearUpShare === 0.25 && cap.lines.some((l) => /WARNING: feed year-up config not loaded .*last known good cap/.test(l)), cap.lines.join(" | "));
      await rm(root, { recursive: true, force: true });
    }

    // D5: thin-data limits fall back to the last loaded limits.
    {
      const root = await tempRoot();
      const file = join(root, "read-thin-data.json");
      process.env.READ_THIN_DATA_FILE = join(root, "missing.json");
      clearReadThinCache();
      let cap = captureErrors();
      const cold = await loadReadThinData(root);
      cap.restore();
      t("thin limits with no config and no last loaded copy return null and warn loudly",
        cold === null && cap.lines.some((l) => /WARNING: thin data limits not loaded and no last loaded limits/.test(l)), cap.lines.join(" | "));
      await writeFile(file, JSON.stringify(THIN_FIXTURE));
      process.env.READ_THIN_DATA_FILE = file;
      const good = await loadReadThinData(root);
      t("thin limits load from the private file", good?.minListings === THIN_FIXTURE.minListings);
      clearReadThinCache();
      process.env.READ_THIN_DATA_FILE = join(root, "missing.json");
      cap = captureErrors();
      const again = await loadReadThinData(root);
      cap.restore();
      t("a failed load falls back to the last loaded limits and warns loudly",
        again?.minListings === THIN_FIXTURE.minListings && cap.lines.some((l) => /WARNING: thin data limits not loaded .*last loaded limits/.test(l)), cap.lines.join(" | "));
      await rm(root, { recursive: true, force: true });
    }

    // D6: synthesis and pathways config failures are loud, never silent.
    {
      const root = await tempRoot();
      delete process.env.READ_SYNTH_FILE;
      delete process.env.READ_PATHWAYS_FILE;
      let cap = captureErrors();
      const synth = await loadSynth(root);
      cap.restore();
      t("a missing synthesis config returns null and warns loudly",
        synth === null && cap.lines.some((l) => /WARNING: read synthesis config not loaded/.test(l)), cap.lines.join(" | "));
      cap = captureErrors();
      const pathways = await loadPathways(root);
      cap.restore();
      t("a missing pathways config returns null and warns loudly",
        pathways === null && cap.lines.some((l) => /WARNING: read pathways config not loaded/.test(l)), cap.lines.join(" | "));
      await rm(root, { recursive: true, force: true });
    }
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    clearReadThinCache();
    clearEligibilityLastGood();
    clearYearUpLastGood();
  }
  return fail;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  run().then((n) => { if (n) process.exit(1); });
}
