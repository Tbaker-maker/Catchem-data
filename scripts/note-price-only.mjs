// scripts/note-price-only.mjs
// Records that a manual price-only break-glass run used the reduced test gate.
//   node scripts/note-price-only.mjs <test-triage.json> <tests log>
// Adds a plain note, and the list of skipped checks from the log, to the triage
// summary (read by the nightly test issue) and to the run summary.
import { readFile, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [triagePath = "data/derived/test-triage.json", logPath = join(tmpdir(), "tests.log")] = process.argv.slice(2);
let log = "";
try { log = await readFile(logPath, "utf8"); } catch { log = ""; }
const skipped = log.split("\n").map((l) => l.trim()).filter((l) => /^skipped (file|inline section): /.test(l));
const countLine = (log.split("\n").find((l) => /^Skipped \d+ test files/.test(l.trim())) || "").trim();

const lines = [
  "PRICE-ONLY BREAK-GLASS MODE was used: this run was dispatched by hand with tests_mode: price-only.",
  "Only the price safety checks ran. Any price safety failure still blocks prices.",
  countLine || "The skipped non-price checks are listed in the Unit tests log.",
  ...skipped.map((l) => "- " + l),
];
const note = lines.join("\n");

let doc = null;
try { doc = JSON.parse(await readFile(triagePath, "utf8")); } catch { doc = null; }
if (doc) {
  doc.testsMode = "price-only";
  doc.priceOnlySkipped = skipped;
  doc.summary = (note + "\n\n" + (doc.summary || "")).trim();
  await writeFile(triagePath, JSON.stringify(doc, null, 2) + "\n");
}
console.log(note);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, "### Price-only break-glass mode\n\n" + note + "\n\n");
