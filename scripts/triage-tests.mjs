// Sorts a run-tests.mjs log into block, withhold and monitor (scripts/lib/test-tiers.mjs).
//   node scripts/triage-tests.mjs <log> [more logs] [--mode nightly|pr] [--out triage.json]
// Exit 1 when something blocks. In pr mode it also exits 1 when a withheld
// group is present: the group does not block on its own, but the caller
// still has to run the base-commit comparison that decides whether the
// failure is new (scripts/test-baseline.mjs). Writes the plain summary
// to the job summary and `blocked`, `withheld` outputs for later steps.
import { readFile, writeFile, appendFile } from "node:fs/promises";
import { triage, describe } from "./lib/test-tiers.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const logs = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
const mode = opt("--mode", "nightly");
const outPath = opt("--out", "data/derived/test-triage.json");

// A missing log reads as empty, which has no summary line, so it blocks.
const texts = [];
for (const log of logs) { try { texts.push(await readFile(log, "utf8")); } catch { texts.push(""); } }
const result = triage(texts.length ? texts : [""], mode);
const words = describe(result);
await writeFile(outPath, JSON.stringify({ ...result, summary: words, at: new Date().toISOString() }, null, 2) + "\n");
console.log(words);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Tonight's tests\n\n${words}\n\n`);
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, `blocked=${result.blocked.length ? "1" : "0"}\nwithheld=${result.withheld.map((g) => g.key).join(",")}\n`);
}
const undecided = mode === "pr" && result.withheld.length > 0;
process.exit(result.blocked.length || undecided ? 1 : 0);
