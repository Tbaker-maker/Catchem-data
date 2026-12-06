// Chain-linked value-weighted index for the public bundle (set and artist lines).
// Each day's link is (sum of today's prices) / (sum of the same cards' prices on
// the last real day on the line), over cards with a price on BOTH days. A dearer
// card has a bigger say, the way a collection's value moves. The daily TCGCSV
// files do not mark a repeated price as carried forward, so every card with a
// price on both days is used (a repeated value is a real published price).
// Every calendar day from the first to the last price day gets a point.
// A day with no file, or fewer than MIN_LINKS cards priced on it and on the
// last day on the line, is a gap: v is null and nothing is carried forward.
// So is a thin day, with under 60% of a usual day's priced members.
// The catalog gap days are left out by default. A price on those days
// is an archive fill, not a catalog day. v stays null and the level is not
// carried across them. Nov 1 to Nov 5 are the same kind of file as the five
// September and October gaps: every row is the tcgcsv archive, and the
// nights on either side are observed catalog days. A caller can pass gapDays
// to replace that list. Pass gapDays: [] to keep every dated price.
export const CATALOG_GAP_DAYS = ["2026-09-28", "2026-09-30", "2026-10-01", "2026-10-02", "2026-10-04", "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"];
// The level is kept unrounded between days; only the published value is rounded.
// A small group (a set with only 4 sealed products) needs links from most of its
// members, not a flat 8: the bar is 60% of the priced members, at least 2, at most 8.
export const MIN_LINKS = 8;
export const MIN_PRICE = 0.01;
export const METHOD = "value-weighted";

const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

export function indexLine(list, opts = {}) {
  const gapSet = new Set(opts.gapDays === undefined ? CATALOG_GAP_DAYS : opts.gapDays);
  const maps = (list || []).map((it) => new Map((it.hist || []).filter((pt) => !gapSet.has(String(pt[0]))).map((pt) => [pt[0], pt[1]])));
  const priced = [...new Set(maps.flatMap((m) => [...m.keys()]))].sort();
  const empty = { points: [], cards: 0, links: 0, gaps: 0 };
  if (priced.length < 2) return { ...empty, points: priced.map((d) => ({ d, v: null, n: 0 })) };
  const members = maps.filter((m) => m.size > 0).length;
  const minLinks = Math.max(2, Math.min(MIN_LINKS, Math.ceil(members * 0.6)));
  // The line starts on the first day enough members are priced to link from.
  // A day where only one or two members have a price cannot anchor the chain.
  // A thin day is a partial file: under the same 60% share of a usual day's
  // priced members. It is a gap, so a few hundred cards cannot move a basket of
  // thousands and carry that level forward.
  const dayCount = new Map(priced.map((d) => [d, maps.filter((m) => Number(m.get(d)) > 0).length]));
  const counts = [...dayCount.values()].sort((a, b) => a - b);
  const usual = counts[Math.floor(counts.length / 2)] || 0;
  const thin = (d) => (dayCount.get(d) || 0) < usual * 0.6;
  const first = priced.find((d) => !thin(d) && maps.filter((m) => Number(m.get(d)) >= MIN_PRICE).length >= minLinks) || priced[0];
  const start = Date.parse(`${first}T00:00:00Z`);
  const end = Date.parse(`${priced[priced.length - 1]}T00:00:00Z`);
  const used = new Set();
  const points = [{ d: first, v: 100, n: 0 }];
  let level = 100;
  let from = first; // last day on the line; a move is only ever measured from a real price day
  let links = 0;
  let gaps = 0;
  for (let t = start + DAY; t <= end; t += DAY) {
    const day = iso(t);
    let sumA = 0;
    let sumB = 0;
    const ids = [];
    maps.forEach((m, i) => {
      const a = Number(m.get(from));
      const b = Number(m.get(day));
      if (a >= MIN_PRICE && b > 0) { sumA += a; sumB += b; ids.push(i); }
    });
    if (ids.length < minLinks || !(sumA > 0) || thin(day)) {
      points.push({ d: day, v: null, n: ids.length });
      gaps += 1;
      continue;
    }
    level *= sumB / sumA;
    ids.forEach((i) => used.add(i));
    links += 1;
    points.push({ d: day, v: Math.round(level * 10) / 10, n: ids.length, ...(from !== iso(t - DAY) ? { from } : {}) });
    from = day;
  }
  return { points, cards: used.size, links, gaps };
}
