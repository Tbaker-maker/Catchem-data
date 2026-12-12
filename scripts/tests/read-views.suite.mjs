// Feed view fields. Fixture names and prices are fake.
// The full-build block reads the committed public files and does not write them.
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyReadViews, viewOf, productOf, eraOf, setSlugOf, priceAsOfOf, dirOf,
  indexLogos, indexDates, ROW_VIEWS, ERA_CODES, hasDash, sealedCondition,
  buildViews, moverCount, releaseCount, heatmapView, filledPulseRows, officialLogo,
  releasesView, RELEASES_MAX_DAYS, fillBlankReadImages, SITE_MASCOT,
} from "../lib/read-views.mjs";
import { pulseFreshnessFails } from "../lib/sealed-market-pulse.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const EM = /[\u2014\u2013]/;

const logos = indexLogos({
  logos: {
    faux: { setId: "faux1", slug: "faux-set", name: "SV: Faux Set", logo: "/img/faux1/logo.png" },
    tile: { setId: "tile1", slug: "tile-set", name: "ME: Tile Set", logo: "/img/tile1/logo.png", kind: "tile" },
  },
});
const dates = indexDates(
  { sets: [
    { slug: "faux-set", name: "SV: Faux Set", release: "2024-01-02" },
    { slug: "old-set", name: "Old Set", release: "1999-01-09" },
  ] },
  { dates: {} },
);
const ctx = { logos, dates };

function row(partial) {
  return {
    id: "faux-row",
    kind: "high",
    family: "price",
    name: "Faux Drake",
    headline: "Up 10% in 7 days: Faux Drake went from $10.00 to $11.00.",
    href: "/c/faux-1",
    set: "SV: Faux Set",
    price: 11,
    endDate: "2026-12-02",
    asOf: "2026-12-02",
    image: "https://catchemtcg.com/og.png",
    signals: [{ kind: "move", dir: "up" }],
    ...partial,
  };
}

export async function run() {
  let fail = 0;
  const t = (name, cond) => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}`); }
  };
  const high = row({});
  t("a price high row is a fact", viewOf(high) === "facts");
  t("a card href is a single", productOf(high) === "single");
  t("an SV prefix is the SV era", eraOf(high, ctx) === "SV");
  t("the set slug has no colon", setSlugOf(high, ctx) === "faux-set");
  t("priceAsOf follows the price", priceAsOfOf(high) === "2026-12-02");
  t("dir follows the move signal", dirOf(high) === "up");
  const shortName = row({ set: "Faux Set", href: "/c/faux-2" });
  t("a short set name uses the same slug", setSlugOf(shortName, ctx) === "faux-set");
  const old = row({ id: "old", kind: "deep", family: "deep", set: "Old Set", href: "/sets/old-set", signals: [] });
  delete old.price;
  t("a pre-2003 release with no era prefix is WOTC", eraOf(old, ctx) === "WOTC");
  t("a set href is a set", productOf(old) === "set");
  t("no price leaves priceAsOf empty", priceAsOfOf(old) === "");
  const down = row({ changePct: -4, signals: [] });
  t("a negative changePct is down", dirOf(down) === "down");
  const flat = row({ changePct: 0, signals: [{ kind: "move", dir: "up" }] });
  t("changePct wins over a conflicting signal", dirOf(flat) === "flat");
  const none = row({ signals: [] });
  delete none.changePct;
  t("no change leaves dir null", dirOf(none) === null);
  const rip = row({
    id: "rip-faux-box", kind: "rip", family: "rip", href: "/p/faux-box",
    headline: "Faux Box: rip value $4.00 is 10% of the $40.00 market price.", price: 40,
  });
  t("a rip value row has no view", viewOf(rip) === "");
  const quiet = row({ id: "quiet-faux", kind: "deep", family: "deep", pathway: { id: "quiet-high", version: "qh-v0", registeredAt: "2026-01-01" } });
  t("a quiet pathway is patterns", viewOf(quiet) === "patterns");
  const news = row({ id: "news-faux", kind: "newsline", family: "news", href: "https://example.com/faux", set: "" });
  delete news.price;
  t("a news line is news", viewOf(news) === "news");
  t("an external href is product none", productOf(news) === "none");
  const breadth = row({ id: "breadth-faux", kind: "breadth", family: "breadth", href: "/feed?f=set&set=Faux" });
  delete breadth.price;
  t("breadth is reads", viewOf(breadth) === "reads");
  const sealed = row({ id: "sealed-faux", kind: "sealed", href: "/p/faux-tin", headline: "Faux Tin: $40.00 to $42.00. Up 5%.", name: "Faux Tin" });
  t("a product href is sealed", productOf(sealed) === "sealed");
  t("a sealed row has no condition label", sealedCondition({ ...sealed, product: "sealed" }) === false);
  const doc = { asOf: "2026-12-02", reads: [high, old, rip, quiet, news, breadth, sealed, down] };
  applyReadViews(doc, ctx);
  const kept = doc.reads.filter((r) => r.view);
  t("every kept row has a view", kept.every((r) => ROW_VIEWS.includes(r.view)));
  t("the rip row is withheld", doc.viewWithheld.some((w) => w.id === "rip-faux-box" && w.reason === "rip value") && !rip.view);
  t("no sealed product carries a condition label", kept.every((r) => !sealedCondition(r)));
  t("every era is in the list or empty", kept.every((r) => r.era === "" || ERA_CODES.includes(r.era)));
  t("no set slug has a colon or a capital", kept.every((r) => !r.setSlug || (r.setSlug === r.setSlug.toLowerCase() && !r.setSlug.includes(":"))));
  t("priceAsOf is present exactly when price is", kept.every((r) => (r.price != null) === (r.priceAsOf != null)));
  t("new fields have no em or en dash", kept.every((r) => !hasDash(r)) && !EM.test(JSON.stringify(doc.viewWithheld)));
  t("a quiet pathway is unchanged", quiet.pathway.version === "qh-v0" && quiet.pathway.registeredAt === "2026-01-01");
  t("every kept row carries a public slug with no catalogue code", kept.every((r) => r.slug && /^[a-z0-9-]+$/.test(r.slug) && !/tcgcsv/i.test(r.slug)));
  t("every kept row carries its product identity and its five-kinds type", kept.every((r) => typeof r.productId === "string" && typeof r.readType === "string" && typeof r.productKind === "string"));
  t("the product id comes from the href when there is no sku", high.productId === "faux-1" && high.productKind === "single" && sealed.productId === "faux-tin" && sealed.productKind === "sealed");
  t("public slugs are unique and built from the read's own words", new Set(kept.map((r) => r.slug)).size === kept.length && String(high.slug).includes("faux-drake"));
  const live = JSON.parse(await readFile(join(ROOT, "research/assets/public/reads.json"), "utf8"));
  const logoDoc = JSON.parse(await readFile(join(ROOT, "research/assets/public/set-logos.json"), "utf8"));
  const sets = JSON.parse(await readFile(join(ROOT, "research/assets/public/sets.json"), "utf8"));
  const dateDoc = JSON.parse(await readFile(join(ROOT, "data/set-release-dates.json"), "utf8"));
  const liveCtx = { logos: indexLogos(logoDoc), dates: indexDates(sets, dateDoc) };
  applyReadViews(live, liveCtx);
  const liveKept = live.reads.filter((r) => r.view);
  t("full build: every kept row has a view", liveKept.every((r) => ROW_VIEWS.includes(r.view)) && live.reads.every((r) => r.view || live.viewWithheld.some((w) => w.id === r.id)));
  // Rip rows are withheld for their value. Scanner and other board kinds with
  // no view yet (pattern-forming, past-cases and the rest) are withheld with
  // "no view": they stay off the feed until they get a reviewed view, and they
  // do not hold back the rows that pass. Any other withheld row is a failure.
  const NO_VIEW_YET = new Set(["pattern-forming", "pattern-ending", "past-cases", "listings-vs-price", "low", "year", "plain", "set", "mktmove"]);
  const kindById = new Map(live.reads.map((r) => [String(r.id || ""), String(r.kind || "")]));
  t("full build: withheld is only rip rows or kinds with no view yet", live.viewWithheld.every((w) => w.reason === "rip value" || (w.reason === "no view" && NO_VIEW_YET.has(kindById.get(w.id)))));
  t("full build: no sealed condition label", liveKept.every((r) => !sealedCondition(r)));
  t("full build: eras are in the list or empty", liveKept.every((r) => !r.era || ERA_CODES.includes(r.era)));
  t("full build: slugs have no colon or capital", liveKept.every((r) => !r.setSlug || (r.setSlug === r.setSlug.toLowerCase() && !r.setSlug.includes(":") && !EM.test(r.setSlug))));
  t("full build: public slugs carry no catalogue code and are unique", liveKept.every((r) => r.slug && !/tcgcsv/i.test(r.slug)) && new Set(liveKept.map((r) => r.slug)).size === liveKept.length);
  t("full build: every kept row carries product identity and type for a per-collection cut", liveKept.every((r) => typeof r.productId === "string" && typeof r.readType === "string") && liveKept.filter((r) => r.sku).every((r) => r.productId === r.sku));
  t("full build: priceAsOf matches price", liveKept.every((r) => (r.price != null) === (r.priceAsOf != null)));
  t("full build: no dash in new fields", liveKept.every((r) => !hasDash(r)));
  t("full build: quiet pathway keys stay", liveKept.filter((r) => r.pathway).every((r) => r.pathway.id && r.pathway.version && r.pathway.registeredAt));
  const movers = JSON.parse(await readFile(join(ROOT, "research/assets/public/movers.json"), "utf8"));
  const releases = JSON.parse(await readFile(join(ROOT, "research/assets/public/releases.json"), "utf8"));
  live.views = buildViews(live, {
    moversCount: moverCount(movers),
    moversAsOf: movers.asOf,
    releasesCount: releaseCount(releases),
    releasesAsOf: releases.checked || releases.asOf || "",
  });
  const counts = { facts: 0, reads: 0, patterns: 0, news: 0 };
  for (const r of liveKept) counts[r.view] += 1;
  t("full build: counts match a recount", live.views.facts.count === counts.facts && live.views.reads.count === counts.reads && live.views.patterns.count === counts.patterns && live.views.news.count === counts.news && live.views.top.count === liveKept.length && live.views.movers.count === moverCount(movers) && live.views.releases.count === releaseCount(releases));
  t("full build: same-day views ship", live.views.facts.ship === true && live.views.movers.ship === true && live.views.top.ship === true);
  // The release calendar is written by the research job on its own clock, so
  // its day can trail the reads. It follows the 2 day rule, not the same day.
  const relDay = String(releases.checked || releases.asOf || "").slice(0, 10);
  const relAge = Math.round((Date.parse(live.asOf + "T00:00:00Z") - Date.parse(relDay + "T00:00:00Z")) / 86400000);
  t("full build: releases ship follows the 2 day rule", live.views.releases.ship === (releaseCount(releases) > 0 && Number.isFinite(relAge) && relAge <= RELEASES_MAX_DAYS));
  console.log("  field counts " + JSON.stringify(live.views));
  const empty = buildViews({ asOf: "2026-12-02", reads: [] }, { moversCount: 0, moversAsOf: "2026-12-02", releasesCount: 0, releasesAsOf: "2026-12-02" });
  t("an empty view ships false", empty.facts.ship === false && empty.movers.ship === false && empty.releases.ship === false && empty.top.ship === false);
  const stale = buildViews({ asOf: "2026-12-02", reads: [{ view: "facts" }] }, { moversCount: 4, moversAsOf: "2026-11-01", releasesCount: 1, releasesAsOf: "2026-11-01" });
  t("a stale movers asOf ships false", stale.movers.ship === false && stale.releases.ship === false);
  t("facts still ship when their own day matches", stale.facts.ship === true && stale.facts.count === 1);
  t("a release calendar 1 day older ships", releasesView(5, "2026-12-01", "2026-12-02").ship === true);
  t("a release calendar 2 days older ships", releasesView(5, "2026-12-01", "2026-12-03").ship === true);
  t("a release calendar 3 days older does not ship", releasesView(5, "2026-11-30", "2026-12-03").ship === false);
  t("an undated or empty release calendar does not ship", releasesView(5, "", "2026-12-03").ship === false && releasesView(0, "2026-12-03", "2026-12-03").ship === false);
  t("an older release calendar leaves the reads views shipping", (() => { const v = buildViews({ asOf: "2026-12-03", reads: [{ view: "facts" }, { view: "reads" }] }, { moversCount: 4, moversAsOf: "2026-12-03", releasesCount: 5, releasesAsOf: "2026-11-20" }); return v.releases.ship === false && v.facts.ship === true && v.reads.ship === true && v.movers.ship === true && v.top.ship === true; })());
  t("mover count uses the four capped lists", moverCount({ singles: [1, 2], singlesRising: [1], singlesFalling: [], sealedRising: [1], sealedFalling: [1] }) === 3);
  t("a release with no price still counts", releaseCount({ releases: [{ name: "Faux Drop", date: "2026-12-04" }] }) === 1);
  const near = heatmapView("2026-12-02", { asOf: "2026-12-01", rows: [{ id: "a", cells: [{ price: 1 }] }] });
  const far = heatmapView("2026-12-02", { asOf: "2026-10-28", rows: [{ id: "a", cells: [{ price: 1 }] }] });
  const zero = heatmapView("2026-12-02", { asOf: "2026-12-02", rows: [] });
  t("a pulse 1 day older ships", near.ship === true && near.count === 1);
  t("a pulse 35 days older does not ship", far.ship === false && far.count === 1);
  t("a pulse with 0 rows does not ship", zero.ship === false && zero.count === 0);
  const pulse = JSON.parse(await readFile(join(ROOT, "research/assets/public/sealed-market-pulse.json"), "utf8"));
  const heat = heatmapView(live.asOf, pulse);
  t("full build: heatmap uses the published pulse", heat.count === (pulse.rows || []).length && heat.asOf === pulse.asOf);
  t("full build: heatmap ship follows the 2 day rule", heat.ship === (heat.count > 0 && !pulseFreshnessFails(pulse, heat.asOf, live.asOf, 2)));
  console.log("  pulse filled " + filledPulseRows(pulse) + " of " + (pulse.rows || []).length);
  const rot = row({
    id: "rotation-set-faux-set", kind: "rotation", family: "rotation",
    href: "/sets/faux-set#rotation", receipt: { set: "faux-set" }, image: "https://catchemtcg.com/og.png",
  });
  delete rot.price;
  const tile = row({
    id: "rotation-set-tile-set", kind: "rotation", family: "rotation",
    href: "/sets/tile-set#rotation", receipt: { set: "tile-set" }, set: "ME: Tile Set", image: "https://catchemtcg.com/og.png",
  });
  delete tile.price;
  const bare = row({
    id: "rotation-no-set", kind: "rotation", family: "rotation", href: "/rotation", set: "", receipt: {}, image: "https://catchemtcg.com/og.png",
  });
  delete bare.price;
  t("an official logo path is used", officialLogo(rot, ctx) === "https://catchemtcg.com/img/faux1/logo.png");
  t("a tile logo is not used", officialLogo(tile, ctx) === "");
  t("a rotation row with no set keeps no logo", officialLogo(bare, ctx) === "");
  applyReadViews({ asOf: "2026-12-02", reads: [rot, tile, bare] }, ctx);
  t("rotation with an official logo leaves the brand tile", rot.image === "https://catchemtcg.com/img/faux1/logo.png");
  t("rotation with a tile logo keeps the brand tile", tile.image.endsWith("/og.png"));
  t("rotation with no logo keeps the brand tile", bare.image.endsWith("/og.png"));
  const ALLOWED = new Set(["images.pokemontcg.io", "tcgplayer-cdn.tcgplayer.com", "catchemtcg.com"]);
  const imageAllowed = (url) => {
    const s = String(url || "");
    if (s.startsWith("/img/")) return /^\/img\/[A-Za-z0-9./_-]+$/.test(s);
    try { const u = new URL(s); return u.protocol === "https:" && ALLOWED.has(u.hostname); } catch { return false; }
  };
  t("full build: rotation rows with an official logo are not og.png", liveKept.filter((r) => (r.kind === "rotation" || r.family === "rotation") && officialLogo(r, liveCtx) && String(r.image || "").endsWith("/og.png")).length === 0);
  {
    // Dec 11, 2026: og.png is no longer stamped, so the rebuilt board carried
    // blank pictures and this full-build check failed. Every blank gets a real one.
    const blanks = { reads: [
      { id: "b1", kind: "newsline", image: "" },
      { id: "b2", kind: "deep", deep: "era", image: "https://catchemtcg.com/og.png" },
      { id: "b3", kind: "breadth", image: "", movers: [{ image: "https://tcgplayer-cdn.tcgplayer.com/product/1_in_400x400.jpg" }] },
    ] };
    fillBlankReadImages(blanks, liveCtx);
    t("a blank or og picture is filled with an allowed one", blanks.reads.every((r) => imageAllowed(r.image) && !r.image.endsWith("/og.png")));
    t("a blank read with a mover uses the mover picture", blanks.reads[2].image.startsWith("https://tcgplayer-cdn.tcgplayer.com/"));
    t("a news read with no set gets the site cutout", blanks.reads[0].image === SITE_MASCOT);
  }
  t("full build: images stay on allowed hosts or /img", liveKept.every((r) => imageAllowed(r.image)));
  const og = {};
  for (const r of liveKept) {
    if (!String(r.image || "").endsWith("/og.png")) continue;
    const key = `${r.kind}|${r.family || ""}`;
    og[key] = (og[key] || 0) + 1;
  }
  console.log("  og " + JSON.stringify(og));
  return fail;
}
