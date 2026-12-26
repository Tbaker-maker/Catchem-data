// Writes data/derived/packs-ripped.json. Reads private pop the same way the
// PPP collector does, and a private capture range. Raw pop stays out of the file.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPacksRipped } from "./lib/packs-ripped.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}

function popItems(history) {
  const items = history && history.items && typeof history.items === "object" ? history.items : null;
  if (!items) return [];
  return Object.keys(items).map((id) => ({ id, name: id, snaps: Array.isArray(items[id]) ? items[id] : [] }));
}

const captureDoc = await readJson(join(ROOT, "data/private/ppp-reads/packs-capture.json"))
  || await readJson(join(ROOT, "..", "catchem-data-private", "data/private/ppp-reads/packs-capture.json"));
const pop = await readJson(join(ROOT, "data/private/ppp-reads/pop-history.json"))
  || await readJson(join(ROOT, "..", "catchem-data-private", "data/private/ppp-reads/pop-history.json"));

const doc = buildPacksRipped({
  asOf: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()),
  capture: captureDoc && captureDoc.capture,
  minGraded: captureDoc && captureDoc.minGraded,
  items: popItems(pop),
});
const text = JSON.stringify(doc, null, 2) + "\n";
if (/"graders"|"total_population"|"gem_rate"/.test(text)) {
  console.error("refusing to write packs-ripped.json: raw pop keys slipped through");
  process.exit(1);
}
const out = join(ROOT, "data/derived/packs-ripped.json");
await mkdir(dirname(out), { recursive: true });
await writeFile(out, text);
console.log("wrote " + out + " published=" + doc.published + " rows=" + doc.rows.length);
