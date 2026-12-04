import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assessWrites, checkPublishWrites, GAP_DAYS } from "../check-publish-writes.mjs";
import { publishLogo } from "../set-logo-index.mjs";
import { receiptsProblem } from "../lib/receipts.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

export async function run() {
  let fail = 0;
  const t = (name, cond, detail = "") => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}${detail ? " — " + detail : ""}`); }
  };

  const reads = { reads: [{ id: "a" }] };
  const search = { items: [{ id: "a", name: "Pack" }, { id: "b", name: "Unpriced" }] };
  const index = {
    singles: GAP_DAYS.map((d) => ({ d, v: null, n: 0 })).concat([{ d: "2026-10-10", v: 100, n: 8 }]),
    sealed: GAP_DAYS.map((d) => ({ d, v: null, n: 0 })).concat([{ d: "2026-10-10", v: 100, n: 8 }]),
  };
  t("a real write passes", assessWrites({ reads, search, index }).length === 0);
  t("empty reads fails", assessWrites({ reads: { reads: [] }, search, index }).includes("reads wrote nothing"));
  t("receipts: tracked reads pass", !receiptsProblem({ entries: [{ date: "2026-11-10" }], reads: [{ id: "a" }], weekAgo: "2026-11-04" }).fail);
  t("receipts: picks in the window but no read fails", receiptsProblem({ entries: [{ date: "2026-11-10" }], reads: [], weekAgo: "2026-11-04" }).fail === true);
  const stale = receiptsProblem({ entries: [{ date: "2026-10-30" }], reads: [], weekAgo: "2026-11-04" });
  t("receipts: a stale log warns and does not fail", stale.fail === false && stale.warn.includes("2026-10-30"));
  t("receipts: no log at all warns and does not fail", receiptsProblem({ entries: [], reads: [], weekAgo: "2026-11-04" }).fail === false);
  t("empty search fails", assessWrites({ reads, search: { items: [] }, index }).includes("search wrote nothing"));
  t("an empty index fails", assessWrites({ reads, search, index: { singles: [], sealed: index.sealed } }).includes("index singles wrote nothing"));
  t("a filled gap fails", assessWrites({
    reads, search,
    index: { ...index, singles: index.singles.map((p) => p.d === "2026-09-28" ? { ...p, v: 100 } : p) },
  }).some((p) => p.includes("2026-09-28")));
  t("a zero price is not left unpriced", assessWrites({
    reads, index, search: { items: [{ id: "a", price: 0 }] },
  }).includes("unpriced was given a price"));
  t("a missing price key stays unpriced", assessWrites({
    reads, index, search: { items: [{ id: "a" }] },
  }).length === 0);

  t("catalogue logo is the set id path", publishLogo("base1", "https://images.pokemontcg.io/base1/logo.png")?.logo === "/img/base1/logo.png");
  t("a remote logo for another id is left off", publishLogo("base1", "https://images.pokemontcg.io/base2/logo.png") === null);
  t("a non-catalogue logo is left off", publishLogo("mee", "https://images.scrydex.com/pokemon/mee-logo/logo") === null);

  const workflow = await readFile(join(ROOT, ".github/workflows/update-sealed-prices.yml"), "utf8");
  const flags = workflow.split("\n").filter((line) => /^\s*continue-on-error:\s*true\b/.test(line));
  // 31: the IR and SIR watch step (private scoring plus feed/ir-sir.json) is soft.
  // 32: the eBay fetch is soft (Oct 20), so a 429 cannot block TCGCSV, PPT or publish.
  // 33: feed news is written before unit tests, so a new-set failure cannot freeze the digest.
  // 34: that news commit is soft, so a push race cannot block the price run.
  // 35: Dated reads, rip value, and status is soft and time-capped (run 43126099936
  //     hung there and every later step, the price commit included, was skipped).
  // 36-38: Mount private PPP state, PPP budgeted refresh, and push raw PPP to the
  //     private repo. Soft so a missing key or a down private repo cannot drop
  //     the price commit.
  // 39: Pull private PkmnPrices rows for the read pathways, so a failed private
  //     pull cannot drop the price run. Pathways stay idle that night.
  // 40-41: Release holds after the rating and the set-page rebuild that follows
  //     (live sweep Nov 25). Soft so a failed release or rebuild keeps the first
  //     build; the rebuild restores research/assets/public from its snapshot.
  // 42: Pathway forward ledger is soft so a private ledger miss cannot drop the price commit.
  // 41: Commit today's TCGCSV day is not continue-on-error. A push that is
  //     still rejected after 3 tries warns and exits 0, so the price commit
  //     below can still carry the day file.
  t("the price workflow still has 41 continue-on-error flags", flags.length === 41, String(flags.length));
  const gateAt = workflow.indexOf("node scripts/check-publish-writes.mjs");
  const gateHead = workflow.slice(workflow.lastIndexOf("- name:", gateAt), gateAt)
    .split("\n").filter((line) => !line.trim().startsWith("#")).join("\n");
  t("an empty write fails the job", gateAt > 0 && !/continue-on-error/.test(gateHead));
  t("the price commit is still before the empty-write gate", workflow.indexOf("Commit price data") < gateAt);
  t("the gate names reads, search, and the index", workflow.includes("READS_OUTCOME") && workflow.includes("SEARCH_OUTCOME") && workflow.includes("INDEX_OUTCOME"));

  const logos = JSON.parse(await readFile(join(ROOT, "research/assets/public/set-logos.json"), "utf8"));
  const blob = JSON.stringify(logos);
  t("published set logos have no remote logo URL", !blob.includes("images.pokemontcg.io") && !blob.includes("images.scrydex.com"));
  t("set-logos.json has zero images.pokemontcg.io", !blob.includes("images.pokemontcg.io"));
  const rows = Object.values(logos.logos || {});
  t("every published logo is a catalogue path", rows.every((row) => {
    const id = row.logo === `/img/${row.setId}/logo.png` ? row.setId : row.parentSetId;
    return Boolean(id) && row.logo === `/img/${id}/logo.png` && row.src === row.logo;
  }));
  t("no published logo has an empty src", rows.every((row) => row.src));
  const live = await checkPublishWrites(ROOT);
  t("current reads, search, and index wrote", live.length === 0, live.join("; "));
  const empty = spawnSync(process.execPath, ["scripts/check-publish-writes.mjs"], {
    cwd: ROOT,
    env: { ...process.env, READS_OUTCOME: "failure" },
    encoding: "utf8",
  });
  t("an empty write exits non-zero", empty.status !== 0);
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("publish-writes.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
