// Loose packs against the sealed product. Prices are TCGplayer market.
// Pack counts come from the reviewed type table. A type that is not on file is held.
// Flag cuts, the fee rate, and the sample floor stay in catchem-data-private.
// This file does not store those numbers.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { etbPacks, productPacksOk } from "./rip-roi.mjs";

export const FLAG_BREAK = "Break down read";
export const FLAG_PREMIUM = "Sealed premium";
export const FLAG_NEAR = "Near breakeven";

const REVIEWED = new Set(["booster-box", "booster-bundle", "etb", "pc-etb"]);

export function money(n) {
  return Math.round(Number(n) * 100) / 100;
}

export function pct1(n) {
  return Math.round(Number(n) * 1000) / 10;
}

export function ageDays(asOf, today) {
  const a = Date.parse(`${String(asOf || "").slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(today || "").slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

// Reviewed counts: booster box 36, booster bundle 6, Elite Trainer Box from
// etbPacks (that table is the sourced count, including 9 from Scarlet & Violet
// on), Build and Battle Box 4. A booster pack is the loose anchor, not a row.
// Anything else is held.
export function packCountFor(product) {
  if (!product || !productPacksOk(product)) return null;
  const name = String(product.name || "");
  if (/build\s*(?:&|and)\s*battle/i.test(name)) {
    if (/\bcase\b|\bdisplay\b/i.test(name)) return null;
    return 4;
  }
  const subtype = product.subtype;
  if (subtype === "booster-pack") return null;
  if (subtype === "booster-box") return 36;
  if (subtype === "booster-bundle") return 6;
  if (subtype === "etb" || subtype === "pc-etb") return etbPacks(subtype, product.setId);
  if (REVIEWED.has(subtype)) return null;
  return null;
}

export function isPlainBoosterPack(product) {
  if (!product || product.subtype !== "booster-pack") return false;
  if (!productPacksOk(product)) return false;
  const name = String(product.name || "").toLowerCase();
  if (/sleeved|art bundle|mini booster|\bmini\b/.test(name)) return false;
  if (!/\bbooster pack\b/.test(name)) return false;
  return true;
}

// One loose pack for the set. Prefer the curated "{set} Booster Pack" row.
// A sleeved pack, an art bundle, or a set of several is not the loose pack.
export function pickLoosePack(candidates) {
  const plain = (candidates || []).filter(isPlainBoosterPack);
  if (!plain.length) return null;
  const curated = plain.filter((p) => p.id && !String(p.id).startsWith("tcgcsv-"));
  const pool = curated.length ? curated : plain;
  const exact = pool.filter((p) => {
    const name = String(p.name || "");
    return /\bbooster pack$/i.test(name) && !/\[/.test(name);
  });
  const use = (exact.length ? exact : pool).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return use[0];
}

export function looseIsThin(listings, cfg) {
  const min = Number(cfg && cfg.minLooseListings);
  if (!(min > 0)) return true;
  return !(Number(listings) >= min);
}

export function sampleAllows(samplePacks, cfg) {
  const floor = Number(cfg && cfg.minSamplePacks);
  if (!(floor > 0)) return { ok: false, note: "Cards inside is left off. The private sample floor is not on this machine." };
  if (!(Number(samplePacks) >= floor)) {
    if (!(Number(samplePacks) > 0)) return { ok: false, note: "Cards inside is left off. The pull-rate sample size is not on file for this set." };
    return { ok: false, note: "Cards inside is left off. The pull-rate sample does not pass the private floor." };
  }
  return { ok: true, note: "" };
}

// Positive gap means the loose packs cost more than the sealed product.
// Break down: loose total is at least the private cut above the sealed price.
// Sealed premium: the sealed price is at least the private cut above the loose total.
// Near breakeven: under the private near cut either way.
// Between the near cut and the break down cut, no flag.
export function flagFor({ sealedPrice, looseTotal, sealedAsOf, looseAsOf, today, listings, cfg }) {
  if (!cfg) return { flagNote: "No flag. The private pack math config is not on this machine." };
  if (String(sealedAsOf || "") !== String(looseAsOf || "")) {
    return { flagNote: "No flag. The sealed price and the loose pack price are from different days." };
  }
  const ageS = ageDays(sealedAsOf, today);
  const ageL = ageDays(looseAsOf, today);
  const maxAge = Number(cfg.maxAgeDays);
  if (!(maxAge >= 0) || ageS == null || ageL == null || ageS > maxAge || ageL > maxAge) {
    return { flagNote: "No flag. A price is older than the private age limit." };
  }
  if (looseIsThin(listings, cfg)) {
    if (listings == null || !Number.isFinite(Number(listings))) {
      return { flagNote: "No flag. The loose pack listings count for this market is not on file." };
    }
    return { flagNote: "No flag. The loose pack price is thin." };
  }
  const looseAbove = (looseTotal - sealedPrice) / sealedPrice;
  const boxAbove = looseTotal > 0 ? (sealedPrice - looseTotal) / looseTotal : null;
  if (looseAbove >= Number(cfg.breakDownAbove)) return { flag: FLAG_BREAK };
  if (boxAbove != null && boxAbove >= Number(cfg.sealedPremiumAbove)) return { flag: FLAG_PREMIUM };
  if (looseAbove < Number(cfg.nearEitherWay) && boxAbove != null && boxAbove < Number(cfg.nearEitherWay)) return { flag: FLAG_NEAR };
  return { flagNote: "No flag. The gap sits between the private near line and the private break down line." };
}

export function buildPackMathRow({ product, packs, sealed, loose, listings, rip, samplePacks, cfg, today }) {
  if (!product || !product.id) return { held: "no product id" };
  if (!(Number(packs) > 0)) return { held: "no pack count on file" };
  if (!(Number(sealed && sealed.price) > 0) || !sealed.asOf) return { held: "sealed price is not on file" };
  if (!(Number(loose && loose.price) > 0) || !loose.asOf || !loose.id) return { held: "loose pack price is not on file" };
  const sealedPrice = money(sealed.price);
  const loosePrice = money(loose.price);
  const looseTotal = money(packs * loosePrice);
  const gapUsd = money(looseTotal - sealedPrice);
  const row = {
    id: product.id,
    name: product.name || "",
    set: product.set || "",
    setId: product.setId || "",
    subtype: product.subtype || "",
    sealedPrice,
    sealedAsOf: String(sealed.asOf).slice(0, 10),
    sealedSource: sealed.source || "TCGplayer market",
    packs,
    sealedPerPack: money(sealedPrice / packs),
    looseId: loose.id,
    looseName: loose.name || "",
    loosePrice,
    looseAsOf: String(loose.asOf).slice(0, 10),
    looseSource: loose.source || "TCGplayer market",
    looseTotal,
    gapUsd,
    gapPct: pct1(gapUsd / sealedPrice),
    grossSealed: sealedPrice,
    grossLoose: looseTotal,
  };
  const fee = Number(cfg && cfg.feeRate);
  if (fee > 0 && fee < 1) {
    row.netSealed = money(sealedPrice * (1 - fee));
    row.netLoose = money(looseTotal * (1 - fee));
  } else {
    row.netNote = "Net is left off. The private fee rate is not on this machine.";
  }
  const flagged = flagFor({
    sealedPrice,
    looseTotal,
    sealedAsOf: row.sealedAsOf,
    looseAsOf: row.looseAsOf,
    today,
    listings,
    cfg,
  });
  if (flagged.flag) row.flag = flagged.flag;
  else if (flagged.flagNote) row.flagNote = flagged.flagNote;
  const gate = sampleAllows(samplePacks, cfg);
  if (!gate.ok) {
    row.cardsInsideNote = gate.note;
  } else if (!rip || !(Number(rip.contentsEV) > 0) || !(Number(rip.median) > 0)) {
    row.cardsInsideNote = "Cards inside is left off. Rip value is not on file for this product.";
  } else {
    row.cardsInsideAvg = money(rip.contentsEV);
    row.cardsInsideMedian = money(rip.median);
    const day = String(rip.priceAsOf || rip.asOf || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) row.cardsInsideAsOf = day;
    row.cardsInsideSource = "Rip value";
    row.cardsInsideSamplePacks = Number(samplePacks);
  }
  return { row };
}

export function boxToCardsRatio(price, cardsInsideAvg) {
  if (!(Number(price) > 0) || !(Number(cardsInsideAvg) > 0)) return null;
  return Math.round((Number(price) / Number(cardsInsideAvg)) * 100) / 100;
}

const NOTE = [
  "Pack math compares one sealed product with the loose booster packs inside it.",
  "Packs inside come from the reviewed count for that product type. A type with no count is left out.",
  "Sealed per pack is the sealed price divided by packs inside, rounded to cents.",
  "Loose total is packs inside times the loose pack TCGplayer market price.",
  "Gap dollars are the loose total minus the sealed price. Gap percent is that gap divided by the sealed price.",
  "Gross is the price before fees. Net is each side after the private fee rate, and is omitted when that config is not on the machine.",
  "A flag is omitted when a price is older than the private age limit, the two prices are from different days, or the loose pack listings count is missing or thin.",
  "Cards inside is the rip value average and median, and only when the pull-rate sample passes the private sample floor.",
  "A take is our read of the numbers, not advice.",
].join(" ");

export function publicDoc({ asOf, rows, heldCounts }) {
  return {
    asOf: String(asOf || "").slice(0, 10),
    source: "TCGplayer market",
    label: "Pack math",
    note: NOTE,
    count: rows.length,
    held: heldCounts,
    rows,
  };
}

export async function loadPackMathConfig(root) {
  const candidates = [
    process.env.PACK_MATH_FILE,
    join(root, "config", "pack-math.json"),
    join(root, "..", "catchem-data-private", "config", "pack-math.json"),
  ].filter(Boolean);
  for (const path of candidates) {
    try {
      const cfg = JSON.parse(await readFile(path, "utf8"));
      if (!cfg || typeof cfg !== "object") continue;
      return cfg;
    } catch { /* next location */ }
  }
  return null;
}

export function assertNoBanned(row) {
  const text = JSON.stringify(row);
  if (/[\u2014\u2013]/.test(text)) return "em or en dash";
  if (/\b(NM|near mint|lightly played)\b/i.test(text)) return "condition label";
  if (/\b(break it down|rip it|you should|worth opening)\b/i.test(text)) return "advice phrase";
  return "";
}
