// Card Rating: a factual comparison of one card against similar cards.
// Grows out of the IR watchlist (scripts/lib/ir-cycle.mjs). Every factor is
// 0 to 1 and comes from files on disk: TCGplayer market prices (nightly
// buckets plus hist-long), card-variants.json, search-lite.json, eBay sealed
// listings counted, tonight's reads. Nothing is estimated or filled.
// Wording is factual only. This is not advice.
import { banGuard } from "./copy-rules.mjs";
import { series, priceAt, trend, range, rangePos, stageValue, setListings, days } from "./ir-cycle.mjs";
import { popularity, monName, popShare, popBand } from "./popular-pokemon.mjs";
import { tcgAmount } from "./card-face.mjs";
import { illustratorCredit } from "./illustrator-credit.mjs";

// Weights add to 100. A factor with no data is left out and the rest are
// rescaled, so a missing fact never counts as good or bad. The weights and the
// verdict bands live in catchem-data-private (model-spec/spec.json) and are set
// at build time by applyModelSpec. With no spec the rating is not built.
export const RATING_FACTORS = ["peer", "popularity", "scarcity", "pull", "demand", "age", "artist", "range"];
export const RATING_WEIGHTS = {};
export const RATING_BANDS = { below: null, above: null };
export function validRatingWeights(w) {
  return Boolean(w) && RATING_FACTORS.every((k) => typeof w[k] === "number" && w[k] >= 0) && Object.keys(w).every((k) => RATING_FACTORS.includes(k)) && RATING_FACTORS.reduce((a, k) => a + w[k], 0) === 100;
}
export function setRatingSpec(s) {
  for (const k of Object.keys(RATING_WEIGHTS)) delete RATING_WEIGHTS[k];
  RATING_BANDS.below = null; RATING_BANDS.above = null;
  const ok = s && validRatingWeights(s.weights) && s.below > 0 && s.below < 1 && s.above > 1;
  if (!ok) return false;
  Object.assign(RATING_WEIGHTS, s.weights);
  RATING_BANDS.below = s.below; RATING_BANDS.above = s.above;
  return true;
}
export const ratingSpecReady = () => validRatingWeights(RATING_WEIGHTS) && RATING_BANDS.below > 0 && RATING_BANDS.above > 0;
export const FACTOR_LABEL = { peer: "Price vs similar cards", popularity: "Popularity", scarcity: "How rare this version is", pull: "Pull rate", demand: "Recent demand", age: "Age", artist: "Artist", range: "Price vs its own history" };

export const MIN_PEERS = 5;
// A price more than 10x away from its peer median, with its own recent history
// not backing it (ownHistoryBacks), is held back for a check,
// never shown as a verdict or used in a read.
export const CHECK = 10;

// A chase card sits far above its rarity peers by design, so a high peer gap
// alone never holds a price. It is held only when its own recent history does
// not back it: too few nightly prices in the last OWN_DAYS days, or the latest
// price far from the median of the nights before it.
export const OWN_DAYS = 30;
export const OWN_MIN = 7;
export const OWN_BAND = 2;
export function ownHistoryBacks(pts, today) {
  if (!Array.isArray(pts) || !today) return false;
  const from = addDaysIso(today, -OWN_DAYS);
  const recent = pts.filter((p) => p && p[0] >= from && p[0] <= today && Number(p[1]) > 0);
  if (recent.length < OWN_MIN) return false;
  const last = Number(recent[recent.length - 1][1]);
  const med = median(recent.slice(0, -1).map((p) => Number(p[1])));
  if (!(med > 0)) return false;
  const r = last / med;
  return r <= OWN_BAND && r >= 1 / OWN_BAND;
}
export const NOT_FAIR = "Not enough similar cards for a fair comparison";

// Card type from data/card-attrs.json sc, via the tcgcsv catalogue map.
// Unknown stays its own pool. It is never folded into Pokemon.
export function cardRole(sc) {
  const s = String(sc || "");
  if (s === "Pokémon" || s === "Pokemon") return "pokemon";
  if (s === "Trainer") return "trainer";
  if (s === "Energy") return "energy";
  return "unknown";
}
export function rolesFromCatalogue(map, attrs) {
  const roles = new Map();
  for (const m of map?.mapped || []) {
    if (!m?.id) continue;
    roles.set(String(m.id), cardRole(attrs?.cards?.[m.catalogueId]?.sc));
  }
  return roles;
}
function roleOf(id, roles) {
  const r = roles?.get?.(String(id || ""));
  return r === "pokemon" || r === "trainer" || r === "energy" ? r : "unknown";
}
function peerNames(g, role) {
  if (role !== "pokemon" && role !== "trainer" && role !== "energy") return { groupLabel: g.label, groupOne: g.one };
  const word = role === "pokemon" ? "Pokemon" : role === "trainer" ? "Trainer" : "Energy";
  const groupLabel = /\bcards$/.test(g.label) ? g.label.replace(/\bcards$/, word + " cards") : `${g.label} (${word})`;
  const groupOne = /\bcard$/.test(g.one) ? g.one.replace(/\bcard$/, word + " card") : `${g.one} (${word})`;
  return { groupLabel, groupOne };
}
// English Gold Trainers trade below Gold Pokemon as a class. No "priced below" verdict or read.
function englishGoldTrainer(group, role, setName) {
  return group === "gold" && role === "trainer" && !/japanese|japan/i.test(String(setName || ""));
}

const LOWR = new Set(["Common", "Uncommon", "Promo", ""]);
const WOTC_END = "2003-06-01";
const EX_START = "2003-06-01";
const EX_END = "2007-06-01";

// Groups, first match wins. Each has its own peer set and read path.
export const GROUPS = [
  // Public labels name each card's own rarity or variant tag. Never an IR or SIR equivalent.
  { key: "tagteam-alt", label: "Tag Team (Alternate Art) cards", one: "Tag Team (Alternate Art)", tag: "Tag Team (Alternate Art)", test: (c) => c.tags.has("Tag Team (Alternate Art)") || (c.tags.has("Tag Team") && c.tags.has("Alternate Art")) },
  { key: "tagteam", label: "Tag Team cards", one: "Tag Team", tag: "Tag Team", test: (c) => c.tags.has("Tag Team") && !LOWR.has(c.rarity) },
  { key: "swsh-alt", label: "Alternate Art cards", one: "Alternate Art", tag: "Alternate Art", test: (c) => c.tags.has("Alternate Art") && c.release >= "2020-02" && c.release < "2023-03" },
  { key: "tg", label: "Trainer Gallery cards", one: "Trainer Gallery", tag: "Trainer Gallery", test: (c) => c.tags.has("Trainer Gallery") },
  { key: "gg", label: "Galarian Gallery cards", one: "Galarian Gallery", tag: "Galarian Gallery", test: (c) => c.tags.has("Galarian Gallery") },
  { key: "sir", label: "Special Illustration Rares", one: "Special Illustration Rare", rarity: "Special Illustration Rare", test: (c) => c.rarity === "Special Illustration Rare" },
  { key: "ir", label: "Illustration Rares", one: "Illustration Rare", rarity: "Illustration Rare", test: (c) => c.rarity === "Illustration Rare" },
  { key: "gold-star", label: "Gold Star cards", one: "Gold Star card", test: (c) => / Star\b/.test(c.name) && !/Prism Star|Black Star|Team Star|Star Piece|Grey Star/i.test(c.name) && c.release >= EX_START && c.release < EX_END && c.rarity === "Ultra Rare" },
  { key: "shining", label: "Shining cards", one: "Shining card", test: (c) => /^Shining /.test(c.name) && c.release < WOTC_END && !LOWR.has(c.rarity) },
  { key: "prism", label: "Prism Star cards", one: "Prism Star card", test: (c) => c.tags.has("Prism Star") },
  { key: "radiant", label: "Radiant cards", one: "Radiant card", test: (c) => c.tags.has("Radiant") },
  { key: "gold", label: "Gold cards", one: "Gold card", test: (c) => c.tags.has("Gold") },
  { key: "ex-era-ex", label: "EX-era ex cards", one: "EX-era ex card", test: (c) => / ex\b/.test(c.name) && c.release >= EX_START && c.release < EX_END && c.rarity === "Ultra Rare" },
  { key: "wotc-holo", label: "vintage WOTC holos", one: "vintage WOTC holo", test: (c) => c.release < WOTC_END && c.rarity === "Holo Rare" && !/promo/i.test(c.set) },
];
// 1st Editions are priced as their own printing, against other 1st Edition WOTC holos.
export const FIRST_ED = { key: "first-ed", label: "1st Edition WOTC holos", one: "1st Edition WOTC holo" };
export const PRINT_WINDOW = new Set(["ir", "sir", "tg", "gg", "swsh-alt", "tagteam-alt", "tagteam", "radiant", "gold"]);

const median = (a) => { const b = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); const m = b.length >> 1; return b.length ? (b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2) : null; };
const clamp = (x) => Math.max(0, Math.min(1, x));
// Percentile rank of x inside list (0 lowest, 1 highest).
const pctRank = (list, x) => { if (!list.length) return null; let below = 0; for (const v of list) if (v < x) below++; return below / Math.max(1, list.length - 1); };
export const bandOf = (w) => popBand(w);

// Peer value: half the peer median scores 0.75, double scores 0.25.
export function peerValue(price, med) {
  if (!(price > 0) || !(med > 0)) return null;
  return clamp(0.5 - Math.log2(price / med) / 4);
}
export function verdictOf(ratio) {
  if (ratio == null) return null;
  if (!ratingSpecReady()) return null;
  if (ratio <= RATING_BANDS.below) return "Priced below similar cards";
  if (ratio >= RATING_BANDS.above) return "Priced above similar cards";
  return "Priced in line with similar cards";
}

// Artist premium from our data: for each artist, the median of (card price /
// median price of same set and rarity), over cards in sets with 5+ peers.
export function artistPremiums(cards, minCards = 8) {
  const bySR = new Map();
  for (const c of cards) { const k = c.setSlug + "|" + c.rarity; if (!bySR.has(k)) bySR.set(k, []); bySR.get(k).push(c.price); }
  const med = new Map([...bySR].map(([k, a]) => [k, a.length >= 5 ? median(a) : null]));
  const byArtist = new Map();
  for (const c of cards) {
    const m = med.get(c.setSlug + "|" + c.rarity);
    if (!c.artist || !m) continue;
    if (!byArtist.has(c.artist)) byArtist.set(c.artist, []);
    byArtist.get(c.artist).push(c.price / m);
  }
  const out = new Map();
  for (const [a, xs] of byArtist) if (xs.length >= minCards) out.set(a, { premium: median(xs), n: xs.length });
  const all = [...out.values()].map((x) => x.premium);
  for (const v of out.values()) v.v = pctRank(all, v.premium);
  return out;
}

// Scarcity of the treatment for one Pokémon.
export function scarcity(card, byMon) {
  const list = byMon.get(card.mon) || [];
  if (!card.mon || list.length < 1) return null;
  const same = list.filter((c) => c.group === card.group);
  const commons = list.filter((c) => c.rarity === "Common" || c.rarity === "Uncommon").length;
  const first = same.every((c) => c.release >= card.release);
  const v = 0.4 * (first ? 1 : 0) + 0.4 * (1 - Math.min(same.length - 1, 9) / 9) + 0.2 * (list.length ? commons / list.length : 0);
  return { v: clamp(v), total: list.length, same: same.length, commons, first };
}

export function weeksUp(pts, end, n = 12) {
  let up = 0, seen = 0;
  for (let i = 0; i < n; i++) {
    const a = priceAt(pts, new Date(Date.parse(end) - (i + 1) * 7 * 86400000).toISOString().slice(0, 10));
    const b = priceAt(pts, new Date(Date.parse(end) - i * 7 * 86400000).toISOString().slice(0, 10));
    if (!a || !b) continue;
    seen++;
    if (b[1] > a[1]) up++;
  }
  return seen >= 6 ? { up, of: seen } : null;
}

const MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dl = (d) => (/^\d{4}-\d{2}-\d{2}/.test(String(d || "")) ? `${MONS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}` : "");
const title = (s) => String(s || "").replace(/\b([a-z])/g, (m) => m.toUpperCase());
const POP_LABEL = { headliner: "Fan favourite", eeveelution: "Eeveelution", gen1: "Gen 1", starter: "Starter", popular: "Popular Pokémon" };
const pctTxt = (n) => (n > 0 ? `up ${n}%` : n < 0 ? `down ${Math.abs(n)}%` : "flat");

// rows: nightly bucket rows. longRows: hist-long map. variants: card-variants cards map.
// searchMons: Map mon -> count of catalogue rows in search. readHits: Map id -> count of tonight's streak/climb reads.
// Generation of a card, from its TCGplayer set name, else its release date.
export function eraOfCard(c) {
  const s = String(c.set || "");
  if (/^ME\b|^MEE?\d*:/.test(s)) return "Mega Evolution";
  if (/^SVE?\d*:|^SV\b/.test(s)) return "Scarlet & Violet";
  if (/^SWSH/.test(s)) return "Sword & Shield";
  if (/^SM\b/.test(s)) return "Sun & Moon";
  if (/^XY\b/.test(s)) return "XY";
  if (/^BW\b/.test(s)) return "Black & White";
  const r = String(c.release || "");
  if (r < "2003-06-01") return "WOTC";
  if (r < "2007-06-01") return "EX";
  if (r < "2011-04-01") return "Diamond & Pearl to Call of Legends";
  if (r < "2023-03-31" && r >= "2020-02-07") return "Sword & Shield";
  if (r >= "2017-02-03" && r < "2020-02-07") return "Sun & Moon";
  if (r >= "2014-02-05" && r < "2017-02-03") return "XY";
  if (r >= "2023-03-31") return "Scarlet & Violet";
  return "Other";
}
const slugify = (s) => String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Pull-rate bands: per rarity (and tag), sets sorted by their stated rate; a new band
// starts where the next rate is more than 1.25x the last, or 1.5x the band's lowest. Sourced rows only.
export const BAND_GAP = 1.25;
// A band never spans more than 1.5x from its lowest rate to its highest.
export const BAND_SPAN = 1.5;
export function pullBands(prRows = []) {
  const by = new Map();
  for (const r of prRows) { const k = r.rarity + "|" + (r.tag || ""); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  const out = new Map();
  for (const [k, rs] of by) {
    rs.sort((a, b) => a.pct - b.pct);
    let band = 0, prev = null, lo = null;
    const bands = [];
    for (const r of rs) {
      if (prev != null && (r.pct > prev * BAND_GAP || r.pct > bands[band].lo * BAND_SPAN)) band++;
      if (!bands[band]) bands[band] = { lo: r.pct, hi: r.pct, sets: [] };
      bands[band].hi = r.pct; bands[band].sets.push(r);
      prev = r.pct; void lo;
    }
    bands.forEach((b, i) => { for (const r of b.sets) out.set(r.setSlug + "|" + k, { band: i, lo: b.lo, hi: b.hi, pct: r.pct, ci95: r.ci95 ?? null, samplePacks: r.samplePacks ?? null, url: r.sourceUrl, published: r.published, article: r.articleRarity }); });
  }
  return out;
}
const PR_TAG = { tg: "Trainer Gallery", gg: "Galarian Gallery", "swsh-alt": "Alternate Art", gold: "Gold", radiant: "Radiant" };

// Pull rate, only where data/pull-rates-published.json has a published figure for the set and rarity.
// pulls: Map "setSlug|rarity" -> { oneIn, perCard, cards, source, url }. v = share of rated
// set-and-rarity pairs of the same rarity with easier per-card odds (harder pull, higher bar).
export function pullFactor(c, pulls) {
  const k = pulls?.get(`${c.setSlug}|${c.rarity}`) || (/^GG\d/i.test(String(c.num || "")) ? pulls?.get(`${c.setSlug}|Galarian Gallery`) : null);
  if (!k) return null;
  const same = [...pulls.values()].filter((x) => x.rarity === k.rarity).map((x) => x.perCard);
  if (same.length < 3) return { v: 0.5, k };
  const below = same.filter((x) => x < k.perCard).length, eq = same.filter((x) => x === k.perCard).length;
  return { v: Math.round(((below + eq / 2) / same.length) * 100) / 100, k };
}
// doc: data/pull-rates.json (the one pull-rate file). Untagged rows key on set and rarity;
// Galarian Gallery rows key on "Galarian Gallery" for GG-numbered cards. A row's pct is per pack.
export function pullTable(doc, rows) {
  const count = new Map();
  for (const r of rows || []) if (r.kind === "single" && r.setSlug) {
    const key = `${r.setSlug}|${/^GG\d/i.test(String(r.num || "")) ? "Galarian Gallery" : r.rarity}`;
    count.set(key, (count.get(key) || 0) + 1);
  }
  const out = new Map();
  for (const x of doc?.rows || []) {
    const rar = x.tag === "Galarian Gallery" ? "Galarian Gallery" : x.tag ? null : x.rarity;
    if (!rar || !(x.pct > 0)) continue;
    const key = `${x.setSlug}|${rar}`, n = count.get(key);
    if (!n || out.has(key)) continue;
    const oneIn = Math.round(100 / x.pct);
    out.set(key, { rarity: rar, oneIn, cards: n, perCard: Math.round(oneIn * n), source: x.sourceName || (/tcgplayer\.com/.test(x.sourceUrl || "") ? "TCGplayer" : "published source"), url: x.sourceUrl || "", asOf: x.dataAsOf || x.published || "" });
  }
  return out;
}
export function buildRatings({ rows, longRows = {}, variants = {}, searchMons = new Map(), readHits = new Map(), bySet = null, rot = null, today, pullRates = [], pulls = null, roles = new Map() }) {
  if (!ratingSpecReady()) throw new Error("card rating needs the private model spec");
  const bands = pullBands(pullRates);
  const cards = [];
  for (const r of rows) {
    if (r.kind !== "single" || !r.release || !r.setSlug) continue;
    if (/promo|prize pack|miscellaneous|world championship/i.test(r.set || "")) continue;
    const pts = series(r, longRows[r.id]);
    const now = priceAt(pts, today, 3);
    if (!now) continue;
    const tags = new Set(variants[r.id]?.tags || []);
    const c = { printing: r.printing || "", id: r.id, name: r.name, num: r.num, set: r.set, setSlug: r.setSlug, rarity: r.rarity || "", artist: illustratorCredit(r.artist), release: r.release, tags, pts, price: now[1], date: now[0], printings: r.printings || [], mon: monName(r.name), role: roleOf(r.id, roles) };
    c.group = (GROUPS.find((g) => g.test(c)) || {}).key || "";
    cards.push(c);
  }
  const byMon = new Map();
  for (const c of cards) { if (!c.mon) continue; if (!byMon.has(c.mon)) byMon.set(c.mon, []); byMon.get(c.mon).push(c); }
  const artists = artistPremiums(cards);
  const rated = [];
  const ctx = (c, g, price, date, pts) => {
    const pop = popularity(c.name);
    const t30 = pts ? trend(pts, today, 30) : null;
    const t90 = pts ? trend(pts, today, 90) : null;
    const rg = pts ? range(pts) : null;
    return { c, g, price, date, pts, pop, band: bandOf(pop.weight), t30, t90, rg, pos: rg ? rangePos(rg, price) : null, wk: pts ? weeksUp(pts, today) : null };
  };
  for (const c of cards) {
    if (!c.group) continue;
    const g = GROUPS.find((x) => x.key === c.group);
    if (c.group === "wotc-holo" && /1st Edition/.test(c.printing)) {
      // The main row is the 1st Edition price; the WOTC holo peer set uses the unlimited printing.
      const un = c.printings.find((p) => /^(Unlimited Holofoil|Holofoil)$/.test(p.name) && p.price > 0 && p.asOf);
      if (un) rated.push({ ...ctx(c, g, un.price, un.asOf, null), printingName: un.name });
    } else rated.push({ ...ctx(c, g, c.price, c.date, c.pts), printingName: c.printing });
  }
  // 1st Edition printings of WOTC holos, priced as their own printing on the same date.
  // History is used only when the row's main printing is the 1st Edition one.
  for (const c of cards) {
    if (c.release >= WOTC_END || c.rarity !== "Holo Rare") continue;
    const fe = c.printings.find((p) => p.name === "1st Edition Holofoil" && p.price > 0 && p.asOf);
    if (fe) rated.push({ ...ctx(c, FIRST_ED, fe.price, fe.asOf, /1st Edition/.test(c.printing) ? c.pts : null), firstEd: true, printingName: fe.name });
  }
  // Index key: one TCGplayer rarity, one generation, one group. Never mixed.
  for (const x of rated) {
    x.rarity = x.firstEd ? "Holo Rare" : x.c.rarity;
    x.era = eraOfCard(x.c);
    x.idx = [x.g.key, slugify(x.rarity), slugify(x.era), x.c.role || "unknown"].join("~");
    const tag = PR_TAG[x.g.key] || "";
    x.pr = x.firstEd ? null : bands.get(x.c.setSlug + "|" + x.rarity + "|" + tag) || null;
  }
  // Verdict pools: same index, same pull-rate band, same popularity band.
  const groupKey = (x) => x.idx;
  const pools = new Map();
  for (const x of rated) {
    const ks = [x.idx + "~all"];
    if (x.pr) ks.push(`${x.idx}~pr${x.pr.band}~${x.band}`);
    for (const k of ks) { if (!pools.has(k)) pools.set(k, []); pools.get(k).push(x); }
  }
  const t90Pool = new Map();
  for (const x of rated) if (x.t90) { if (!t90Pool.has(groupKey(x))) t90Pool.set(groupKey(x), []); t90Pool.get(groupKey(x)).push(x.t90.pct); }
  const relPool = new Map();
  for (const x of rated) { if (!relPool.has(groupKey(x))) relPool.set(groupKey(x), []); relPool.get(groupKey(x)).push(-Date.parse(x.c.release)); }
  const out = [];
  for (const x of rated) {
    const { c, g } = x;
    // A verdict needs a comparison matched on pull rate (sourced) and popularity (5+ cards).
    // Otherwise the whole index (all pull rates) is listed for context, with no verdict.
    let poolKey = x.pr ? `${x.idx}~pr${x.pr.band}~${x.band}` : "";
    let peers = poolKey ? pools.get(poolKey) || [] : [];
    let peerBasis = "similar pull rate and popularity";
    const matched = peers.length - 1 >= MIN_PEERS;
    const reason = matched ? undefined : x.pr ? "fewer than 5 cards with a similar pull rate and popularity" : "no published pull rate for this set";
    if (!matched) { poolKey = `${x.idx}~all`; peers = pools.get(poolKey) || []; peerBasis = "all pull rates and popularity levels"; }
    const others = peers.filter((p) => p !== x);
    const med = others.length >= MIN_PEERS ? median(others.map((p) => p.price)) : null;
    const ratio = med ? x.price / med : null;
    // Also held: a WOTC 1st Edition price on file below its own unlimited price.
    const fe1 = c.printings.find((p) => p.name === "1st Edition Holofoil")?.price;
    const un1 = c.printings.find((p) => /^(Unlimited Holofoil|Unlimited)$/.test(p.name))?.price;
    const printOdd = !!x.firstEd && c.release < WOTC_END && fe1 > 0 && un1 > 0 && fe1 < un1;
    // Far above peers is how a chase card looks, so its own steady history clears it.
    // Far below peers is how a mismatched product looks, so it stays held.
    const check = printOdd || (ratio != null && (ratio < 1 / CHECK || (ratio > CHECK && !ownHistoryBacks(x.pts, today))));
    const f = {};
    const pv = peerValue(x.price, med);
    const labs = peerNames(g, c.role || "unknown");
    if (pv != null && !check && matched) f.peer = { v: pv, fact: `${money(x.price)} (${dl(x.date)}) vs a typical ${money(med)} for ${labs.groupLabel} (${others.length} cards, ${peerBasis})` };
    f.popularity = { v: clamp((popShare(x.pop.weight) ?? 0) * 0.7 + (searchMons.get(c.mon) ? 0.3 * Math.min(1, Math.log10(searchMons.get(c.mon)) / 2) : 0)), fact: `${x.pop.tags.length ? x.pop.tags.map((t) => POP_LABEL[t] || t).join(", ") : "Not on the popularity list"}; ${searchMons.get(c.mon) || 0} ${title(c.mon)} cards in our search` };
    const pf = pullFactor(c, pulls);
    if (pf) f.pull = { v: pf.v, fact: `${pf.k.rarity}: 1 in ${pf.k.oneIn} packs for any of the ${pf.k.cards} in the set, about 1 in ${pf.k.perCard.toLocaleString("en-US")} for this card if split evenly (${pf.k.source}${pf.k.asOf ? `, ${dl(pf.k.asOf)}` : ""})` };
    const sc = scarcity(c, byMon);
    if (sc) f.scarcity = { v: sc.v, fact: `${sc.total} ${title(c.mon)} cards in the catalogue, ${sc.same} in this group, ${sc.commons} commons or uncommons${sc.first ? `. The first ${labs.groupOne} of ${title(c.mon)} on file` : ""}` };
    const ar = artists.get(c.artist);
    if (ar) f.artist = { v: ar.v, fact: `Cards by ${c.artist} have a TCGplayer market price ${ar.premium.toFixed(2)}x that of similar cards from the same set and rarity (${ar.n} cards)` };
    const age = days(c.release, today);
    if (PRINT_WINDOW.has(g.key)) {
      const status = (rot?.sets || []).find((s) => s.slug === c.setSlug)?.status || "";
      const rotated = /^Rotated/.test(status) || ["tg", "gg", "swsh-alt", "tagteam-alt", "tagteam", "gold"].includes(g.key) && c.release < "2023";
      const st = stageValue(age, rotated);
      f.age = { v: st.v, fact: `${age} days since release (${dl(c.release)})${rotated ? ", set rotated" : ""}` };
    } else {
      const rk = pctRank(relPool.get(x.idx) || [], -Date.parse(c.release));
      if (rk != null) f.age = { v: rk, fact: `Released ${dl(c.release)}, ${Math.floor(age / 365)} years ago` };
    }
    const tr = x.t90 ? pctRank(t90Pool.get(x.idx) || [], x.t90.pct) : null;
    if (tr != null || x.wk) {
      const hits = readHits.get(c.id) || 0;
      const v = (tr ?? 0.5) * 0.5 + (x.wk ? x.wk.up / x.wk.of : 0.5) * 0.3 + Math.min(hits, 2) / 2 * 0.2;
      f.demand = { v: clamp(v), fact: [x.t90 ? `90 days ${pctTxt(x.t90.pct)} (${dl(x.t90.from.date)} to ${dl(x.t90.to.date)})` : "", x.wk ? `Up in ${x.wk.up} of the last ${x.wk.of} weeks` : "", hits ? `in ${hits} streak or climb read tonight` : ""].filter(Boolean).join(", ") };
    }
    if (x.pos != null) f.range = { v: (100 - x.pos) / 100, fact: `Low ${money(x.rg.low.price)} (${dl(x.rg.low.date)}), high ${money(x.rg.high.price)} (${dl(x.rg.high.date)}), on file since ${dl(x.rg.since)}` };
    let w = 0, s = 0;
    for (const k of Object.keys(f)) { w += RATING_WEIGHTS[k]; s += RATING_WEIGHTS[k] * f[k].v; }
    const score = w ? Math.round((s / w) * 100) : null;
    let verdict = check || !matched ? null : verdictOf(ratio);
    if (englishGoldTrainer(g.key, c.role, c.set) && verdict === "Priced below similar cards") verdict = null;
    out.push({
      id: c.id, name: c.name, num: c.num, set: c.set, setSlug: c.setSlug, group: g.key, role: c.role || "unknown", band: x.band, prBand: x.pr ? x.pr.band : null, groupLabel: labs.groupLabel, groupOne: labs.groupOne,
      printing: x.printingName || "", firstEd: !!x.firstEd, hasHist: !!x.pts, price: { price: x.price, date: x.date, source: "TCGplayer market" },
      peers: med ? { median: Math.round(med * 100) / 100, n: others.length, basis: peerBasis, matched, pool: poolKey, ratio: Math.round(ratio * 100) / 100 } : (others.length ? { n: others.length, basis: peerBasis, matched: false, pool: poolKey } : null),
      verdict: verdict,
      verdictNote: !check && !matched ? NOT_FAIR : undefined, reason,
      rarity: x.rarity, era: x.era, index: x.idx, pullRate: x.pr || undefined,
      nearHigh: x.pos != null && x.pos >= 90 ? { price: x.rg.high.price, date: x.rg.high.date } : undefined, check: check || undefined, score: check ? null : score, coverage: w,
      factors: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { v: Math.round(v.v * 100) / 100, fact: v.fact }])),
    });
  }
  return out;
}

// 64 shards by the numeric part of the id. The site loads one shard per card page.
export function shardOf(id) { const n = Number(String(id || "").replace(/\D/g, "")) || 0; return String(n % 64).padStart(2, "0"); }

// Comparison lists, one file per pool (group and popularity band, or the whole group).
export function peerPools(list) {
  const pools = {};
  for (const r of list) {
    const ks = [`${r.index}~all`];
    if (r.prBand != null) ks.push(`${r.index}~pr${r.prBand}~${r.band}`);
    for (const k of ks) (pools[k] ||= []).push([r.id, r.name, r.set, r.num || "", r.price.price, r.price.date, r.firstEd ? 1 : 0]);
  }
  return pools;
}

// Group indexes: every 7 days back from tonight, the total and the typical (middle)
// TCGplayer market price of the group's cards that have a real price on file that
// day (last point at most 8 days old). n is shown with every point. No point is
// made for a day with fewer than 5 priced cards. Nothing is filled.
export const INDEX_MIN = 5;
export function groupIndex(members, ptsById, today, since = "2024-02-08") {
  const pts = [];
  for (let d = today; d >= since; d = new Date(Date.parse(d) - 7 * 86400000).toISOString().slice(0, 10)) {
    const vals = [];
    for (const m of members) { const p = ptsById.get(m.id); const hit = p ? priceAt(p, d) : null; if (hit) vals.push(hit[1]); }
    if (vals.length < INDEX_MIN) continue;
    pts.push([d, Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100, Math.round(median(vals) * 100) / 100, vals.length]);
  }
  return pts.reverse();
}

export function money(n) { return "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

// Also the Feed deep-read list (moon, play, printed...), so a card name like Roaring Moon never ships in a read.
const BANNED = banGuard("card rating");
export function cleanCopy(text) { return !BANNED.test(String(text || "")); }

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (d) => `${MON[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
// Read names: drop the TCGplayer number and variant suffixes; the variant chip covers them.
export const bare = (n) => String(n || "").replace(/\s+-\s+[A-Z]*\d+[a-z]?\/[A-Z]*\d+\s*$/, "").replace(/(\s*\((\d+[a-z]?|[A-Z]{1,3}\d+|Alternate[^)]*|Full Art|Secret|Delta Species)\))+\s*$/i, "").trim();
const shortSet = (s) => String(s || "").replace(/^(SWSH|SV|SM|ME|XY|BW)\d*[A-Za-z.]*\s*[:-]\s*/, "").trim();

// Feed reads per group: the card furthest below its peers, and the one furthest above.
export function ratingReads(list, { asOf, max = 3 } = {}) {
  const out = [];
  const byGroup = new Map();
  for (const r of list) if (r.peers && !r.check && r.verdict && r.peers.n >= MIN_PEERS && r.price.date >= addDaysIso(asOf, -3)) { if (!byGroup.has(r.group)) byGroup.set(r.group, []); byGroup.get(r.group).push(r); }
  for (const [g, rs] of byGroup) {
    for (const side of ["below", "above"]) {
      const pick = rs.filter((r) => {
        if (side === "below" && englishGoldTrainer(r.group, r.role, r.set)) return false;
        return side === "below" ? r.peers.ratio <= RATING_BANDS.below : r.peers.ratio >= RATING_BANDS.above;
      }).sort((a, b) => (side === "below" ? a.peers.ratio - b.peers.ratio : b.peers.ratio - a.peers.ratio) || (b.score - a.score));
      for (let i = pick.length - 1; i >= 0; i--) if (!cleanCopy(bare(pick[i].name)) || !cleanCopy(pick[i].set)) pick.splice(i, 1);
      if (!pick.length) continue;
      const top = pick[0];
      const label = top.groupLabel;
      const pv = top.firstEd ? " 1st Edition" : "";
      const head = `Priced ${side} similar ${label}: ${bare(top.name)}${pv} (${shortSet(top.set)})${top.num ? ` ${top.num}` : ""}, ${tcgAmount(top.price.price, money)} (${md(top.price.date)}) on TCGplayer market. Typical price for similar cards: ${tcgAmount(top.peers.median, money)} (${top.peers.n} cards).${top.nearHigh ? ` Near its own high on file (${tcgAmount(top.nearHigh.price, money)}, ${md(top.nearHigh.date)}).` : ""}`.replace(/\s+\)/, ")");
      const lines = [
        ...pick.slice(0, max).map((r) => `${bare(r.name)}${r.firstEd ? " 1st Edition" : ""} (${shortSet(r.set)})${r.num ? ` ${r.num}` : ""}: ${tcgAmount(r.price.price, money)} (${md(r.price.date)}), ${r.peers.ratio}x the typical ${tcgAmount(r.peers.median, money)}.`),
        `TCGplayer market price, ${md(asOf)}.`,
        "A factual comparison of prices on file, not advice.",
      ];
      if (!cleanCopy(head) || lines.some((l) => !cleanCopy(l)) || lines.length < 3) continue;
      out.push({
        id: `deep-rating-${g}-${side}`, readKind: "deep", kind: "deep", deep: "rating", board: "v3", family: "deep", name: `${bare(top.name)}${pv} (${shortSet(top.set)})${top.num ? ` ${top.num}` : ""}`, ratingGroup: label,
        sku: top.id, href: `/c/${top.id}`, headline: head, path: head, lines: lines.slice(0, 6), asOf, source: `TCGplayer market, buckets and hist-long, ${asOf}; Card Rating peers`,
        tags: [], receipt: { group: g, side, cards: pick.slice(0, max).map((r) => ({ id: r.id, price: r.price, peers: r.peers })) },
      });
    }
  }
  return out;
}
function addDaysIso(d, n) { return new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10); }
