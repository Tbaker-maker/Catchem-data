// node scripts/test-baseline.mjs <pr log> <base log> [fallback log]
//   The fallback log is the PR's test files run on the base tree. It is read only
//   when the base log is truncated.
// node scripts/test-baseline.mjs --needs-fallback <base log>
//   Exit 0 when the base log is truncated and the fallback run is needed, 1 when not.
// Exit 1 when the PR has a failing test that the base commit does not have.
import { readFile, appendFile } from "node:fs/promises";
import { baseIsTruncated, compareToBase, describeBaseline } from "./lib/test-baseline.mjs";

const read = async (p) => { try { return await readFile(p, "utf8"); } catch { return ""; } };
if (process.argv[2] === "--needs-fallback") process.exit(baseIsTruncated(await read(process.argv[3])) ? 0 : 1);
const [prLog, baseLog, fallbackLog] = process.argv.slice(2);
const result = compareToBase(await read(prLog), await read(baseLog), fallbackLog ? await read(fallbackLog) : "");
const words = describeBaseline(result);
console.log(words);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Tests against the base commit\n\n${words}\n\n`);
process.exit(result.fresh.length || !result.prFinished ? 1 : 0);
