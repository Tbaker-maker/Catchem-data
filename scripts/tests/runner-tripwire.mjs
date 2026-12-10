// scripts/tests/runner-tripwire.mjs: imported by run-tests.mjs right after hermetic-env.
// Whatever kills the runner before its summary line (a process.exit in a lib, a
// throw while a suite loads, an unhandled rejection), this prints a named failure
// and the summary line, so the nightly triage and the nightly issue can say which
// section died instead of "the test runner stopped before its summary line"
// (run #435, 2026-12-09). The crash is still a failure. Triage files it as an
// unknown test, which blocks, so nothing is forgiven. It is only named now.
const DONE = /^\d+ passed · \d+ failed$/;
let section = "before the first section";
let passed = 0;
let failed = 0;
let finished = false;
let reported = false;

const watch = (stream) => {
  const original = console[stream].bind(console);
  console[stream] = (...args) => {
    for (const line of args.map(String).join(" ").split("\n")) {
      const sec = line.match(/^── (.+) ──$/);
      if (sec) section = sec[1];
      else if (/^ {2}✓ /.test(line)) passed += 1;
      else if (/^ {2}✗ /.test(line)) failed += 1;
      else if (DONE.test(line.trim())) finished = true;
    }
    original(...args);
  };
};
watch("log");
watch("error");

/** Prints the named failure and the summary line once. Exported for the tripwire test. */
export function reportCrash(why, write = (line) => console.error(line)) {
  if (finished || reported) return false;
  reported = true;
  const total = failed + 1;
  const clean = String(why).replace(/\s+/g, " ").trim().slice(0, 300);
  write(`  ✗ the test runner stopped early in "${section}" \u2014 ${clean}`);
  write(`\n${passed} passed · ${total} failed`);
  return true;
}

const crash = (label) => (err) => {
  reportCrash(`${label}: ${err && err.stack ? String(err.stack).split("\n").slice(0, 3).join(" ") : err}`);
  process.exit(1);
};
process.on("uncaughtException", crash("uncaught error"));
process.on("unhandledRejection", crash("unhandled rejection"));
process.on("exit", (code) => {
  if (reportCrash(`process exited with code ${code} before the summary line`)) process.exitCode = 1;
});
