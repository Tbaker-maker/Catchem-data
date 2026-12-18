// Discord sealed pick: an undefined spread drops the percentage and keeps the post.
// Runs send-discord-alerts in a throwaway copy, with no webhook, so the real checkout is not written.
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

async function previewFor(edit) {
  const dir = await mkdtemp(join(tmpdir(), "discord-spread-"));
  try {
    await mkdir(join(dir, "research/pulse"), { recursive: true });
    await cp(join(ROOT, "scripts"), join(dir, "scripts"), { recursive: true });
    await cp(join(ROOT, "data"), join(dir, "data"), { recursive: true });
    const derivedPath = join(dir, "data/derived-insights.json");
    const derived = JSON.parse(await readFile(derivedPath, "utf8"));
    edit(derived);
    await writeFile(derivedPath, JSON.stringify(derived));
    const env = { ...process.env };
    delete env.DISCORD_WEBHOOK_URL;
    delete env.CREATOR_WEBHOOKS_JSON;
    const r = spawnSync("node", ["scripts/send-discord-alerts.mjs"], { cwd: dir, env, encoding: "utf8", timeout: 60000 });
    const preview = JSON.parse(await readFile(join(dir, "research/pulse/discord-embed-preview.json"), "utf8"));
    return { status: r.status, text: preview.embeds[0].description, out: `${r.stdout || ""}${r.stderr || ""}` };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function run() {
  let fail = 0;
  const t = (name, cond, detail = "") => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}${detail ? ": " + detail : ""}`); }
  };

  const missing = await previewFor((derived) => {
    const sealed = derived.dailyThree?.sealed;
    if (sealed) delete sealed.spreadPct;
  });
  const sealedLine = (missing.text.split("\n").find((line) => line.includes("**SEALED**")) || "");
  t("missing spread still writes the preview", missing.status === 0, missing.out.slice(-200));
  t("missing spread keeps the sealed pick", sealedLine.includes("**SEALED**") && /\$\d/.test(sealedLine), sealedLine);
  t("missing spread drops the percentage clause", !/asking /.test(sealedLine) && !/NaN/.test(missing.text), sealedLine);

  const finite = await previewFor((derived) => {
    if (derived.dailyThree?.sealed) derived.dailyThree.sealed.spreadPct = -12;
  });
  const finiteLine = finite.text.split("\n").find((line) => line.includes("**SEALED**")) || "";
  t("a finite spread still prints the asking percentage", /asking 12% less than TCGplayer/.test(finiteLine), finiteLine);

  return fail;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const n = await run();
  process.exit(n === 0 ? 0 : 1);
}
