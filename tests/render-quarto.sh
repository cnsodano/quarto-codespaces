#!/usr/bin/env bash
# Renders fixture-notes.md with real Quarto (Bootstrap CSS, page grid), for
# checks the plain-pandoc fixture can't do (e.g. .qcs-columns in Quarto's text
# column). It makes a scratch Quarto website in tests/out/quarto/ and installs
# the extension into it with `quarto add`, the way a user would.
#   tests/render-quarto.sh
# Then, with the repository root served on :8766:
#   CW_NOTES_URL=http://localhost:8766/tests/out/quarto/_site/notes_test.html node --test tests/notes.test.cjs
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
proj="$root/tests/out/quarto"
rm -rf "$proj"
mkdir -p "$proj"

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/_extensions"
cp -R "$root/_extensions/quarto-codespaces" "$stage/_extensions/"

cat > "$proj/_quarto.yml" <<'YML'
project:
  type: website
filters:
  - quarto-codespaces
format:
  html:
    toc: true
YML

# the fixture minus its first {=html} block (page styles for the bare pandoc page)
python3 - "$root/tests/fixture-notes.md" "$proj/notes_test.qmd" <<'PY'
import sys
s = open(sys.argv[1]).read()
a = s.index('```{=html}\n<button id="toggle-dark"')
b = s.index("```\n", a + 10) + 4
s = s[:a] + s[b:]
s = s.replace("(#toggle-dark)", "(#walkthrough-across-two-files-with-every-step-type)")
open(sys.argv[2], "w").write(s)
PY

cd "$proj"
quarto add "$stage" --no-prompt
quarto render
echo "rendered $proj/_site/notes_test.html"
