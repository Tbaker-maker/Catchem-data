// Exercise the workflow's staging commands in an isolated fixture repository.
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const promo = "research/assets/public/promos.json";
const sets = "research/assets/public/sets.json";

export async function run() {
  let fail = 0;
  const t = (name, ok, extra = "") => {
    if (ok) console.log("  ok ", name);
    else { fail++; console.log("  FAIL", name, extra); }
  };
  const workflow = await readFile(join(root, ".github/workflows/update-sealed-prices.yml"), "utf8");
  const start = workflow.indexOf("      - name: Commit the rebuilt feed\n");
  const next = start < 0 ? -1 : workflow.indexOf("\n      - ", start + 1);
  const step = start < 0 ? "" : workflow.slice(start, next < 0 ? undefined : next);
  const begin = step.indexOf('SET_PATHS="');
  const end = step.indexOf("# The track-record path");
  const block = begin >= 0 && end > begin ? step.slice(begin, end) : "";
  t("feed commit has a set staging block", Boolean(block));
  if (!block) return fail;

  for (const outcome of ["success", "failure", "skipped"]) {
    const dir = await mkdtemp(join(tmpdir(), "promos-commit-"));
    try {
      const env = { ...process.env };
      for (const k of Object.keys(env)) if (k.startsWith("GIT_")) delete env[k];
      const git = (...args) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
      git("init", "-q");
      await mkdir(join(dir, "research/assets/public"), { recursive: true });
      const previous = JSON.stringify({ asOf: "2026-12-03", fixture: "previous" }) + "\n";
      const rebuilt = JSON.stringify({ asOf: "2026-12-29", fixture: "rebuilt" }) + "\n";
      await writeFile(join(dir, promo), previous);
      await writeFile(join(dir, sets), previous);
      git("add", promo, sets);
      git("-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
      await writeFile(join(dir, promo), rebuilt);
      await writeFile(join(dir, sets), rebuilt);
      const script = block.replaceAll("${{ steps.setpages.outcome }}", outcome);
      if (script.includes("${{")) throw new Error("Unexpected workflow expression in set staging block");
      const result = spawnSync("bash", ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", script], {
        cwd: dir, env, encoding: "utf8", timeout: 10000,
      });
      t(`${outcome}: staging commands complete`, result.status === 0, result.stderr || result.error?.message || "");
      const staged = git("diff", "--cached", "--name-only").split("\n").filter(Boolean);
      if (outcome === "success") {
        t("successful set rebuild stages promos.json", staged.includes(promo));
        t("successful set rebuild stages the rebuilt promos and sets", staged.includes(promo) && staged.includes(sets) &&
          git("show", ":" + promo) === rebuilt.trim() && git("show", ":" + sets) === rebuilt.trim());
      } else {
        t(`${outcome}: promos.json stays unstaged`, !staged.includes(promo));
        t(`${outcome}: previous promos and sets are restored`,
          await readFile(join(dir, promo), "utf8") === previous && await readFile(join(dir, sets), "utf8") === previous);
      }
    } catch (e) {
      t(`${outcome}: fixture runs`, false, e.message);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  return fail;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const n = await run();
  if (n) process.exitCode = 1;
}
