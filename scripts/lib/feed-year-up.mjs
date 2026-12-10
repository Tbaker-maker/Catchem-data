// Share of "up over the past year" reads allowed in a mixed feed lead.
// The number lives in catchem-data-private (config/feed-year-up.json).
// This file never stores it. A missing or invalid file falls back to
// the last known good value (lib/last-good.mjs) with a loud warning, so
// a config accident cannot silently set the cap to zero and empty the
// lead of past-year reads. Only when no good copy exists anywhere does
// this return null, and the publish gate then keeps year-up reads out
// of the lead.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { recallLastGood, rememberLastGood } from "./last-good.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function validYearUpCap(cfg) {
  const maxYearUpShare = Number(cfg?.maxYearUpShare);
  if (!(maxYearUpShare > 0) || !(maxYearUpShare < 1)) return null;
  return { maxYearUpShare };
}

let lastGoodYearUpCap = null;

export function clearYearUpLastGood() {
  lastGoodYearUpCap = null;
}

export async function loadYearUpCap(root = ROOT) {
  const candidates = [
    process.env.FEED_YEAR_UP_FILE,
    join(root, "..", "catchem-data-private", "config", "feed-year-up.json"),
  ].filter(Boolean);
  let cfg = null;
  for (const path of candidates) {
    try {
      cfg = validYearUpCap(JSON.parse(await readFile(path, "utf8")));
      if (cfg) break;
    } catch { /* next place */ }
  }
  if (!cfg) {
    const token = process.env.PRIVATE_DATA_TOKEN || "";
    if (token) {
      try {
        const res = await fetch("https://api.github.com/repos/Tbaker-maker/catchem-data-private/contents/config/feed-year-up.json", {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw", "User-Agent": "catchem-feed-year-up" },
          signal: AbortSignal.timeout(20000),
        });
        if (res.ok) cfg = validYearUpCap(await res.json());
      } catch { /* fall through to the last good copy */ }
    }
  }
  if (cfg) {
    lastGoodYearUpCap = cfg;
    await rememberLastGood(root, "feed-year-up", cfg);
    return cfg;
  }
  const fallback = lastGoodYearUpCap || (await recallLastGood(root, "feed-year-up", validYearUpCap));
  if (fallback) {
    console.error("WARNING: feed year-up config not loaded (missing or invalid in catchem-data-private). Using the last known good cap, so past-year reads keep their share of the lead tonight.");
    return fallback;
  }
  console.error("WARNING: feed year-up config not loaded and no last known good copy is on file. The publish gate will keep year-up reads out of the lead tonight.");
  return null;
}
