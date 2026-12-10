// scripts/tests/price-only-child.mjs
// Runs ONE test file for price-only break-glass mode, in its own process.
//   node scripts/tests/price-only-child.mjs scripts/tests/<file>
//
// Two kinds of test files exist:
//   import-time files run their tests when loaded and exit nonzero on failure
//   (the bare-import style, and files with a "run when executed directly" guard).
//   export-only suites only export run() and do nothing when loaded.
// Loading the file covers the first kind. The second kind is detected because
// loading it prints nothing and leaves no exit code; then its run() is called.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

await import("./hermetic-env.mjs");

const target = process.argv[2];
if (!target) { console.error("FAIL price-only child: no test file given"); process.exit(1); }

let printed = 0;
for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream);
  stream.write = (chunk, ...rest) => { printed += chunk ? chunk.length : 0; return write(chunk, ...rest); };
}

let mod;
try {
  mod = await import(pathToFileURL(resolve(target)).href);
} catch (e) {
  console.error(`FAIL ${target} threw while loading: ${String((e && e.message) || e).split("\n")[0].slice(0, 200)}`);
  process.exit(1);
}
if (process.exitCode) process.exit(process.exitCode);
if (printed > 0) process.exit(0); // import-time tests ran and passed

const runners = Object.keys(mod).filter((k) => typeof mod[k] === "function" && (k === "run" || /^run[A-Za-z]*Tests$/.test(k)));
const runnerName = runners.includes("run") ? "run" : runners[0];
if (!runnerName) {
  console.error(`FAIL ${target}: loaded with no output and no run() export, cannot tell if it ran`);
  process.exit(1);
}
try {
  const n = await mod[runnerName]();
  if (process.exitCode) process.exit(process.exitCode);
  if (n === 0 || n === undefined) process.exit(0);
  console.error(`FAIL ${target}: ${typeof n === "number" ? n + " failed" : "run() did not return 0"}`);
  process.exit(1);
} catch (e) {
  console.error(`FAIL ${target} threw: ${String((e && e.message) || e).split("\n")[0].slice(0, 200)}`);
  process.exit(1);
}
