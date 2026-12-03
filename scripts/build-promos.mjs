// Write research/assets/public/promos.json from the published set files
// plus data/promo-sources.json. No network. No new downloads.
// The private age limit is read the same way as other read guards.
// If that file is missing, rows still carry their own price date and none are marked old.

import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildPromos } from "./lib/promos.mjs";
import { loadStaleMarket } from "./lib/stale-market.mjs";

export async function writePromoFile(root) {
  const setsDir = join(root, "research/assets/public/sets");
  const mapPath = join(root, "data/promo-sources.json");
  const outPath = join(root, "research/assets/public/promos.json");
  const files = (await readdir(setsDir)).filter((name) => name.endsWith(".json"));
  const sets = [];
  for (const file of files) {
    sets.push(JSON.parse(await readFile(join(setsDir, file), "utf8")));
  }
  const map = JSON.parse(await readFile(mapPath, "utf8"));
  const cfg = await loadStaleMarket(root);
  const doc = buildPromos(sets, {
    links: Array.isArray(map.links) ? map.links : [],
    staleDays: cfg ? cfg.unchangedDays : null,
  });
  await writeFile(outPath, JSON.stringify(doc) + "\n");
  return doc;
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const doc = await writePromoFile(root);
  const old = doc.cards.concat(doc.sealed).filter((row) => row.stale).length;
  console.log(`promos: ${doc.count} priced, ${doc.sealedCount} sealed packs, ${doc.linked} linked, as of ${doc.asOf}, ${old} older than the private limit`);
}
