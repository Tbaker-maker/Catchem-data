#!/usr/bin/env bash
# The nightly rebuild, step for step, as "Rebuild outputs on today's day
# (before the tests)" in .github/workflows/update-sealed-prices.yml runs it.
# The evening pre-check (nightly-precheck.yml) runs this, then the same tests,
# so a rebuilt board that the tests would withhold is caught hours before the
# price run. scripts/check-rebuild-parity.mjs fails when the two lists drift.
# Writes /tmp/rebuild.log in the test log format triage-tests.mjs reads.
: > /tmp/rebuild.log
echo "── rebuild ──" >> /tmp/rebuild.log
ok=0; bad=0
step() {
  local t0 now
  t0=$(date +%s)
  if node "scripts/$1" > /tmp/rebuild-step.log 2>&1; then ok=$((ok+1)); now=$(date +%s); echo "  ✓ rebuild: $1 ($((now - t0))s)" >> /tmp/rebuild.log
  else bad=$((bad+1)); now=$(date +%s); tail -20 /tmp/rebuild-step.log; grep -E "Error|FAIL" /tmp/rebuild-step.log | head -5 | sed 's/^/    FAIL /' >> /tmp/rebuild.log; echo "  ✗ rebuild: $1 ($((now - t0))s)" >> /tmp/rebuild.log; fi
}
step build-tcgcsv-catalogue-map.mjs
step build-premium-ratio.mjs
step build-public-bundle.mjs
step build-rip-roi.mjs
step build-pack-math.mjs
step build-index-history.mjs
step build-condition-ladder.mjs
step build-feed.mjs
step build-feed.mjs
step write-item-reads.mjs
step check-board-sync.mjs
step write-morning-card.mjs
step write-feature-data.mjs
step write-supply-lead.mjs
step write-set-value.mjs
echo "" >> /tmp/rebuild.log
echo "$ok passed · $bad failed" >> /tmp/rebuild.log
cat /tmp/rebuild.log
