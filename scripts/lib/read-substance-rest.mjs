// Substance layers for the read kinds the first pass does not own.
// plain, meaning, teach, recall (ends in ?), watch, and shape.
// Rotation keeps plain, teach, and recall only. Newsline is skipped.
// A year or high claim needs 10 dated points and 30 days of span.
// A row that fails that floor stays unlayered. Nothing is padded.
// Every number is copied from the row. Tile pct is a magnitude; dir
// carries the direction. Watch lines do not invent a 20% bar.

import { money, BANNED as BUNDLE_BAN, FILLER_BAN } from "./public-bundle.mjs";
import { banGuard } from "./copy-rules.mjs";
import { meaningPasses, SHAPES, SUBSTANCE_KINDS } from "./read-substance.mjs";

const BANNED = banGuard("read substance rest");
const EM = /[\u2014\u2013]/;
const HARD = /\b(?:sold|sales|creator|collectr|hidden gem)\b/i;
const SHAPE_OK = new Set(SHAPES);
const DAY = 86400000;

const REST_KINDS = new Set([
  "year-ago", "year-range", "season",
  "set", "plain", "backto", "high", "low", "year",
  "rarity-band", "artist-band", "release-cycle",
  "rotation", "learning",
]);
const YEAR_CLAIM = new Set(["high", "low", "year", "year-ago", "year-range"]);

function copyOk(s) {
  return typeof s === "string" && s.length > 0 && !BANNED.test(s) && !BUNDLE_BAN.test(s) && !FILLER_BAN.test(s) && !EM.test(s) && !HARD.test(s);
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function pctText(n) {
  const p = Math.abs(Number(n));
  if (!Number.isFinite(p)) return null;
  const r = Math.round(p * 10) / 10;
  return Number.isInteger(r) ? String(r) : String(r);
}

function movePhrase(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  if (x === 0) return "flat";
  const text = pctText(x);
  if (!text) return null;
  return `${x > 0 ? "up" : "down"} ${text}%`;
}

function tilePhrase(row) {
  const tiles = row?.tiles;
  if (!tiles || typeof tiles !== "object") return null;
  for (const tile of Object.values(tiles)) {
    if (!tile || typeof tile !== "object" || num(tile.pct) == null) continue;
    const dir = String(tile.dir || "");
    if (dir !== "up" && dir !== "down" && dir !== "flat") continue;
    if (dir === "flat") return "flat";
    const text = pctText(tile.pct);
    if (!text) return null;
    return `${dir} ${text}%`;
  }
  return null;
}

function headlineDollars(row) {
  return [...String(row?.headline || "").matchAll(/\$([\d,]+(?:\.\d{1,2})?)/g)].map((m) => Number(m[1].replace(/,/g, "")));
}

function cents(n) {
  return Math.round(Number(n) * 100);
}

// Prefer a headline dollar only when the headline states a pair and the
// receipt dollar is not one of those amounts. A price that the headline
// never restates stays the receipt price.
function shownMoney(row, receiptValue, index) {
  const hd = headlineDollars(row);
  const rv = num(receiptValue);
  if (!(rv > 0)) return null;
  if (!hd.length || hd.some((d) => cents(d) === cents(rv))) return money(rv);
  if (hd.length >= 2 && index < hd.length) return money(hd[index]);
  return money(rv);
}

function datedPoints(row) {
  const days = [];
  for (const p of row?.chart?.points || []) {
    if (Array.isArray(p) && /^\d{4}-\d{2}-\d{2}$/.test(String(p[0])) && num(p[1]) > 0) days.push(String(p[0]));
  }
  return [...new Set(days)].sort();
}

function spanDays(a, b) {
  const ms = Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.abs(Math.round(ms / DAY)) : null;
}

export function yearFloorOk(row) {
  const pts = datedPoints(row);
  if (pts.length < 10) return false;
  const span = spanDays(pts[0], pts[pts.length - 1]);
  return span != null && span >= 30;
}

function has20(row) {
  const text = JSON.stringify(row).replace(/\d{4}-\d{2}-\d{2}/g, " ").replace(/\b(?:19|20)\d{2}\b/g, " ");
  return /(?:^|[^\d.])20(?:\.0+)?(?:[^\d.]|$)/.test(text);
}

function numbersOk(row, text) {
  const corpus = JSON.stringify(row);
  const found = [...String(text).matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]);
  for (const token of found) {
    const v = Number(token);
    if (!Number.isFinite(v)) return false;
    const bare = String(v);
    const tenth = String(Math.round(v * 10) / 10);
    if (corpus.includes(token) || corpus.includes(bare) || corpus.includes(tenth)) continue;
    return false;
  }
  return true;
}

function claimsOk(row, text) {
  const head = String(row?.headline || "");
  if (/new 1-year high/i.test(text) && !/new 1-year high/i.test(head)) return false;
  if (row?.kind === "season" && /1-year high|year high|new 1-year high/i.test(text)) return false;
  return true;
}

const TEACH = {
  Climb: [
    "The end price and the start price are one pair, and the percent is that pair.",
    "A move needs both prices: the end price against the start price is the whole story.",
  ],
  Collapse: [
    "A lower end price against a higher start price is the move on this read.",
    "The drop is the two prices on the row. The percent is that pair.",
  ],
  "Long Flat": [
    "Two prices that sit together are the fact on this read. The percent is that pair.",
    "A flat pair is still a reading: the two prices on the row did not leave each other.",
  ],
  Comeback: [
    "The earlier price, the price in between, and the latest price are three prints of one return.",
    "A return names the price it left and the price it came back to. Both are on this read.",
  ],
  Crowd: [
    "The share of cards that moved is the group story. One card's prices do not replace that count.",
    "Count how many moved, and which way, before one card stands in for the group.",
  ],
  Quiet: [
    "The smaller count and the larger count are both on the file. The gap is those two numbers.",
    "Two counts from the same file can differ. The read is the pair, not a guessed total.",
  ],
  Split: [
    "Two figures that point different ways are both on the row. Read them against each other.",
    "When the two sides of a read disagree, each side stays visible. Neither one replaces the other.",
  ],
  Anchor: [
    "The lead card's own prices are the dollars on this read. The count is not those dollars.",
    "A group count and a lead card's prices answer different questions. This read keeps them apart.",
  ],
  Season: [
    "The window named on this read is the comparison. Same age is not the same calendar day.",
    "The window on this read is the span the line names. The prices on the row are the ones it uses.",
  ],
};

function teachFor(shape, variant) {
  const bank = TEACH[shape] || TEACH.Season;
  return bank[variant % bank.length];
}

function barPhrase(row) {
  const m = String(row?.headline || "").match(/(\d+(?:\.\d+)?)%\s+or more/);
  return m ? `${m[1]}% or more` : "";
}

function pick(list, variant) {
  return list[variant % list.length];
}

function setCompose(row, variant) {
  const r = row.receipt || {};
  const up = num(r.up);
  const down = num(r.down);
  const priced = num(r.priced);
  if (up == null || down == null || !(priced > 0)) return null;
  const bar = barPhrase(row);
  const upBit = bar ? `up ${bar}` : "up";
  const meanings = [
    `${up} of ${priced} priced cards were ${upBit}, while ${down} were down, so this read is that share.`,
    `${up} of ${priced} moved ${upBit} and ${down} of ${priced} moved down, because the count is the share on this read.`,
  ];
  const plains = [
    `${up} of ${priced} priced cards were ${upBit}, and ${down} were down.`,
    `${row.name || "This set"}: ${up} of ${priced} priced cards ${upBit}, ${down} down.`,
  ];
  const lead = r.lead || {};
  const from = money(lead.from);
  const to = money(lead.to);
  const teaches = from && to
    ? [
      `The lead card on this read went from ${from} to ${to}. Those are that card's prices, not a price-weighted set total.`,
      `${from} to ${to} is the lead card only. The share of ${up} of ${priced} is the set fact.`,
    ]
    : [
      "The count of cards up and the count of cards down are the set fact. It is not a price-weighted total.",
      "This line leads with the share of priced cards. A price-weighted total is not on this read.",
    ];
  const shape = up > down ? "Crowd" : down > up ? "Collapse" : "Long Flat";
  return {
    plain: pick(plains, variant),
    meaning: pick(meanings, variant),
    teach: pick(teaches, variant),
    recall: `How many of the ${priced} priced cards were up: ${up}?`,
    watch: `Watch the next count against ${up} of ${priced}, the share already on this read.`,
    shape,
  };
}

function plainCompose(row, variant) {
  const r = row.receipt || {};
  const from = shownMoney(row, r.from, 0);
  const to = shownMoney(row, r.to, 1);
  const days = num(r.days) ?? num(row.windowDays);
  if (!from || !to || !(days > 0)) return null;
  const move = tilePhrase(row) || (num(row.changePct) != null ? movePhrase(row.changePct) : null);
  if (!move) return null;
  const name = row.name || "This card";
  const meanings = [
    `${to} is ${move} against the ${from} start, so the dollar pair and the percent are the same window.`,
    `${name} went from ${from} to ${to}, while the move on this read is ${move}, because both figures are on the row.`,
  ];
  const plains = [
    `${name} went from ${from} to ${to}, ${move}, across ${days} days.`,
    `Across ${days} days, ${name} went from ${from} to ${to}, ${move}.`,
  ];
  const dir = move.startsWith("down") ? "Collapse" : move.startsWith("up") ? "Climb" : "Long Flat";
  return {
    plain: pick(plains, variant),
    meaning: pick(meanings, variant),
    teach: teachFor(dir, variant),
    recall: `Across ${days} days, did the price go from ${from} to ${to}?`,
    watch: `Watch the next print against ${to}, the end price on this read.`,
    shape: dir,
  };
}

function backCompose(row, variant) {
  const r = row.receipt || {};
  const thenTxt = shownMoney(row, r.then, 0);
  const nowTxt = shownMoney(row, r.now, 1);
  const mid = num(r.between?.price);
  const midTxt = money(mid);
  if (!thenTxt || !nowTxt || !midTxt) return null;
  const thenN = num(r.then);
  const nowN = num(r.now);
  let shape = "Long Flat";
  if (thenN > 0 && nowN > 0) {
    if (mid < Math.min(thenN, nowN)) shape = "Comeback";
    else if (mid > Math.max(thenN, nowN)) shape = "Collapse";
  }
  const meanings = [
    `${nowTxt} is the latest price while ${thenTxt} is the earlier price it came back to, and ${midTxt} was the price in between, so the return is those prints.`,
    `${thenTxt} and ${nowTxt} are the two ends, while ${midTxt} sits between them, because the read is a return and not a single print.`,
  ];
  const plains = [
    `${row.name || "This card"} is at ${nowTxt}, back near ${thenTxt}, with ${midTxt} in between.`,
    `${nowTxt} now, ${thenTxt} on the earlier date, and ${midTxt} in between.`,
  ];
  return {
    plain: pick(plains, variant),
    meaning: pick(meanings, variant),
    teach: teachFor(shape, variant),
    recall: `The price in between on this read was ${midTxt}, and the latest price is what: ${nowTxt}?`,
    watch: `Watch the next print against ${midTxt}, the price in between on this read.`,
    shape,
  };
}

function extremeCompose(row, variant) {
  const r = row.receipt || {};
  const nowN = num(r.now?.price) ?? num(row.price);
  const extN = num(r.yearExtreme?.price);
  const nowTxt = shownMoney(row, nowN, 0) || money(nowN);
  const extTxt = money(extN);
  if (!nowTxt || !extTxt) return null;
  const high = row.kind === "high";
  const word = high ? "highest" : "lowest";
  if (!new RegExp(word, "i").test(String(row.headline || ""))) return null;
  const shape = high ? "Climb" : "Collapse";
  const meanings = [
    `${nowTxt} is the latest price against the earlier ${extTxt}, because the headline already calls this the ${word} print on the read.`,
    `The earlier ${word} print is ${extTxt} while the latest price is ${nowTxt}, so both numbers are the ones this read already states.`,
  ];
  return {
    plain: `${row.name || "This card"} is at ${nowTxt}, and the earlier ${word} print on this read is ${extTxt}.`,
    meaning: pick(meanings, variant),
    teach: teachFor(shape, variant),
    recall: `Is the latest price on this read ${nowTxt}?`,
    watch: `Watch the next print against ${extTxt}, the earlier ${word} print on this read.`,
    shape,
  };
}

function yearCompose(row, variant) {
  const r = row.receipt || {};
  const from = shownMoney(row, r.from, 0);
  const to = shownMoney(row, r.to, 1);
  const days = num(r.days) ?? num(row.windowDays);
  const move = tilePhrase(row) || (num(row.changePct) != null ? movePhrase(row.changePct) : null);
  if (!from || !to || !move || !(days >= 300)) return null;
  const shape = move.startsWith("down") ? "Collapse" : move.startsWith("up") ? "Climb" : "Long Flat";
  return {
    plain: `${row.name || "This card"} went from ${from} to ${to}, ${move}, across ${days} days.`,
    meaning: `${to} is ${move} against ${from}, so the comparison is that pair across ${days} days.`,
    teach: teachFor(shape, variant),
    recall: `Across ${days} days, did the price go from ${from} to ${to}?`,
    watch: `Watch the next print against ${to}, the end price on this read.`,
    shape,
  };
}

function yearAgoCompose(row, variant) {
  const r = row.receipt || {};
  const thenN = num(r.then?.price ?? r.then);
  const nowN = num(r.now?.price ?? r.now);
  const thenTxt = shownMoney(row, thenN, 0) || money(thenN);
  const nowTxt = shownMoney(row, nowN, 1) || money(nowN);
  const move = tilePhrase(row) || (num(r.pct) != null ? movePhrase(r.pct) : null);
  if (!thenTxt || !nowTxt || !move) return null;
  const shape = move.startsWith("down") ? "Collapse" : move.startsWith("up") ? "Climb" : "Long Flat";
  const meanings = [
    `${nowTxt} is ${move} against ${thenTxt}, so the comparison is those two prices on this read.`,
    `${thenTxt} then and ${nowTxt} now is ${move}, while both prices are already on the row.`,
  ];
  return {
    plain: `${row.name || "This card"} was ${thenTxt} on the earlier date and is ${nowTxt} now, ${move}.`,
    meaning: pick(meanings, variant),
    teach: teachFor(shape, variant),
    recall: `The earlier price was ${thenTxt}, and the latest price is what: ${nowTxt}?`,
    watch: `Watch the next print against ${nowTxt}, the latest price on this read.`,
    shape,
  };
}

function yearRangeCompose(row, variant) {
  const r = row.receipt || {};
  const low = money(r.low?.price);
  const high = money(r.high?.price);
  const nowTxt = money(r.now?.price);
  const edge = r.edge === "low" || r.edge === "high" ? r.edge : "";
  if (!low || !high || !nowTxt || !edge) return null;
  if (!new RegExp(edge, "i").test(String(row.headline || ""))) return null;
  const shape = edge === "high" ? "Climb" : "Collapse";
  const spot = edge === "low" ? low : high;
  return {
    plain: `${row.name || "This card"} is at ${nowTxt}, near the ${edge} of ${low} to ${high}.`,
    meaning: `${nowTxt} sits near the ${edge} against ${low} and ${high}, because those prices are the range on this read.`,
    teach: teachFor(shape, variant),
    recall: `The ${edge} price on this read is ${spot}, and the latest price is what: ${nowTxt}?`,
    watch: `Watch the next print against ${spot}, the ${edge} price already on this read.`,
    shape,
  };
}

function seasonCompose(row, variant) {
  const r = row.receipt || {};
  if (r.setWide || (num(r.n) != null && r.lead && num(r.start?.price) == null)) {
    const up = num(r.up);
    const down = num(r.down);
    const n = num(r.n);
    if (up == null || down == null || !(n > 0)) return null;
    const flat = num(r.flat);
    const flatBit = flat == null ? "" : ` and ${flat} were flat`;
    const meanings = [
      `${up} of ${n} were up while ${down} were down${flatBit}, so the line is that share.`,
      `${down} of ${n} were down while ${up} were up${flatBit}, because the window is the count on this read.`,
    ];
    const lead = r.lead || {};
    const from = money(lead.start?.price ?? lead.from);
    const to = money(lead.end?.price ?? lead.to);
    const teach = from && to
      ? `The largest move on this read went from ${from} to ${to}. That pair is one item, and ${up} of ${n} is the group.`
      : teachFor("Season", variant);
    return {
      plain: `${row.name || r.set || "This set"}: ${up} of ${n} were up and ${down} were down${flatBit}.`,
      meaning: pick(meanings, variant),
      teach,
      recall: `How many of the ${n} were up: ${up}?`,
      watch: `Watch the next window against ${up} of ${n}, the share on this read.`,
      shape: "Season",
    };
  }
  const start = money(r.start?.price);
  const end = money(r.end?.price);
  const move = tilePhrase(row) || (num(r.pct) != null ? movePhrase(r.pct) : null);
  if (!start || !end || !move) return null;
  const window = /30/.test(String(row.headline || "")) ? "30-day window" : "window";
  return {
    plain: `${row.name || "This card"} went from ${start} to ${end}, ${move}, on the ${window} named here.`,
    meaning: `${end} is ${move} against ${start} on that ${window}, so the line is that pair.`,
    teach: teachFor("Season", variant),
    recall: `On that window, did the price go from ${start} to ${end}?`,
    watch: `Watch the next print against ${end}, the end price on this read.`,
    shape: "Season",
  };
}

function bandCompose(row, variant, who) {
  const r = row.receipt || {};
  const up = num(r.up);
  const down = num(r.down);
  const n = num(r.n);
  const med = num(r.median);
  const move = tilePhrase(row) || (med != null ? movePhrase(med) : null);
  if (up == null || down == null || !(n > 0) || !move || !who) return null;
  const shape = up > down ? "Crowd" : down > up ? "Collapse" : "Split";
  const meanings = [
    `${up} of ${n} ${who} were up while ${down} were down, so the median move is ${move}.`,
    `The median move is ${move} against ${n} ${who}, because ${up} were up and ${down} were down.`,
  ];
  return {
    plain: `${who}: ${up} of ${n} were up, ${down} were down, median ${move}.`,
    meaning: pick(meanings, variant),
    teach: teachFor(shape, variant),
    recall: `The median move on this read is ${move}, and the group size is what: ${n}?`,
    watch: `Watch the next median against ${move}, the median already on this read.`,
    shape,
  };
}

function releaseCompose(row, variant) {
  const r = row.receipt || {};
  const age = num(r.age);
  const own = num(r.own);
  const peers = num(r.peers);
  const peerN = num(r.peerN);
  const ownMove = tilePhrase(row) || (own != null ? movePhrase(own) : null);
  const peerMove = peers != null ? movePhrase(peers) : null;
  if (!(age > 0) || !ownMove || !peerMove || !(peerN > 0)) return null;
  const a = Math.sign(own);
  const b = Math.sign(peers);
  const shape = a === 0 && b === 0 ? "Long Flat" : a !== b ? "Split" : "Season";
  const name = row.name || "This set";
  return {
    plain: `${name} is ${age} days after release. Its chase-card median is ${ownMove}, while earlier sets at that age are ${peerMove} across ${peerN} sets.`,
    meaning: `This set's median is ${ownMove} against ${peerMove} for earlier sets, because both figures use ${age} days.`,
    teach: teachFor(shape, variant),
    recall: `At ${age} days, is this set's median ${ownMove}?`,
    watch: `Watch the next age checkpoint against ${ownMove}, the median already on this read.`,
    shape,
  };
}

function rotationCompose(row, variant) {
  const r = row.receipt || {};
  if (num(r.sets) > 0 && Array.isArray(r.marks) && r.marks.length) {
    const n = r.sets;
    const marks = r.marks.join(", ");
    const plains = [
      `Standard lists ${n} sets on this file, marks ${marks}.`,
      `${n} sets are Standard legal on this file, and the marks are ${marks}.`,
    ];
    return {
      plain: pick(plains, variant),
      teach: `A rotation line is the set count and the marks on the rotation file. This file lists ${n} Standard sets.`,
      recall: `How many sets are Standard on this list: ${n}?`,
    };
  }
  if (r.mark && r.status && row.name) {
    const plains = [
      `${row.name} carries mark ${r.mark}, and the status on file is ${r.status}.`,
      `Mark ${r.mark} is the mark on ${row.name}. The status on file is ${r.status}.`,
    ];
    return {
      plain: pick(plains, variant),
      teach: `The mark and the status are the rotation facts for this set. ${row.name} is ${r.status} with mark ${r.mark}.`,
      recall: `What mark does the file give ${row.name}: ${r.mark}?`,
    };
  }
  return null;
}

function learningCompose(row, variant) {
  const r = row.receipt || {};
  if (num(r.cards) != null && num(r.sets) != null && r.name) {
    const n = r.cards;
    const sets = r.sets;
    const meanings = [
      `One name sits on ${n} cards while those cards are in ${sets} sets, so the count is cards and not one printing.`,
      `${n} cards carry the name against ${sets} sets, because a repeated name is a catalogue fact and not a price.`,
    ];
    const plains = [
      `${r.name} is the name on ${n} cards across ${sets} sets in the card catalogue.`,
      `The card catalogue lists ${r.name} on ${n} cards in ${sets} sets.`,
    ];
    return {
      plain: pick(plains, variant),
      meaning: pick(meanings, variant),
      teach: `A name on cards in more than one set is the catalogue showing that title again. This name is on ${n} cards in ${sets} sets.`,
      recall: `How many cards in the catalogue use this name: ${n}?`,
      watch: `Watch whether the next catalogue still counts ${n} cards under this name.`,
      shape: "Crowd",
    };
  }
  if (num(r.single) > 0 && num(r.priced) > 0) {
    const single = r.single;
    const priced = r.priced;
    const shape = priced > single ? "Crowd" : priced < single ? "Quiet" : "Long Flat";
    const meanings = [
      `${single} singles are in the catalogue while ${priced} rows are priced, so the two counts are the set size on this read.`,
      `The priced file counts ${priced} rows against ${single} catalogue singles, because this set's size is those two numbers.`,
    ];
    const plains = [
      `${row.name || "This set"} lists ${single} singles and ${priced} priced rows.`,
      `${single} catalogue singles and ${priced} priced rows are the size of ${row.name || "this set"}.`,
    ];
    return {
      plain: pick(plains, variant),
      meaning: pick(meanings, variant),
      teach: pick([
        `Catalogue singles and priced rows are counted on the set file. This set's numbers are ${single} and ${priced}.`,
        `A set size read uses the single count and the priced count already on the file. Here those are ${single} and ${priced}.`,
      ], variant),
      recall: `How many priced rows does the file list for this set: ${priced}?`,
      watch: `Watch the priced row count of ${priced} against the catalogue single count of ${single}.`,
      shape,
    };
  }
  return null;
}

function compose(row, kind, variant) {
  if (kind === "set") return setCompose(row, variant);
  if (kind === "plain") return plainCompose(row, variant);
  if (kind === "backto") return backCompose(row, variant);
  if (kind === "high" || kind === "low") return extremeCompose(row, variant);
  if (kind === "year") return yearCompose(row, variant);
  if (kind === "year-ago") return yearAgoCompose(row, variant);
  if (kind === "year-range") return yearRangeCompose(row, variant);
  if (kind === "season") return seasonCompose(row, variant);
  if (kind === "rarity-band") return bandCompose(row, variant, rWho(row, "rarity"));
  if (kind === "artist-band") return bandCompose(row, variant, rWho(row, "artist"));
  if (kind === "release-cycle") return releaseCompose(row, variant);
  if (kind === "rotation") return rotationCompose(row, variant);
  if (kind === "learning") return learningCompose(row, variant);
  return null;
}

function rWho(row, field) {
  const r = row.receipt || {};
  if (field === "rarity") {
    const rarity = String(r.rarity || "").trim();
    const set = String(r.set || row.name || "").trim();
    if (!rarity) return "";
    return set ? `${rarity} cards in ${set}` : `${rarity} cards`;
  }
  const artist = String(r.artist || row.name || "").trim();
  if (!artist || /\bcreator\b/i.test(artist)) return "";
  return `cards illustrated by ${artist}`;
}

function layeredFull(row) {
  return typeof row?.plain === "string" && row.plain && typeof row?.shape === "string" && row.shape;
}

function layeredRotation(row) {
  return row?.kind === "rotation" && typeof row.plain === "string" && row.plain && typeof row.recall === "string" && row.recall && row.shape == null && row.meaning == null && row.watch == null;
}

export function addRestSubstance(row, { variant = 0 } = {}) {
  if (!row || typeof row !== "object") return row;
  const kind = String(row.kind || "");
  if (kind === "newsline" || SUBSTANCE_KINDS.has(kind)) return row;
  if (layeredFull(row) || layeredRotation(row)) return row;
  if (!REST_KINDS.has(kind)) return row;
  if (YEAR_CLAIM.has(kind) && !yearFloorOk(row)) return row;
  const composed = compose(row, kind, variant);
  if (!composed) return row;
  if (kind === "rotation") {
    const { plain, teach, recall } = composed;
    if (![plain, teach, recall].every(copyOk)) return row;
    if (!recall.endsWith("?")) return row;
    if ("meaning" in composed || "watch" in composed || "shape" in composed) return row;
    const blob = `${plain}\n${teach}\n${recall}`;
    if (!numbersOk(row, blob) || !claimsOk(row, blob)) return row;
    const path = `${plain} ${teach}`;
    return { ...row, plain, teach, recall, path };
  }
  const { plain, meaning, teach, recall, watch, shape } = composed;
  if (![plain, meaning, teach, recall, watch].every(copyOk)) return row;
  if (!meaningPasses(meaning) || !recall.endsWith("?") || !SHAPE_OK.has(shape)) return row;
  if (/\b20%/.test(watch) && !has20(row)) return row;
  const blob = [plain, meaning, teach, recall, watch].join("\n");
  if (!numbersOk(row, blob) || !claimsOk(row, blob)) return row;
  const path = `${row.headline || plain} ${meaning}`.trim();
  return { ...row, plain, meaning, teach, recall, watch, shape, path, whyItMatters: meaning };
}

export function addRestSubstanceAll(rows) {
  const seen = new Map();
  return (rows || []).map((row) => {
    const kind = String(row?.kind || "");
    const i = seen.get(kind) || 0;
    seen.set(kind, i + 1);
    return addRestSubstance(row, { variant: i });
  });
}
