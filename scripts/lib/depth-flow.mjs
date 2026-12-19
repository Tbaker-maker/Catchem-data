// scripts/lib/depth-flow.mjs — bounded recent window and minimum starting base
// for depthReads listing flow in compute-derived.mjs.
//
// Comparing the latest snapshot against the earliest snapshot since CLEAN_CUT
// produced four-digit percentages (e.g. Mega Forces Tin: 3 listings on
// 2026-09-21 to 107 on 2026-12-18 = 3467%), tripping the 1000% schema guard.
// Bounding the comparison to a recent window and requiring a minimum starting
// base keeps flow reads grounded in real shelf movement and falls back to
// calibrating instead of clamping.

export const FLOW_WINDOW_DAYS = 30;
export const MIN_FLOW_BASE = 10;
export const MIN_FLOW_DAYS = 3;

const DAY_MS = 86400000;

function dayMs(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return NaN;
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function computeDepthFlow(
  rows,
  {
    cleanCut = "2026-08-18",
    windowDays = FLOW_WINDOW_DAYS,
    minBase = MIN_FLOW_BASE,
    minDays = MIN_FLOW_DAYS,
  } = {},
) {
  const clean = (rows || [])
    .filter((r) => r && typeof r.date === "string" && r.date >= cleanCut && Number.isFinite(Number(r.listingCount)))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  if (clean.length < minDays) return { state: "calibrating", days: clean.length };

  const latestMs = dayMs(clean[clean.length - 1].date);
  const cutoffMs = Number.isFinite(latestMs) ? latestMs - windowDays * DAY_MS : -Infinity;
  const win = clean.filter((r) => {
    const ms = dayMs(r.date);
    return Number.isFinite(ms) && ms >= cutoffMs;
  });

  if (win.length < minDays) return { state: "calibrating", days: win.length };

  const a = Number(win[0].listingCount);
  const b = Number(win[win.length - 1].listingCount);
  if (!(a >= minBase)) return { state: "calibrating", days: win.length };

  const d = (b - a) / a;
  return {
    state: d <= -0.05 ? "draining" : d >= 0.05 ? "building" : "flat",
    pct: Math.round(d * 100),
    days: win.length,
  };
}
