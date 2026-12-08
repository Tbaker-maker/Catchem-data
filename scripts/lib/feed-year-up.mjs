// Share of "up over the past year" reads allowed in a mixed feed lead.
// The number lives in catchem-data-private (config/feed-year-up.json).
// This file never stores it. A missing or invalid file returns null.
// The publish gate then keeps year-up reads out of the lead.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function validYearUpCap(cfg) {
  const maxYearUpShare = Number(cfg?.maxYearUpShare);
  if (!(maxYearUpShare > 0) || !(maxYearUpShare < 1)) return null;
  return { maxYearUpShare };
}

export async function loadYearUpCap(root = ROOT) {
  const candidates = [
    process.env.FEED_YEAR_UP_FILE,
    join(root, "..", "catchem-data-private", "config", "feed-year-up.json"),
  ].filter(Boolean);
  for (const path of candidates) {
    try {
      const cfg = validYearUpCap(JSON.parse(await readFile(path, "utf8")));
      if (cfg) return cfg;
    } catch { /* next place */ }
  }
  const token = process.env.PRIVATE_DATA_TOKEN || "";
  if (!token) return null;
  try {
    const res = await fetch("https://api.github.com/repos/Tbaker-maker/catchem-data-private/contents/config/feed-year-up.json", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw", "User-Agent": "catchem-feed-year-up" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    return validYearUpCap(await res.json());
  } catch {
    return null;
  }
}
