#!/usr/bin/env bash
# Builds the minified copies the site loads: assets/app.min.js and assets/style.min.css, and the Highlight Theater's
# assets/theater.min.js and assets/theater.min.css (loaded only on #/theater pages).
# The readable sources (assets/app.js, assets/style.css) stay the files you edit. Run this after any change to them;
# CI (.github/workflows/perf-budget.yml) fails if the minified copies are out of date.
#   scripts/minify_assets.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TOOLS="${MINIFY_TOOLS:-$ROOT/.tools}"
if [ ! -x "$TOOLS/node_modules/.bin/terser" ]; then
  mkdir -p "$TOOLS"
  (cd "$TOOLS" && printf '{"name":"minify-tools","private":true}\n' > package.json && npm i --silent terser@5.31.0 clean-css-cli@5.6.3)
fi
"$TOOLS/node_modules/.bin/terser" "$ROOT/assets/app.js" -c -m -o "$ROOT/assets/app.min.js"
"$TOOLS/node_modules/.bin/cleancss" -O1 -o "$ROOT/assets/style.min.css" "$ROOT/assets/style.css"
"$TOOLS/node_modules/.bin/terser" "$ROOT/assets/theater.js" -c -m -o "$ROOT/assets/theater.min.js"
"$TOOLS/node_modules/.bin/cleancss" -O1 -o "$ROOT/assets/theater.min.css" "$ROOT/assets/theater.css"
echo "built assets/app.min.js, assets/style.min.css, assets/theater.min.js and assets/theater.min.css"
