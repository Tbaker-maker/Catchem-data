// Learning reads: catalogue facts only. Set size comes from sets.json
// (single, priced, release). A repeated name comes from the card catalogue
// (how many cards, how many sets). No pull rates, no graded prices, no
// artist names, no invented counts. A set missing single, priced, or a
// release date is skipped. The board cap is maxSets, not a market threshold.

const EM = /[\u2014\u2013]/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function int(v) {
  return Number.isInteger(v) ? v : null;
}

function slug(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function nameOk(name) {
  return name.length >= 2 && name.length <= 80 && !EM.test(name) && !/\b(?:sold|sales|creator|collectr)\b/i.test(name);
}

function setList(sets) {
  const rows = Array.isArray(sets) ? sets : (sets?.sets || []);
  return rows.filter((s) => {
    const single = int(s?.single);
    const priced = int(s?.priced);
    return s?.slug && s?.name && single != null && single > 0 && priced != null && priced > 0 && DAY.test(String(s.release || "")) && !EM.test(String(s.name));
  });
}

function cardRows(cards) {
  if (!cards) return [];
  return Array.isArray(cards) ? cards : Object.values(cards);
}

function setRead(set, asOf) {
  const single = set.single;
  const priced = set.priced;
  const release = String(set.release);
  const name = String(set.name);
  const headline = `${name} lists ${single} singles in the catalogue and ${priced} priced rows, released ${release}.`;
  if (EM.test(headline)) return null;
  return {
    id: `learning-set-${slug(set.slug)}`,
    sku: "",
    href: `/sets/${set.slug}`,
    readKind: "learning",
    kind: "learning",
    board: "v3",
    family: "learning",
    name,
    set: name,
    headline,
    path: headline,
    lines: [
      `Catalogue singles: ${single}. Priced rows: ${priced}. Release ${release}.`,
    ],
    asOf: asOf || release,
    startDate: release,
    endDate: asOf || release,
    source: `sets.json, ${release}`,
    why: `From sets.json. Singles ${single}, priced rows ${priced}, release ${release}.`,
    receipt: { slug: String(set.slug), name, single, priced, release },
  };
}

// The name on the most cards. Tie-break: more sets, then the name itself.
export function nameRecurrence(cards) {
  const by = new Map();
  for (const card of cardRows(cards)) {
    const name = String(card?.name || "").trim();
    const setId = String(card?.setId || "").trim();
    if (!nameOk(name) || !setId) continue;
    let hit = by.get(name);
    if (!hit) {
      hit = { n: 0, sets: new Set() };
      by.set(name, hit);
    }
    hit.n += 1;
    hit.sets.add(setId);
  }
  let best = null;
  for (const [name, hit] of by) {
    const sets = hit.sets.size;
    if (hit.n < 2 || sets < 2) continue;
    if (!best || hit.n > best.n || (hit.n === best.n && sets > best.sets) || (hit.n === best.n && sets === best.sets && name < best.name)) {
      best = { name, n: hit.n, sets };
    }
  }
  return best;
}

function nameRead(best, asOf) {
  const headline = `${best.name} is the name on ${best.n} cards across ${best.sets} sets in the card catalogue.`;
  if (EM.test(headline)) return null;
  const day = DAY.test(String(asOf || "")) ? String(asOf) : "";
  return {
    id: `learning-name-${slug(best.name)}`,
    sku: "",
    href: "",
    readKind: "learning",
    kind: "learning",
    board: "v3",
    family: "learning",
    name: best.name,
    headline,
    path: headline,
    lines: [
      `${best.name}: ${best.n} cards, ${best.sets} sets, from the card catalogue.`,
    ],
    asOf: day,
    source: day ? `card-catalogue.json, ${day}` : "card-catalogue.json",
    why: `From card-catalogue.json. The name is on ${best.n} cards in ${best.sets} sets.`,
    receipt: { name: best.name, cards: best.n, sets: best.sets },
  };
}

export function learningReads({ sets, cards, asOf = "", maxSets = 3 } = {}) {
  const cap = Number.isInteger(maxSets) && maxSets > 0 ? maxSets : 3;
  const picked = setList(sets)
    .slice()
    .sort((a, b) => (a.release < b.release ? 1 : a.release > b.release ? -1 : String(a.slug).localeCompare(String(b.slug))))
    .slice(0, cap);
  const out = [];
  for (const set of picked) {
    const row = setRead(set, asOf);
    if (row) out.push(row);
  }
  const best = nameRecurrence(cards);
  if (best) {
    const row = nameRead(best, asOf);
    if (row) out.push(row);
  }
  return out;
}
