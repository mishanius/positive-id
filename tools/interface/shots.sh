#!/bin/bash
# Builds the bench and sends it to the machine with the browser: shots.sh OUT [sizes] [states] [stills]. RUN is the program that runs a script there.
set -euo pipefail
cd "$(dirname "$0")/../.."
out=$1; shift
npx vite build --config tools/interface/vite.config.ts --outDir /tmp/interface-dist --emptyOutDir --logLevel warn
# only what the bench needs travels
find /tmp/interface-dist -mindepth 1 -maxdepth 1 ! -name assets ! -name fonts ! -name sounds ! -name src ! -name world ! -name icons -exec rm -rf {} +
find /tmp/interface-dist/world -type f ! -name city.json -delete 2>/dev/null || true
mkdir -p "$out"
DIST=/tmp/interface-dist OUT=$out "${RUN:?the program that runs a script on the machine with the browser}" tools/interface/shots.mjs "$@"
