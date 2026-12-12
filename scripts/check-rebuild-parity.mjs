// Fails when the evening pre-check rebuild (scripts/nightly-rebuild.sh) no
// longer runs the same builders, in the same order, as the price run's
// "Rebuild outputs on today's day" step. A pre-check that rebuilds something
// else would pass a board the nightly then withholds (Dec 11, 2026).
//   node scripts/check-rebuild-parity.mjs
import { readFile } from "node:fs/promises";

const STEP = /^\s*step\s+([A-Za-z0-9._-]+\.mjs)\s*$/;

export function stepsOf(text) {
  return String(text).split("\n").map((l) => l.match(STEP)?.[1]).filter(Boolean);
}

export function workflowRebuildSteps(yml) {
  const lines = String(yml).split("\n");
  const at = lines.findIndex((l) => /^\s*- name: Rebuild outputs on today's day/.test(l));
  if (at < 0) return [];
  const out = [];
  for (let i = at + 1; i < lines.length; i += 1) {
    if (/^\s*- name: /.test(lines[i])) break;
    const m = lines[i].match(STEP);
    if (m) out.push(m[1]);
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("check-rebuild-parity.mjs")) {
  const yml = await readFile(new URL("../.github/workflows/update-sealed-prices.yml", import.meta.url), "utf8");
  const sh = await readFile(new URL("./nightly-rebuild.sh", import.meta.url), "utf8");
  const a = workflowRebuildSteps(yml);
  const b = stepsOf(sh);
  if (!a.length || JSON.stringify(a) !== JSON.stringify(b)) {
    console.error("rebuild parity: the pre-check rebuild does not match the price run");
    console.error("  price run: " + a.join(", "));
    console.error("  pre-check: " + b.join(", "));
    process.exit(1);
  }
  console.log("rebuild parity: " + a.length + " steps match the price run");
}
