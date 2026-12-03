// Write the listed missing tcgcsv daily files from the free daily archive.
// Does not call the live price API, does not dispatch a price run, and does
// not rewrite a day that is already committed.
//   node scripts/backfill-price-gaps.mjs
import { spawnSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ARCHIVE_SOURCE, GAP_DATES, archiveUrl, fillGapPrices, gapDayDocument, rowsFromPriceResults, shouldFetchArchive,
} from "./lib/price-gap-archive.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DAY_DIR = join(ROOT, "data/history/tcgcsv-daily");
const MIN_PRICED = 10000;
const UA = "CatchEm/1.0 (catchemtcg.com; tcgcsv archive day backfill)";
const FETCH_MS = 20000;

function pull(url, opts = {}) {
  return fetch(url, {
    ...opts,
    signal: AbortSignal.timeout(FETCH_MS),
    headers: { "user-agent": UA, ...(opts.headers || {}) },
  });
}

function knownPriceIds() {
  const list = spawnSync("git", ["ls-tree", "-r", "--name-only", "HEAD", "data/history/tcgcsv-daily"], { cwd: ROOT, encoding: "utf8" });
  if (list.status !== 0) throw new Error(list.stderr || "could not list daily files");
  const paths = list.stdout.split("\n").filter((path) => /\/\d{4}-\d{2}-\d{2}\.json$/.test(path));
  const ids = new Set();
  for (const path of paths) {
    const shown = spawnSync("git", ["show", `HEAD:${path}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (shown.status !== 0) throw new Error(shown.stderr || `could not read ${path}`);
    const re = /"id":(\d+)/g;
    let match;
    while ((match = re.exec(shown.stdout))) ids.add(Number(match[1]));
  }
  return ids;
}

function dayExists(date) {
  const probe = spawnSync("git", ["cat-file", "-e", `HEAD:data/history/tcgcsv-daily/${date}.json`], { cwd: ROOT });
  return probe.status === 0;
}

async function robotsAllowArchive() {
  const res = await pull("https://tcgcsv.com/robots.txt");
  if (!res.ok) return false;
  const text = await res.text();
  if (/disallow:\s*\/archive/i.test(text)) return false;
  return /allow:\s*\/\s*$/im.test(text);
}

async function archiveStatus(url) {
  const res = await pull(url, { method: "HEAD" });
  return res.status;
}

async function download(url, dest) {
  const res = await pull(url);
  if (!shouldFetchArchive(res.status)) return res.status;
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(dest, buf);
  return res.status;
}

function extractCategory(archivePath, dest, date) {
  const code = `
import py7zr, sys
src, dest, prefix = sys.argv[1], sys.argv[2], sys.argv[3]
with py7zr.SevenZipFile(src, "r") as z:
    names = [n for n in z.getnames() if n.startswith(prefix) and n.endswith("/prices")]
    if not names:
        sys.exit(2)
    z.extract(targets=names, path=dest)
print(len(names))
`;
  const result = spawnSync("python3", ["-c", code, archivePath, dest, `${date}/3/`], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "archive extract failed").slice(0, 400));
  }
  return Number(String(result.stdout || "").trim().split("\n").pop());
}

async function readExtracted(dest, date) {
  const root = join(dest, date, "3");
  const groups = await readdir(root);
  const results = [];
  for (const group of groups) {
    const raw = await readFile(join(root, group, "prices"), "utf8");
    const doc = JSON.parse(raw);
    if (Array.isArray(doc.results)) results.push(...doc.results);
  }
  return results;
}

async function main() {
  if (!await robotsAllowArchive()) throw new Error("tcgcsv robots.txt does not allow the archive path");
  const cache = process.env.PRICE_GAP_CACHE || join(tmpdir(), "price-gap-cache");
  await mkdir(cache, { recursive: true });
  const allow = knownPriceIds();
  if (allow.size < MIN_PRICED) throw new Error(`known price ids ${allow.size} is below ${MIN_PRICED}`);
  console.log(`known price ids ${allow.size}`);
  const skipped = [];
  for (const date of GAP_DATES) {
    const rel = `data/history/tcgcsv-daily/${date}.json`;
    if (dayExists(date)) {
      skipped.push(`${date} already committed, left as is`);
      continue;
    }
    const url = archiveUrl(date);
    const status = await archiveStatus(url);
    if (!shouldFetchArchive(status)) {
      skipped.push(`${date} archive HTTP ${status}, left as a gap`);
      continue;
    }
    const archivePath = join(cache, `${date}.ppmd.7z`);
    const got = await download(url, archivePath);
    if (!shouldFetchArchive(got)) {
      skipped.push(`${date} archive HTTP ${got}, left as a gap`);
      continue;
    }
    const extractDir = join(cache, date);
    await mkdir(extractDir, { recursive: true });
    const files = extractCategory(archivePath, extractDir, date);
    const results = await readExtracted(extractDir, date);
    const incoming = rowsFromPriceResults(results, allow);
    const filled = fillGapPrices([], incoming, date);
    if (!filled.ok) {
      skipped.push(`${date} ${filled.reason}, left as a gap`);
      continue;
    }
    if (filled.added.length < MIN_PRICED) {
      skipped.push(`${date} archive had ${filled.added.length} priced rows after the known-id filter (files ${files}), left as a gap`);
      continue;
    }
    const bad = filled.added.find((row) => row.source !== ARCHIVE_SOURCE || !GAP_DATES.includes(row.date));
    if (bad) throw new Error(`${date} row failed the source and date check`);
    const doc = gapDayDocument(date, filled.prices);
    await mkdir(DAY_DIR, { recursive: true });
    const dest = join(DAY_DIR, `${date}.json`);
    await writeFile(dest, JSON.stringify(doc), { flag: "wx" });
    console.log(`wrote ${rel} priced ${doc.counts.priced} source ${doc.source} feed ${doc.feed}`);
  }
  for (const line of skipped) console.log(`skip ${line}`);
}

if (process.argv[1] && process.argv[1].endsWith("backfill-price-gaps.mjs")) {
  main().catch((error) => {
    console.error(String(error && error.stack || error));
    process.exit(1);
  });
}
