// The runner tripwire (scripts/tests/runner-tripwire.mjs) names whatever kills the
// runner before its summary line, and prints the summary line itself.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseLog, triage } from "../lib/test-tiers.mjs";

const TRIPWIRE = fileURLToPath(new URL("./runner-tripwire.mjs", import.meta.url));

export async function run() {
  let fail = 0;
  const t = (name, ok, detail = "") => { if (ok) console.log("  ok  " + name); else { fail += 1; console.error("  FAIL " + name + (detail ? " " + detail : "")); } };
  const dir = mkdtempSync(join(tmpdir(), "tripwire-"));
  const runner = (body) => {
    const file = join(dir, `r${Math.random().toString(36).slice(2)}.mjs`);
    writeFileSync(file, `import ${JSON.stringify(TRIPWIRE)};\nconsole.log("── alpha ──");\nconsole.log("  ✓ one");\nconsole.log("── beta ──");\n${body}\n`);
    const r = spawnSync(process.execPath, [file], { encoding: "utf8" });
    return { code: r.status, text: `${r.stdout}${r.stderr}` };
  };

  const exit0 = runner("process.exit(0);");
  t("an exit before the summary line is a failure, even with code 0", exit0.code === 1);
  t("the exit names the section it stopped in", /stopped early in "beta"/.test(exit0.text));
  t("the summary line is printed so triage can read the log", parseLog(exit0.text).finished === true, exit0.text);
  t("triage files the crash as one named blocking failure", triage(exit0.text, "nightly").blocked.length === 1);

  const thrown = runner("throw new Error('suite exploded at load');");
  t("a throw at load is named with its message", thrown.code === 1 && /suite exploded at load/.test(thrown.text) && parseLog(thrown.text).finished === true);

  const rejected = runner("await Promise.reject(new Error('late rejection'));");
  t("an unhandled rejection is named", rejected.code === 1 && /late rejection/.test(rejected.text) && parseLog(rejected.text).finished === true);

  const clean = runner("console.log(\"\\n1 passed · 0 failed\");");
  t("a run that prints its summary is left alone", clean.code === 0 && !/stopped early/.test(clean.text));
  const red = runner("console.error(\"  ✗ real failure\");\nconsole.log(\"\\n1 passed · 1 failed\");\nprocess.exit(1);");
  t("a normal red run keeps its own summary and adds nothing", red.code === 1 && !/stopped early/.test(red.text) && (red.text.match(/passed · /g) || []).length === 1);

  const src = await (await import("node:fs/promises")).readFile(new URL("./run-tests.mjs", import.meta.url), "utf8");
  t("run-tests loads the tripwire right after the hermetic env", /import "\.\/hermetic-env\.mjs";\nimport "\.\/runner-tripwire\.mjs";/.test(src));
  const bare = src.split("\n").filter((line) => /^import "\.\/[^"]+\.test\.mjs";/.test(line));
  t("no test file is a bare import of the runner", bare.length === 0, bare.join(" "));
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("runner-tripwire.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
