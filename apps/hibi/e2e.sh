#!/usr/bin/env bash
set -euo pipefail
state=$(mktemp -d)
vite build --outDir dist/web
wrangler d1 migrations apply hibi-local --local --persist-to "$state"
wrangler dev --local --ip 127.0.0.1 --port 8792 --inspector-port 9252 --persist-to "$state" >"$state/worker.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for attempt in {1..80}; do
  if grep -q 'Ready on http://127.0.0.1:8792' "$state/worker.log"; then
    node e2e.mjs
    exit
  fi
  sleep 0.25
done
cat "$state/worker.log"
exit 1
