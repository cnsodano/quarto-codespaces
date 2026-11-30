#!/usr/bin/env bash
# Build the extension's docs site from scratch:
#   1. bundle the JavaScript and CSS into _extensions/quarto-codespaces/resources/
#   2. generate the reference pages from the JSDoc comments (TypeDoc -> site/reference/)
#   3. install the extension into site/_extensions/ with `quarto add`, as a user would
#      (so every docs build is also an install test)
#   4. render the site (site/ -> site/_site/) and copy it to docs/, which GitHub
#      Pages serves (Settings > Pages > Deploy from a branch > main, /docs)
# Run from anywhere: `npm run docs`, or this script directly.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"   # the repository root
cd "$here"

[ -d node_modules ] || npm ci
npm run build
rm -rf site/reference
npx typedoc

# `quarto add` takes a folder laid out like a repository (_extensions/<name>/).
# The repository root is one, but it also has site/_extensions/, so stage a
# folder that holds only this extension.
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/_extensions"
cp -R _extensions/quarto-codespaces "$stage/_extensions/quarto-codespaces"
rm -rf site/_extensions
(cd site && quarto add "$stage" --no-prompt)

quarto render site

# docs/ is committed; replace it with the fresh render. .nojekyll: serve the
# files as they are (GitHub Pages would otherwise skip site_libs/_* files).
rm -rf docs
cp -R site/_site docs
touch docs/.nojekyll
echo "docs built: $here/docs/index.html"
