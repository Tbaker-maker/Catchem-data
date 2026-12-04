import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOutbox, dueOn, fetchFollows, LETTER_HOUR_UTC, letterSummary, lettersSafe, memberMatch, poolFromData, previewLines, putOutbox, renderDryLetters, writeLetterFile } from "../lib/custom-reads-pipe.mjs";
import { isClean } from "../lib/copy-rules.mjs";

export async function run() {
  let fail = 0;
  const t = (name, ok) => { if (ok) console.log(`  ok  ${name}`); else { fail += 1; console.error(`  FAIL ${name}`); } };
  const catalogue = { asOf: "2026-10-18", sets: [{ slug: "me-30th-celebration", name: "ME: 30th Celebration", released: true, prices: [{ id: "tcgcsv-1", name: "Pikachu", number: "001/100", price: 12.5 }, { id: "tcgcsv-2", name: "Eevee", number: "002/100", price: 3 }] }] };
  const sealed = { updatedAt: "2026-10-18T13:00:00Z", products: [{ id: "x-etb", name: "30th Celebration Elite Trainer Box", set: "30th Celebration", tcgPlayerId: "77", dataStatus: "live", askMedian: 80, listingCount: 40 }] };
  const pool = poolFromData({ catalogue, sealed });
  t("pool has a set line, card lines and a sealed line", pool.reads.some((r) => r.kind === "single") && pool.reads.filter((r) => r.kind === "card").length === 2 && pool.reads.some((r) => r.kind === "sealed" && r.set === "me-30th-celebration"));
  t("sealed lines say listings counted and never NM", pool.reads.filter((r) => r.kind === "sealed").every((r) => r.line.includes("listings counted") && !/\bNM\b/.test(r.line) && !/\bsold\b|\bsales\b/i.test(r.line)));
  t("every pool line is clean and has no dashes", pool.reads.every((r) => isClean(r.line) && !/[\u2013\u2014]/.test(r.line)));
  const follow = { id: "123456789012345678", discordId: "123456789012345678", sets: ["me-30th-celebration"], cards: [], sealed: [], kinds: ["single"], frequency: "weekly" };
  t("a set follow gets its set line, not every card", pool.reads.filter((r) => memberMatch(follow, r)).length === 1);
  t("a kind alone does not match the whole catalogue", pool.reads.filter((r) => memberMatch({ kinds: ["single"] }, r)).length === 0);
  t("a watched card matches", pool.reads.some((r) => memberMatch({ cards: ["tcgcsv-1"] }, r) && r.cardId === "tcgcsv-1"));
  t("a watched sealed product matches", pool.reads.some((r) => memberMatch({ sealed: ["tcgcsv-77"] }, r) && r.kind === "sealed"));
  const codes = poolFromData({ catalogue: { asOf: "2026-10-23", sets: [{ slug: "me-30th-celebration", name: "ME: 30th Celebration", released: true, prices: [{ id: "c1", name: "Mew - R/RGB", number: "R/RGB", price: 4824.92 }, { id: "c2", number: "B/RGB", price: 9000 }, { id: "c3", name: "Lugia", number: "149/147", price: 211.6 }] }] } });
  const codeLine = codes.reads.find((r) => r.kind === "single")?.line || "";
  t("set lines show card name plus number, never a bare code", codeLine.includes("Mew R/RGB at $4,824.92") && codeLine.includes("Lugia 149/147") && !codeLine.includes("#") && codeLine.includes("as of Oct 23"));
  const shown = previewLines(pool);
  t("the reads preview names the cards and the date", shown.lines["set:me-30th-celebration"].includes("Pikachu 001/100") && shown.lines["set:me-30th-celebration"].includes("as of Oct 18") && shown.links["set:me-30th-celebration"].some((row) => row.id === "tcgcsv-1" && row.name.includes("Pikachu")));
  t("a read missing a product id never reaches the preview", !previewLines(codes).lines["set:me-30th-celebration"]);
  const nameless = poolFromData({ catalogue: { asOf: "2026-10-23", sets: [{ slug: "me-30th-celebration", name: "ME: 30th Celebration", released: true, prices: [{ id: "tcgcsv-9", number: "R/RGB", price: 10 }] }] } });
  t("a read missing a title never reaches the preview", !previewLines(nameless).lines["set:me-30th-celebration"]);
  const wfp = readFileSync(new URL("../../.github/workflows/update-sealed-prices.yml", import.meta.url), "utf8");
  t("set lines are built before the public-data publish", wfp.indexOf("node scripts/build-post-office-catalogue.mjs") > -1 && wfp.indexOf("node scripts/build-post-office-catalogue.mjs") < wfp.indexOf("node scripts/publish-public-data.mjs") && wfp.includes("git add research/assets/public/reads-preview.json"));
  const sunday = "2026-10-18";
  const now = Date.parse("2026-10-18T04:00:00Z");
  t("weekly lands on Sunday", dueOn(follow, sunday, now) && !dueOn(follow, "2026-10-19", now));
  t("a fresh Save gets a first read the next night", dueOn({ ...follow, savedAt: "2026-10-19T17:00:00Z" }, "2026-10-20", Date.parse("2026-10-20T04:00:00Z")));
  t("monthly and quarterly land on day one", dueOn({ frequency: "monthly" }, "2026-11-01", now) && !dueOn({ frequency: "quarterly" }, "2026-11-01", now) && dueOn({ frequency: "quarterly" }, "2026-10-01", now));
  const out = buildOutbox({ follows: [follow, { id: "bad" }, { ...follow, id: "222222222222", discordId: "222222222222", sets: ["nope"] }], pool, now });
  t("outbox holds one DM per due member with reads", out.members.length === 1 && out.members[0].discordId === "123456789012345678" && out.members[0].reads.length === 1 && out.counts.quiet === 1);
  t("outbox lead is clean", isClean(out.members[0].lead) && !/[\u2013\u2014]/.test(out.members[0].lead));
  let seen = null;
  const fake = async (url, init = {}) => { seen = { url: String(url), init }; return new Response(JSON.stringify(init.method === "PUT" ? { ok: true, members: 1 } : { ok: true, follows: [follow] }), { status: 200 }); };
  const got = await fetchFollows({ base: "https://catchemtcg.com", token: "secret-token", fetchImpl: fake });
  t("follows come from the export endpoint with a bearer", got.length === 1 && seen.url.endsWith("/api/reads/export") && seen.init.headers.authorization === "Bearer secret-token");
  await putOutbox({ base: "https://catchemtcg.com", token: "secret-token", outbox: out, fetchImpl: fake });
  t("the outbox goes back with PUT and no counts", seen.init.method === "PUT" && !JSON.parse(seen.init.body).counts);
  const script = readFileSync(new URL("../build-custom-reads-members.mjs", import.meta.url), "utf8");
  t("the member script never logs the token or writes member files", !/console\.log\([^)]*token/.test(script) && !script.includes("writeFile"));
  const wf = readFileSync(new URL("../../.github/workflows/update-sealed-prices.yml", import.meta.url), "utf8");
  const letterWf = readFileSync(new URL("../../.github/workflows/reads-letter.yml", import.meta.url), "utf8");
  t("the price run no longer swallows the letter step", !wf.includes("build-custom-reads-members.mjs") && !wf.includes("member reads not sent tonight"));
  t("the letter workflow is 15:00 UTC every day and names the secret", LETTER_HOUR_UTC === 15 && letterWf.includes('cron: "0 15 * * *"') && letterWf.includes("CUSTOM_READS_TOKEN") && letterWf.includes("issue 573") && letterWf.includes("reads-letter-dry.json"));
  const fixture = {
    day: "2026-11-25",
    members: [{ discordId: "123456789012345678", email: "member@example.com", lead: "Your weekly Catch'em read, Nov 25.", reads: [{ line: "Pikachu is $1.00, as of Nov 25." }] }],
  };
  const dry = renderDryLetters(fixture);
  const dir = mkdtempSync(join(tmpdir(), "reads-dry-"));
  const artifact = join(dir, "reads-letter-dry.json");
  await writeLetterFile(artifact, dry);
  const raw = readFileSync(artifact, "utf8");
  t("a dry run artifact from a fixture outbox masks the address and sends nothing", dry.sent === 0 && dry.armed === false && dry.letters.length === 1 && dry.letters[0].to === "m***@example.com" && dry.letters[0].text.includes("Pikachu") && !raw.includes("member@example.com") && !raw.includes("123456789012345678") && lettersSafe(dry) && !lettersSafe({ letters: [{ to: "member@example.com" }] }));
  rmSync(dir, { recursive: true, force: true });
  const summary = letterSummary({
    day: "2026-11-25",
    counts: { members: 2, notDue: 1, quiet: 1 },
    posted: true,
    email: { armed: false, sent: 0, skipped: 2, reasons: { "email key unset": 1, "not confirmed": 1 } },
  });
  t("the summary names built, posted, armed, sent and skipped reasons", summary.includes("built: 2") && summary.includes("posted: yes") && summary.includes("armed: no") && summary.includes("sent: 0") && summary.includes("email key unset: 1") && summary.includes("not confirmed: 1") && !summary.includes("@"));
  t("a catalog day is not the letter clock", dueOn({ frequency: "daily" }, "2026-11-25", Date.parse("2026-11-25T15:00:00Z")) === true);

  const named = poolFromData({
    catalogue: {
      asOf: "2026-10-18",
      sets: [
        {
          slug: "sv-prismatic-evolutions",
          name: "SV: Prismatic Evolutions",
          era: "Scarlet & Violet",
          released: true,
          prices: [
            { id: "tcgcsv-9001", number: "161/131", price: 1250.07, name: "Umbreon ex - 161/131", rarity: "Special Illustration Rare", printing: "Holofoil" },
            { id: "tcgcsv-9002", number: "004/131", price: 2, name: "Pikachu", rarity: "Common", printing: "Normal" },
            { id: "tcgcsv-9003", number: "170/131", price: 40, name: "Amarys - 170/131", rarity: "Ultra Rare", printing: "Holofoil" },
          ],
        },
        {
          slug: "swsh07-evolving-skies",
          name: "SWSH07: Evolving Skies",
          era: "Sword & Shield",
          released: true,
          prices: [
            { id: "tcgcsv-9004", number: "215/203", price: 80, name: "Umbreon VMAX - 215/203", rarity: "Rare Holo", printing: "Holofoil" },
          ],
        },
      ],
    },
    sealed: {
      updatedAt: "2026-10-18T13:00:00Z",
      products: [
        { id: "fake-etb", name: "Prismatic Evolutions Elite Trainer Box", set: "Prismatic Evolutions", tcgPlayerId: "90077", dataStatus: "live", askMedian: 90, listingCount: 12 },
      ],
    },
  });
  const umbreon = named.reads.find((row) => row.cardId === "tcgcsv-9001");
  t("a card line names the card, the number, and the set", umbreon && umbreon.line.startsWith("Umbreon ex 161/131, Prismatic Evolutions is ") && umbreon.art === "Special Illustration Rare");
  t("pokemon matches that card and not a different one", memberMatch({ pokemon: ["Umbreon"], kinds: ["single"] }, umbreon) === true && memberMatch({ pokemon: ["Eevee"], kinds: ["single"] }, umbreon) === false);
  t("a rarity pick uses the art type", named.reads.filter((row) => memberMatch({ rarities: ["Special Illustration Rare"], kinds: ["single"] }, row)).every((row) => row.art === "Special Illustration Rare") && named.reads.some((row) => memberMatch({ rarities: ["Special Illustration Rare"], kinds: ["single"] }, row)));
  t("ultra rare matches the printed rarity when the art type is full art", named.reads.some((row) => row.cardId === "tcgcsv-9003" && row.art === "Full Art" && memberMatch({ rarities: ["Ultra Rare"], kinds: ["single"] }, row)));
  t("an era pick matches the set line and not another era", named.reads.some((row) => row.kind === "single" && row.set === "sv-prismatic-evolutions" && memberMatch({ eras: ["Scarlet and Violet"], kinds: ["single"] }, row)) && !named.reads.some((row) => row.set === "swsh07-evolving-skies" && memberMatch({ eras: ["Scarlet and Violet"], kinds: ["single"] }, row)));
  t("a set follow still skips the card lines", named.reads.filter((row) => memberMatch({ sets: ["sv-prismatic-evolutions"], kinds: ["single"] }, row)).length === 1);
  const fakeId = "900000000000000101";
  const picks = [
    { discordId: fakeId, pokemon: ["Umbreon"], kinds: ["single"], frequency: "daily" },
    { discordId: "900000000000000102", rarities: ["Special Illustration Rare"], kinds: ["single"], frequency: "daily" },
    { discordId: "900000000000000103", eras: ["Scarlet and Violet"], kinds: ["single"], frequency: "daily" },
    { discordId: "900000000000000104", sets: ["sv-prismatic-evolutions"], kinds: ["single"], frequency: "daily" },
    { discordId: "900000000000000105", cards: ["tcgcsv-9002"], kinds: ["single"], frequency: "daily" },
    { discordId: "900000000000000106", sealed: ["tcgcsv-90077"], kinds: ["sealed"], frequency: "daily" },
    { discordId: "900000000000000107", news: true, frequency: "daily" },
    { discordId: "900000000000000108", frequency: "daily" },
  ];
  const news = [{ headline: "Set page dated", line: "The set page names the day.", url: "https://press.pokemon.com/en/example", source: "Pokemon press", date: "2026-10-15" }];
  const boxed = buildOutbox({ follows: picks, pool: named, news, now });
  t("each pick type gets a line and an empty follow stays quiet", boxed.members.length === 7 && boxed.counts.quiet === 1 && boxed.members.every((row) => row.reads.length || row.news));
  const byId = new Map(boxed.members.map((row) => [row.discordId, row]));
  t("pokemon, rarity, era, set, card, and sealed each produce a line", ["900000000000000102", "900000000000000103", "900000000000000104", "900000000000000105", "900000000000000106"].every((id) => byId.get(id)?.reads?.length === 1) && byId.get(fakeId)?.reads?.length === 2);
  t("the pokemon line is the named card", byId.get(fakeId).reads[0].line.includes("Umbreon ex 161/131, Prismatic Evolutions"));
  const dmLines = boxed.members.flatMap((row) => [row.lead, ...row.reads.map((item) => item.line), ...(row.news || []).flatMap((item) => [item.headline, item.line])]);
  t("every generated line passes the advice checker", dmLines.length > 0 && dmLines.every((line) => isClean(line) && !/[\u2013\u2014]/.test(line) && !/\bsold\b|\bsales\b/i.test(line)));
  const preview = previewLines(named);
  t("preview lines have no member id", !JSON.stringify(preview).includes("discord") && preview.lines["pokemon:Umbreon"].includes("Umbreon ex 161/131, Prismatic Evolutions") && preview.lines["rarity:Special Illustration Rare"].includes("Umbreon ex 161/131"));
  t("the sealed preview is listings counted", preview.lines["product:sealed"].includes("listings counted") && !/\bNM\b/.test(preview.lines["product:sealed"]));
  const shipped = JSON.parse(readFileSync(new URL("../../research/assets/public/reads-preview.json", import.meta.url), "utf8"));
  const shippedLines = Object.values(shipped.lines || {});
  t("the shipped preview is clean, dated, and has no member id", shipped.asOf && shippedLines.length >= 8 && shippedLines.every((line) => isClean(line) && /as of /.test(line) && !/[\u2013\u2014]/.test(line)) && !JSON.stringify(shipped).includes("discord") && String(shipped.lines["rarity:Special Illustration Rare"] || "").includes("Umbreon ex 161/131, Prismatic Evolutions"));
  const heldPool = poolFromData({
    catalogue: {
      asOf: "2026-10-18",
      sets: [{
        slug: "sv-prismatic-evolutions",
        name: "SV: Prismatic Evolutions",
        released: true,
        prices: [
          { id: "tcgcsv-1", number: "1/10", price: 5, name: "Pikachu" },
          { id: "tcgcsv-2", number: "2/10", price: 9, name: "Held card", held: true },
          { id: "tcgcsv-3", number: "3/10", price: 8, name: "Price being checked", priceStatus: "checking" },
        ],
      }],
    },
    sealed: {
      updatedAt: "2026-10-18T13:00:00Z",
      products: [
        { id: "live", name: "Prismatic Evolutions ETB NM", set: "Prismatic Evolutions", tcgPlayerId: "55", dataStatus: "live", askMedian: 40, listingCount: 6 },
        { id: "held", name: "Held box", set: "Prismatic Evolutions", tcgPlayerId: "56", dataStatus: "live", askMedian: 40, listingCount: 6, priceStatus: "held" },
      ],
    },
  });
  const heldBlob = JSON.stringify(heldPool);
  t("held and price being checked stay out of the pool", !heldPool.reads.some((row) => row.cardId === "tcgcsv-2" || row.cardId === "tcgcsv-3" || row.cardId === "tcgcsv-56") && !/price being checked/i.test(heldBlob) && !heldPool.reads.some((row) => row.kind === "sealed" && /\bNM\b/.test(row.line)));
  const heldOut = buildOutbox({ follows: [{ discordId: "123456789012345678", cards: ["tcgcsv-1"], kinds: ["single"], frequency: "daily" }], pool: heldPool, now });
  t("the outbox keeps a public card id and never an email", heldOut.members[0].reads[0].cardId === "tcgcsv-1" && heldOut.members[0].reads[0].name === "Pikachu" && !JSON.stringify(heldOut).includes("@") && !JSON.stringify(heldOut).includes("email"));
  const breadth = {
    asOf: "2026-11-25",
    sections: [{
      id: "breadth",
      title: "Market breadth",
      facts: [
        { text: "7 day product breadth: 4 up, 1 down, 1 flat, of 6 products on both days, 2026-11-18 to 2026-11-25.", source: "TCGCSV daily", date: "2026-11-25" },
        { text: "Modern sets: 4 of 52 up over 7 days. All products on both days: 4 of 6 up. As of 2026-11-25.", source: "market-meter.json and TCGCSV daily", date: "2026-11-25" },
        { text: "Singles index up 1% from 100 on 2026-11-18 to 101 on 2026-11-25.", source: "indexes.json", date: "2026-11-25" },
      ],
      sinceLastWeek: "No prior week on file.",
      plain: "Talk is held. These lines are prices and listings counted only.",
      asOf: "2026-11-25",
    }],
  };
  const pointed = buildOutbox({
    follows: [{ discordId: "123456789012345678", points: ["breadth"], frequency: "weekly", sets: [], cards: [] }],
    pool: { day: "2026-11-22", reads: [] },
    moodGap: breadth,
    now: Date.parse("2026-11-22T12:00:00Z"),
  });
  t("a breadth point is one letter section with fake facts", pointed.members.length === 1 && pointed.members[0].sections.length === 1 && pointed.members[0].sections[0].id === "breadth" && pointed.members[0].sections[0].facts.length === 3 && pointed.members[0].sections[0].facts.every((row) => row.source && row.date));
  t("the breadth section stays clean", JSON.stringify(pointed).includes("listings counted") && !JSON.stringify(pointed).includes("@") && !/[\u2013\u2014]/.test(JSON.stringify(pointed)));
  return fail;
}

if (process.argv[1] && process.argv[1].endsWith("custom-reads-pipe.suite.mjs")) {
  const n = await run();
  if (n) process.exit(1);
}
