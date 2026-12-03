import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { flag } from "../flags.mjs";
import { flagLine } from "../lib/copy-rules.mjs";
import { assessThin } from "../lib/thin-trading.mjs";
import {
  deliverWatchAlerts,
  digestVariant,
  watchAlerts,
  watchDigest,
  watchSentence,
} from "../lib/watch-alerts.mjs";

const SOURCE = "TCGplayer market";

function snap(date, rows) {
  return { date, source: SOURCE, rows };
}

function single(id, price, extra = {}) {
  return { id, price, kind: "single", printing: "Holofoil", name: "Fixture Single", ...extra };
}

function item(over) {
  return { productId: "card-1", name: "Fixture Single", kind: "single", direction: "up", line: 11, ...over };
}

export async function run() {
  let fail = 0;
  const t = (name, cond) => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}`); }
  };

  const up = watchAlerts({
    watchlist: [item({ productId: "card-up" })],
    previous: snap("2026-12-01", [single("card-up", 10)]),
    current: snap("2026-12-02", [single("card-up", 12)]),
  });
  t("a price that crosses up alerts", up.alerts.length === 1 && up.alerts[0].direction === "up");
  t("the alert keeps old, new, percent, date and source", up.alerts[0].oldPrice === 10 && up.alerts[0].newPrice === 12 && up.alerts[0].pct === 20 && up.alerts[0].date === "2026-12-02" && up.alerts[0].source === SOURCE);

  const down = watchAlerts({
    watchlist: [item({ productId: "card-down", direction: "down", line: 11 })],
    previous: snap("2026-12-01", [single("card-down", 14)]),
    current: snap("2026-12-02", [single("card-down", 9)]),
  });
  t("a price that crosses down alerts", down.alerts.length === 1 && down.alerts[0].direction === "down" && down.alerts[0].pct < 0);

  const quiet = watchAlerts({
    watchlist: [item({ productId: "card-quiet", line: 10 })],
    previous: snap("2026-12-01", [single("card-quiet", 12)]),
    current: snap("2026-12-02", [single("card-quiet", 14)]),
  });
  t("no alert without a cross", quiet.alerts.length === 0 && quiet.skipped[0].reason === "same-side");

  const heldRow = watchAlerts({
    watchlist: [item({ productId: "card-held" })],
    previous: snap("2026-12-01", [single("card-held", 10)]),
    current: snap("2026-12-02", [single("card-held", 12, { held: true })]),
  });
  t("a held row is skipped", heldRow.alerts.length === 0 && heldRow.skipped[0].reason === "held");

  const heldId = watchAlerts({
    watchlist: [item({ productId: "tcgcsv-5" })],
    previous: snap("2026-12-01", [single(5, 10)]),
    current: snap("2026-12-02", [single(5, 12)]),
    heldIds: ["tcgcsv-5"],
  });
  t("a hold id skips the same card", heldId.alerts.length === 0 && heldId.skipped[0].reason === "held");

  const checking = watchAlerts({
    watchlist: [item({ productId: "card-check" })],
    previous: snap("2026-12-01", [single("card-check", 10)]),
    current: snap("2026-12-02", [single("card-check", 12, { priceStatus: "checking" })]),
  });
  t("a checking price is skipped", checking.alerts.length === 0 && checking.skipped[0].reason === "held");

  const points = [["2026-12-01", 10], ["2026-12-02", 20]];
  const thinVerdict = assessThin(points, "2026-12-02", { market: 20 });
  t("the existing thin gate calls this pair thin", thinVerdict.thin === true && thinVerdict.canLead === false);
  const thin = watchAlerts({
    watchlist: [item({ productId: "card-thin", line: 15 })],
    previous: snap("2026-12-01", [single("card-thin", 10)]),
    current: snap("2026-12-02", [single("card-thin", 20)]),
    series: { "card-thin": points },
  });
  t("a thin series is skipped", thin.alerts.length === 0 && thin.skipped[0].reason === "thin");
  const jump = watchAlerts({
    watchlist: [item({ productId: "card-jump", line: 15 })],
    previous: snap("2026-12-01", [single("card-jump", 10)]),
    current: snap("2026-12-02", [single("card-jump", 20)]),
  });
  t("a large cross without a thin flag still alerts", jump.alerts.length === 1);

  const mixed = watchAlerts({
    watchlist: [item({ productId: "card-mix" })],
    previous: snap("2026-12-01", [single("card-mix", 10, { printing: "Holofoil" })]),
    current: snap("2026-12-02", [single("card-mix", 12, { printing: "Normal" })]),
  });
  t("a different printing is not a cross", mixed.alerts.length === 0 && mixed.skipped[0].reason === "printing");

  const small = watchAlerts({
    watchlist: [item({ productId: "card-pct", line: 10.2, pct: 10 })],
    previous: snap("2026-12-01", [single("card-pct", 10)]),
    current: snap("2026-12-02", [single("card-pct", 10.5)]),
  });
  t("a cross under the chosen percent is skipped", small.alerts.length === 0 && small.skipped[0].reason === "pct");

  const sealed = watchAlerts({
    watchlist: [{ productId: "box-1", name: "Fixture Tin", kind: "sealed", direction: "up", line: 11 }],
    previous: snap("2026-12-01", [{ id: "box-1", name: "Fixture Tin", kind: "sealed", price: 10, condition: "NM", printing: "NM" }]),
    current: snap("2026-12-02", [{ id: "box-1", name: "Fixture Tin", kind: "sealed", price: 12, condition: "Near Mint" }]),
  });
  t("sealed can cross", sealed.alerts.length === 1 && sealed.alerts[0].kind === "sealed");
  const sealedBlob = JSON.stringify(sealed.alerts[0]);
  t("sealed has no condition field", sealed.alerts[0].condition == null && sealed.alerts[0].printing == null && !/"NM"/.test(sealedBlob));

  const ceiling = watchAlerts({
    watchlist: [{ productId: "box-2", name: "Fixture Box", kind: "sealed", direction: "up", line: 11 }],
    previous: snap("2026-12-01", [{ id: "box-2", kind: "sealed", price: 10, priceCeiling: 11 }]),
    current: snap("2026-12-02", [{ id: "box-2", kind: "sealed", price: 12, priceCeiling: 11 }]),
  });
  t("a sealed price over its own ceiling is skipped", ceiling.alerts.length === 0 && ceiling.skipped[0].reason === "held");

  const ebay = watchAlerts({
    watchlist: [item({ productId: "card-ebay" })],
    previous: { date: "2026-12-01", source: "ebay-browse-api", rows: [single("card-ebay", 10)] },
    current: { date: "2026-12-02", source: "ebay-browse-api", rows: [single("card-ebay", 12)] },
  });
  t("an ebay ask is not a price alert", ebay.alerts.length === 0 && ebay.skipped[0].reason === "source");

  let zero = "v0";
  let one = "v1";
  for (let i = 0; i < 30; i += 1) {
    const id = `item${i}`;
    if (digestVariant(id) === 0) zero = id;
    if (digestVariant(id) === 1) one = id;
  }
  const sample = {
    name: "Fixture Single",
    kind: "single",
    direction: "up",
    line: 11,
    oldPrice: 10,
    newPrice: 12,
    pct: 20,
    date: "2026-12-02",
    fromDate: "2026-12-01",
    source: SOURCE,
  };
  const first = watchSentence({ ...sample, productId: zero }, 0);
  const second = watchSentence({ ...sample, productId: one }, 1);
  t("wording varies across items", first !== second && first.includes("$10.00") && second.includes("$12.00"));

  const digest = watchDigest([
    { ...sample, productId: zero, name: "Fixture Single" },
    { ...sample, productId: one, name: "Fixture Tin", kind: "sealed" },
  ]);
  t("the digest ends caught up", digest.text.endsWith("You're all caught up."));
  t("digest copy passes the shared rules", flagLine(digest.text, { house: true }).length === 0 && digest.flags.length === 0);
  t("digest has no em or en dashes", !/[\u2013\u2014]/.test(digest.text) && !digest.text.includes(" - "));
  t("digest has no condition label", !/\b(NM|LP|MP|HP|DMG|Near Mint)\b/.test(digest.text));
  t("digest has no urgency or streak", !/\b(streak|hurry|urgent|guaranteed|you should)\b/i.test(digest.text));
  const sealedLine = watchDigest([sealed.alerts[0]]).text;
  t("sealed digest has no condition label", !/\b(NM|LP|MP|HP|DMG|Near Mint)\b/.test(sealedLine));

  const empty = watchDigest([]);
  t("an empty list is still caught up", empty.text.includes("Nothing you watch crossed a line.") && empty.text.endsWith("You're all caught up."));

  const many = watchDigest(Array.from({ length: 7 }, (_, i) => ({ ...sample, productId: `many-${i}`, name: `Fixture ${i}` })));
  t("the digest stays one screen", many.text.includes("1 more crossed a line.") && many.text.endsWith("You're all caught up."));

  const prevEnv = process.env.WATCH_ALERTS;
  delete process.env.WATCH_ALERTS;
  t("WATCH_ALERTS defaults off", flag("WATCH_ALERTS") === false);
  process.env.WATCH_ALERTS = "1";
  t("WATCH_ALERTS env 1 is the only on switch", flag("WATCH_ALERTS") === true);
  process.env.WATCH_ALERTS = "0";
  t("WATCH_ALERTS env 0 stays off", flag("WATCH_ALERTS") === false);
  if (prevEnv == null) delete process.env.WATCH_ALERTS;
  else process.env.WATCH_ALERTS = prevEnv;

  t("flag off delivers nothing", deliverWatchAlerts(up.alerts, false).length === 0);
  t("flag on still has no sender", deliverWatchAlerts(up.alerts, true).length === 1);

  const dry = await readFile(new URL("../watch-alerts-dry-run.mjs", import.meta.url), "utf8");
  t("the dry run does not post or fetch", !/fetch\s*\(/.test(dry) && !/discord/i.test(dry) && !/webhook/i.test(dry) && !/nodemailer/i.test(dry));
  t("the dry run never marks a send", /sent:\s*false/.test(dry));

  return fail;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const failed = await run();
  process.exit(failed === 0 ? 0 : 1);
}
