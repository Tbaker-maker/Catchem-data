// The private track record push retries a rejected push after fetch and rebase.
// Run 49828546149 (2026-12-16, 11:02 AM PT) lost the nightly's later steps when
// another bot pushed to catchem-data-private main first. A local bare repo
// stands in for the private repo; HOME is a temp dir so ~/.netrc is untouched.
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { pushTrackRecord } from "../write-track-record.mjs";

const TOKEN = "fake-test-token";

function sh(cmd, args, env) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    let out = "";
    child.stderr.on("data", (buf) => { err += buf; });
    child.stdout.on("data", (buf) => { out += buf; });
    child.on("close", (code) => resolve({ code, err, out }));
  });
}

async function git(dir, args, env) {
  const r = await sh("git", ["-C", dir, ...args], env);
  if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.err}`);
  return r.out.trim();
}

// Bare "private" repo on main with an old track record and an unrelated file.
async function fixture(env) {
  const dir = await mkdtemp(join(tmpdir(), "track-push-"));
  const bare = join(dir, "private.git");
  const seed = join(dir, "seed");
  await sh("git", ["init", "--bare", "-b", "main", bare], env);
  await sh("git", ["init", "-b", "main", seed], env);
  await mkdir(join(seed, "data/private"), { recursive: true });
  await writeFile(join(seed, "data/private/track-record.json"), "{\"rows\": []}\n");
  await writeFile(join(seed, "other.txt"), "seed\n");
  await git(seed, ["add", "-A"], env);
  await git(seed, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "seed"], env);
  await git(seed, ["push", bare, "main"], env);
  return { dir, bare, seed };
}

// Another bot pushes to the bare main the first time the track record pushes.
function concurrentGit(bare, seed, env, change, log) {
  let done = false;
  return async (cmd, args, childEnv) => {
    if (!done && args.includes("push")) {
      done = true;
      await change();
      await git(seed, ["add", "-A"], env);
      await git(seed, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "other bot"], env);
      await git(seed, ["push", bare, "main"], env);
    }
    log.push(args.filter((a) => a !== "-C").slice(1).join(" "));
    return sh(cmd, args, childEnv);
  };
}

export async function run() {
  let fail = 0;
  const t = (name, cond) => {
    if (cond) console.log("  ok  ", name);
    else { fail += 1; console.error("  FAIL", name); }
  };
  const home = await mkdtemp(join(tmpdir(), "track-push-home-"));
  const env = { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
  const noSleep = async () => {};
  const dirs = [home];

  // 1. A concurrent push to another file: first push rejected, retry after rebase lands.
  {
    const f = await fixture(env);
    dirs.push(f.dir);
    const log = [];
    const gitWrap = concurrentGit(f.bare, f.seed, env, () => writeFile(join(f.seed, "other.txt"), "other bot\n"), log);
    const res = await pushTrackRecord({ token: TOKEN, text: "{\"rows\": [1]}\n", env, git: gitWrap, remote: f.bare, sleep: noSleep });
    const pushes = log.filter((l) => l.startsWith("push ")).length;
    const tip = await git(f.bare, ["log", "--format=%s", "main"], env);
    const stored = await git(f.bare, ["show", "main:data/private/track-record.json"], env);
    const other = await git(f.bare, ["show", "main:other.txt"], env);
    t("a rejected track record push retries after rebase and lands", res.pushed === true && pushes === 2);
    t("the retry keeps the other bot's commit and stores the new track record", tip.split("\n")[0] === "Store the private track record" && tip.includes("other bot") && stored === "{\"rows\": [1]}" && other === "other bot");
    t("the landed sha is the remote tip", res.sha === await git(f.bare, ["rev-parse", "main"], env));
    t("the reason never carries the token", !String(res.reason).includes(TOKEN));
  }

  // 2. A concurrent push to the same file: the rebase conflicts, is aborted, and the push fails.
  {
    const f = await fixture(env);
    dirs.push(f.dir);
    const log = [];
    const gitWrap = concurrentGit(f.bare, f.seed, env, () => writeFile(join(f.seed, "data/private/track-record.json"), "{\"rows\": [2]}\n"), log);
    const res = await pushTrackRecord({ token: TOKEN, text: "{\"rows\": [1]}\n", env, git: gitWrap, remote: f.bare, sleep: noSleep });
    const pushes = log.filter((l) => l.startsWith("push ")).length;
    const stored = await git(f.bare, ["show", "main:data/private/track-record.json"], env);
    t("a rebase conflict fails the push", res.pushed === false);
    t("a rebase conflict says so and that the rebase was aborted", /rebase/.test(res.reason) && /aborted/.test(res.reason));
    t("a rebase conflict does not push again", pushes === 1);
    t("a rebase conflict leaves the other bot's track record on the remote", stored === "{\"rows\": [2]}");
    t("a rebase conflict aborts the rebase", log.some((l) => l === "rebase --abort"));
  }

  // 3. Rejected on every attempt: 4 pushes, then fails as before.
  {
    const f = await fixture(env);
    dirs.push(f.dir);
    let n = 0;
    const log = [];
    const gitWrap = async (cmd, args, childEnv) => {
      if (args.includes("push")) {
        n += 1;
        await writeFile(join(f.seed, "other.txt"), `other ${n}\n`);
        await git(f.seed, ["add", "-A"], env);
        await git(f.seed, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", `other ${n}`], env);
        await git(f.seed, ["push", f.bare, "main"], env);
      }
      log.push(args.slice(2).join(" "));
      return sh(cmd, args, childEnv);
    };
    const res = await pushTrackRecord({ token: TOKEN, text: "{\"rows\": [1]}\n", env, git: gitWrap, remote: f.bare, sleep: noSleep });
    const pushes = log.filter((l) => l.startsWith("push ")).length;
    t("a push rejected every time stops after 4 attempts and fails", res.pushed === false && pushes === 4 && /^Push failed \(/.test(res.reason));
  }

  // 4. A push error that is not a rejection is not retried.
  {
    const f = await fixture(env);
    dirs.push(f.dir);
    const log = [];
    const gitWrap = async (cmd, args, childEnv) => {
      log.push(args.slice(2).join(" "));
      if (args.includes("push")) return { code: 128, err: "fatal: Authentication failed", out: "" };
      return sh(cmd, args, childEnv);
    };
    const res = await pushTrackRecord({ token: TOKEN, text: "{\"rows\": [1]}\n", env, git: gitWrap, remote: f.bare, sleep: noSleep });
    const pushes = log.filter((l) => l.startsWith("push ")).length;
    t("a push error that is not a rejection fails at once with no retry", res.pushed === false && pushes === 1 && res.reason === "Push failed (fatal: Authentication failed).");
  }

  // 5. No concurrent push: one push, as before.
  {
    const f = await fixture(env);
    dirs.push(f.dir);
    const res = await pushTrackRecord({ token: TOKEN, text: "{\"rows\": [1]}\n", env, remote: f.bare, sleep: noSleep });
    t("a clean push lands on the first try", res.pushed === true && (await git(f.bare, ["show", "main:data/private/track-record.json"], env)) === "{\"rows\": [1]}");
  }

  for (const d of dirs) await rm(d, { recursive: true, force: true });
  return fail;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const n = await run();
  if (n) process.exit(1);
}
