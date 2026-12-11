// v2 dry run. Reads a fixture, prints a ledger, sends nothing.
// WATCH_ALERTS is reported and is not a send switch. This file does not import
// a sender.
import { readFile } from "node:fs/promises";
import { flag } from "./flags.mjs";
import { dryRunWatchSpecs } from "./lib/watch-spec-v2.mjs";

const path = process.argv[2];
if (!path) {
  console.error("usage: node scripts/watch-spec-v2-dry-run.mjs <fixture.json>");
  process.exit(1);
}
const fixture = JSON.parse(await readFile(path, "utf8"));
const ledger = dryRunWatchSpecs({
  reads: fixture.reads,
  tape: fixture.tape,
  specs: fixture.specs,
  watchAlerts: flag("WATCH_ALERTS"),
});
process.stdout.write(`${JSON.stringify(ledger)}\n`);
