#!/usr/bin/env bash
# Bundle the bench pages into bench/build (harness: ours + v1; rivals: glisse, lg.oc0.dev, aave rebuild).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
cp harness/harness.html harness/rivals.html build/
E="--bundle --format=esm --jsx=automatic --loader:.ts=tsx --define:process.env.NODE_ENV=\"production\" --log-level=warning"
npx esbuild harness/harness.js $E --outfile=build/harness.js
npx esbuild harness/rivals.jsx $E --alias:@=./vendor/oc0 --outfile=build/rivals.js
