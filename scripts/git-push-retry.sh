#!/bin/sh
# Push the current commit. If main moved, rebase and try again.
# Three tries.
# GIT_PUSH_RETRY_MODE=day: warn, name the day, exit 0. The price commit carries the file.
# GIT_PUSH_RETRY_MODE=price: warn, write the run summary, exit 0. Publish still runs.
# Any other mode exits 1, matching the updated-prices step.
set -u
mode="${GIT_PUSH_RETRY_MODE:-strict}"
day="${GIT_PUSH_RETRY_DAY:-unknown}"
pushed=0
n=1
reason=""
while [ "$n" -le 3 ]; do
  err=$(git push 2>&1) && { pushed=1; break; }
  reason=$(printf '%s' "$err" | tr '\n' ' ' | sed 's/[[:space:]]*$//')
  echo "push rejected (attempt $n). Rebasing onto moved main."
  if ! git pull --rebase --autostash origin main; then
    if ! node scripts/resolve-listing-counts-conflict.mjs; then
      git rebase --abort >/dev/null 2>&1 || true
      reason="unresolved rebase conflict"
      if [ "$mode" = "strict" ]; then
        echo "::warning::Unresolved rebase conflict on attempt $n."
        exit 1
      fi
    fi
  fi
  if [ "${GIT_PUSH_RETRY_NO_SLEEP:-}" != "1" ] && [ "$n" -lt 3 ]; then
    sleep 5
  fi
  n=$((n + 1))
done
if [ "$pushed" = "1" ]; then
  exit 0
fi
if [ -z "$reason" ]; then
  reason="push rejected"
fi
if [ "$mode" = "day" ]; then
  msg="TCGCSV day ${day} was committed locally but not pushed after 3 tries. Reason: ${reason}. The price commit below carries the day file."
  echo "::warning::${msg}"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$msg" >> "$GITHUB_STEP_SUMMARY"
  fi
  exit 0
fi
if [ "$mode" = "price" ]; then
  msg="Price data push was still rejected after 3 tries. Reason: ${reason}. Publish still runs."
  echo "::warning::${msg}"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$msg" >> "$GITHUB_STEP_SUMMARY"
  fi
  exit 0
fi
echo "push failed after 3 tries. Reason: ${reason}"
exit 1
