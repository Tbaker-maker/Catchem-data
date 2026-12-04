#!/bin/sh
# Push the current commit. If main moved, rebase and try again.
# Three tries. A push that is still rejected exits 1.
set -u
pushed=0
n=1
while [ "$n" -le 3 ]; do
  if git push; then
    pushed=1
    break
  fi
  echo "push rejected (attempt $n). Rebasing onto moved main."
  if ! git pull --rebase --autostash origin main; then
    node scripts/resolve-listing-counts-conflict.mjs || exit 1
  fi
  if [ "${GIT_PUSH_RETRY_NO_SLEEP:-}" != "1" ] && [ "$n" -lt 3 ]; then
    sleep 5
  fi
  n=$((n + 1))
done
if [ "$pushed" != "1" ]; then
  echo "push failed after 3 tries"
  exit 1
fi
exit 0
