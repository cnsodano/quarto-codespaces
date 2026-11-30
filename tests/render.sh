#!/usr/bin/env bash
# Renders the test fixture with plain pandoc (no Quarto needed).
#   PANDOC=/path/to/pandoc tests/render.sh
# pandoc >= 3.1 is required (pandoc.json). `pip install pypandoc_binary`
# ships one; its path is printed by:
#   python -c "import pypandoc; print(pypandoc.get_pandoc_path())"
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
PANDOC="${PANDOC:-pandoc}"
mkdir -p "$here/out"
cd "$here"
"$PANDOC" -s fixture.md --lua-filter quarto-shim.lua -o out/fixture.html
# Same page with code blocks wrapped the way Quarto wraps filename= blocks.
CW_QUARTO_WRAP=1 "$PANDOC" -s fixture.md --lua-filter quarto-shim.lua -o out/fixture-quarto-wrap.html
# Notes, walkthroughs and the side-by-side layout (notes.test.cjs).
"$PANDOC" -s fixture-notes.md --lua-filter quarto-shim.lua -o out/fixture-notes.html
echo "rendered $here/out/fixture.html, out/fixture-quarto-wrap.html and out/fixture-notes.html"
