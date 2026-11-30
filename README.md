# quarto-codespaces

A Quarto extension for **teaching and demoing Python and R**. It turns a few code
blocks into a small VS Code-style editor on your page: files and folders in an
explorer, tabs, a Run button and a console.

- **A real project, not one code block.** Split examples into files the way real
  code is, and let files import each other.
- **Real Python and R, run by the reader.** Code runs in the reader's browser
  ([Pyodide](https://pyodide.org/) for Python, [webR](https://docs.r-wasm.org/webr/)
  for R), with nothing to install and no server to run.
- **Guided walkthroughs of a whole codebase.** Each step opens the right file,
  highlights lines or files in the explorer, explains them, and can run the code.
- **You only write markdown.** A div with code blocks in it.

**Documentation, with live examples:** <https://cnsodano.github.io/quarto-codespaces/>

## Install

In your Quarto project's folder:

```bash
quarto add cnsodano/quarto-codespaces
```

Then turn the filter on in `_quarto.yml` (or one page's YAML header):

```yaml
filters:
  - quarto-codespaces
```

and write a codespace:

````markdown
::: {.codespace}

```{.python filename="main.py"}
from helpers import greet

print(greet("reader"))
```

```{.python filename="helpers.py"}
def greet(name):
    return f"Hello, {name}!"
```

:::
````

See [`example.qmd`](example.qmd) and the
[guide](https://cnsodano.github.io/quarto-codespaces/guide/install.html) for every
option. Requires Quarto 1.4 or later.

## Repository layout

| Path | What it is |
|---|---|
| `_extensions/quarto-codespaces/` | The extension, as `quarto add` installs it: the Lua filter and the built JavaScript and CSS (committed, so users need no build step) |
| `index.js`, `lib/`, `quarto-codespaces.css`, `assets/` | The JavaScript and CSS sources; `npm run build` bundles them into `_extensions/quarto-codespaces/resources/` |
| `site/` | The docs site's source (a Quarto website) |
| `docs/` | The rendered docs site, served by GitHub Pages |
| `tests/` | Filter tests (plain pandoc) and browser tests (Playwright) |
| `ARCHITECTURE.md` | How it works, design decisions and gotchas, for contributors |

## Development

Needs Node 22 and Quarto.

```bash
npm install
npm run build          # bundle into _extensions/quarto-codespaces/resources/
npm run watch          # rebuild on change, unminified
```

The built bundle is committed, and CI fails if it doesn't match the sources, so
run `npm run build` before committing a change to `lib/` or the CSS.

Tests (Quarto isn't needed; pandoc 3.1 or later is):

```bash
tests/render.sh                     # PANDOC=/path/to/pandoc if not on PATH
python3 -m http.server 8766 --bind 127.0.0.1 &
node --test tests/e2e.test.cjs
node --test tests/notes.test.cjs    # notes, walkthroughs, columns
```

Playwright must be installed (`npm install --no-save playwright` and
`npx playwright install chromium`). `tests/render-quarto.sh` renders the notes
fixture with real Quarto for layout checks.

### Docs site

```bash
npm run docs
```

This builds the bundle, generates the JavaScript reference from the JSDoc
comments, installs the extension into `site/` with `quarto add`, renders the
site and copies it to `docs/`. Commit `docs/` to publish it.

### Releasing

1. Set the version in `_extensions/quarto-codespaces/_extension.yml` (and
   `package.json`).
2. Commit, then tag it: `git tag v0.1.1 && git push --tags`.

Users get the latest commit on the default branch with `quarto add
cnsodano/quarto-codespaces`, or a release with `quarto add cnsodano/quarto-codespaces@v0.1.1`.

## License

[MIT](LICENSE). The bundle includes [CodeMirror](https://codemirror.net/) and
[driver.js](https://driverjs.com/) (both MIT). webR and Pyodide are loaded from
their CDNs when a reader first runs code.
