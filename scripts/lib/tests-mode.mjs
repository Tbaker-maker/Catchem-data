// scripts/lib/tests-mode.mjs
// Break-glass test mode for the nightly price run (Update sealed prices).
//
//   full        default. Scheduled runs, and a manual run that does not pick
//               price-only, run scripts/tests/run-tests.mjs exactly as before.
//   price-only  manual workflow_dispatch only. Runs only the price safety
//               checks below, each in its own child process, so an upstream
//               change in a non-price check (a Costco registry row, a set
//               source group, a reads suite) cannot hold back the daily prices.
//               Every price safety check still blocks.
//
// The list is an allowlist on purpose: a test file added later is skipped in
// price-only mode and named in the skipped list, never silently counted as run.

export const FULL = "full";
export const PRICE_ONLY = "price-only";

/** price-only only when a person dispatched the run and picked it. Everything else is full. */
export function resolveTestsMode(eventName, input) {
  if (String(eventName || "") === "workflow_dispatch" && String(input || "").trim() === PRICE_ONLY) return PRICE_ONLY;
  return FULL;
}

// Price safety checks kept in price-only mode. "inline" entries are checks
// written straight into run-tests.mjs (not their own file); price-only-tests.mjs
// runs the same assertions through runPriceOnlyInlineChecks.
export const PRICE_SAFETY_CHECKS = [
  { name: "price-trust.test.mjs", kind: "file", why: "a price publishes only when the same printing and condition agree" },
  { name: "listing-sample.test.mjs", kind: "file", why: "listing samples keep printings and conditions apart, MP never becomes NM" },
  { name: "price-sanity.test.mjs", kind: "file", why: "price source and outlier bands" },
  { name: "tcgcsv-day-guard.test.mjs", kind: "file", why: "a published TCGCSV day is never rewritten, the early day commit stays before the tests" },
  { name: "publish-checks.test.mjs", kind: "file", why: "the guarded public-data publish refuses a bad build" },
  { name: "ebay-nonblocking.test.mjs", kind: "file", why: "an eBay failure never gates the TCGplayer and PPT publish" },
  { name: "no-ppt-public.test.mjs", kind: "file", why: "no private PPT history in public outputs" },
  { name: "no-ppp-raw-public.test.mjs", kind: "file", why: "no raw PkmnPrices rows in public outputs" },
  { name: "high-value-spike.test.mjs", kind: "file", why: "a one day high value spike does not ship" },
  { name: "index-baskets.test.mjs", kind: "file", why: "index basket math" },
  { name: "singles-index.test.mjs", kind: "file", why: "singles index basket rules" },
  { name: "sealed-tcg-price.suite.mjs", kind: "file", why: "sealed prices are TCGplayer market, never an eBay ask" },
  { name: "sealed-no-nm.suite.mjs", kind: "file", why: "sealed prices carry no NM condition label" },
  { name: "same-printing.suite.mjs", kind: "file", why: "price moves stay on one printing" },
  { name: "stale-market.suite.mjs", kind: "file", why: "a frozen market is flagged stale" },
  { name: "sealed-price-outliers.suite.mjs", kind: "file", why: "sealed price outlier flags" },
  { name: "price-stamp.suite.mjs", kind: "file", why: "the price clock and day are never invented" },
  { name: "price-gap-archive.suite.mjs", kind: "file", why: "a nightly price is never replaced by an archive row" },
  { name: "copy-rules.suite.mjs", kind: "file", why: "copy rules" },
  { name: "advice-list.suite.mjs", kind: "file", why: "advice wording" },
  { name: "creator-names.suite.mjs", kind: "file", why: "no watched creator name in public files" },
  { name: "lock-regression.suite.mjs", kind: "file", why: "LOCK.md gates: sealed price source labels, no sold wording" },
  { name: "real-listing.suite.mjs", kind: "file", why: "junk, opened and damaged listings lose, price floor vs median" },
  { name: "sealed-id-match.test.mjs", kind: "file", why: "a sealed product is matched to the right TCGplayer product, editions stay apart" },
  { name: "sealed-tcg-coverage.suite.mjs", kind: "file", why: "fake SKUs stay out of sealed prices" },
  { name: "price-days-on-file.suite.mjs", kind: "file", why: "dated price counts use every real dated price on file" },
  { name: "premium-history.test.mjs", kind: "file", why: "a nightly price is not replaced by an archive point" },
  { name: "public-index-line.test.mjs", kind: "file", why: "public index line" },
  { name: "index-history.test.mjs", kind: "file", why: "long index history, chain linked" },
  { name: "stress.test.mjs", kind: "file", why: "index stress" },
  { name: "inline: index math", kind: "inline", why: "index level math and composition invariance" },
  { name: "inline: sealed premium (thin-n aware)", kind: "inline", why: "sealed premium math" },
  { name: "inline: merge-by-date (8-vs-329 guard)", kind: "inline", why: "a small fresh day never replaces price history" },
  { name: "inline: chain-linked entry", kind: "inline", why: "a new constituent does not jump a chain-linked index" },
];

export const priceSafetyFiles = () => PRICE_SAFETY_CHECKS.filter((c) => c.kind === "file").map((c) => c.name);

// The summary line triage looks for (scripts/lib/test-tiers.mjs DONE).
export const SUMMARY_LINE = /^\d+ passed · \d+ failed$/m;
export const logFinished = (text) => SUMMARY_LINE.test(String(text || ""));

/**
 * Retry rule for the Unit tests step.
 *   full: always retry once after a failure (unchanged behavior).
 *   price-only: retry once only when the first attempt finished with a summary
 *   line (a test failed, maybe a flake). No summary line means the runner
 *   crashed, which is deterministic, so the second run is skipped.
 */
export function shouldRetry({ mode, firstExit, firstLog }) {
  if (Number(firstExit) === 0) return false;
  if (mode !== PRICE_ONLY) return true;
  return logFinished(firstLog);
}
