import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRules } from "../stamp-signal-chips.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

export async function run() {
  let fail = 0;
  const t = (name, cond) => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}`); }
  };

  const rulesDir = await mkdtemp(join(tmpdir(), "signal-rules-missing-"));
  const quietStore = { dir: rulesDir, remote: false, close: async () => ({}) };
  const savedLog = console.log;
  const capture = async (env) => {
    const lines = [];
    console.log = (...args) => { lines.push(args.map(String).join(" ")); };
    try {
      const value = await loadRules({ env, store: quietStore });
      return { value, lines };
    } finally {
      console.log = savedLog;
    }
  };
  const baseEnv = { SIGNAL_RULES: "", SIGNAL_STRENGTH: "", PRIVATE_DATA_TOKEN: "" };
  const closed = await capture(baseEnv);
  t("loadRules with dress rehearsal unset and no rules file returns null", closed.value === null);
  t("a missing rules file does not stamp when dress rehearsal is unset", closed.value === null && closed.lines.some((line) => line.includes("chips are not stamped")));
  const opened = await capture({ ...baseEnv, DRESS_REHEARSAL: "1" });
  t("loadRules with DRESS_REHEARSAL=1 and no rules file returns empty rules", opened.value && typeof opened.value === "object" && !Array.isArray(opened.value) && Object.keys(opened.value).length === 0);
  await rm(rulesDir, { recursive: true, force: true });

  const src = await readFile(join(ROOT, "scripts/stamp-signal-chips.mjs"), "utf8");
  t("the stamp entry still skips when rules are null", /const rules = await loadRules\(\);\s*if \(rules\) \{\s*await stampSignalChips\(/.test(src));
  const catalogue = await readFile(join(ROOT, "scripts/lib/catalogue-edition.mjs"), "utf8");
  const mine = (await readFile(join(ROOT, "scripts/tests/stamp-rules.suite.mjs"), "utf8")) + catalogue.slice(0, 1200) + src.slice(src.indexOf("export async function loadRules"), src.indexOf("function skuOf"));
  t("the kept nightly fixes have no em or en dash", !/[\u2013\u2014]/.test(mine));
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("stamp-rules.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
