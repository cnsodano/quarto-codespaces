// End-to-end tests for the quarto-codespaces extension.
//
//   1. render the fixture:   tests/render.sh
//   2. serve the repo root:  python3 -m http.server 8766 --bind 127.0.0.1
//   3. run:                  node --test tests/e2e.test.cjs
//
// Needs network access to cdn.jsdelivr.net (Pyodide), webr.r-wasm.org and
// repo.r-wasm.org (webR + R packages). The first R run downloads ~20 MB.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const URL = process.env.CW_URL || "http://localhost:8766/tests/out/fixture.html";
const RUN_TIMEOUT = 240_000;

let browser, page;
const pageErrors = [];

before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector("quarto-codespace.qcs-ready");
});

after(async () => {
  await browser?.close();
});

// ---------------------------------------------------------------- helpers
const ws = (id) => page.locator(`#${id}`);

async function openFile(id, path) {
  await ws(id).locator(`.qcs-tree [data-file="${path}"] > .qcs-tree-row`).click();
}

async function runFile(id, path) {
  if (path) await openFile(id, path);
  await ws(id).locator(".qcs-clear").click();
  await ws(id).locator(".qcs-run").click();
  await page.waitForFunction(
    (id) => !document.querySelector(`#${id} .qcs`).classList.contains("qcs-running"),
    id,
    { timeout: RUN_TIMEOUT }
  );
  return ws(id).locator(".qcs-console-out").innerText();
}

async function editorText(id) {
  return ws(id).locator(".cm-content").innerText();
}

async function replaceEditorText(id, text) {
  const content = ws(id).locator(".cm-content");
  await content.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  // insertText avoids auto-indent/auto-close mangling the replacement
  await page.keyboard.insertText(text);
}

async function cssPx(id, prop) {
  return ws(id)
    .locator(".qcs")
    .evaluate((el, prop) => parseFloat(el.style.getPropertyValue(prop) || el.style[prop]), prop);
}

// ---------------------------------------------------------------- UI
test("all workspaces start and hide their no-JS fallback", async () => {
  assert.equal(await page.locator("quarto-codespace").count(), 10);
  assert.equal(await page.locator("quarto-codespace.qcs-ready").count(), 10);
  assert.equal(await page.locator(".qcs-fallback").first().isVisible(), false);
});

test("loading the page doesn't scroll it (opening each workspace's tab scrolls only its tab strip)", async () => {
  const fresh = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await fresh.goto(URL);
  await fresh.waitForSelector("quarto-codespace.qcs-ready");
  await fresh.waitForTimeout(300);
  assert.equal(await fresh.evaluate(() => window.scrollY), 0);
  await fresh.close();
});

test("file tree shows folders, hides hidden files, marks read-only files", async () => {
  const tree = ws("py-a").locator(".qcs-tree");
  assert.equal(await tree.locator('[data-dir="utils"]').count(), 1);
  assert.equal(await tree.locator('[data-file="utils/helpers.py"] .qcs-ro-icon').count(), 1);
  assert.equal(await ws("py-src").locator('[data-file="hidden_data.txt"]').count(), 0);
  assert.equal(await ws("py-src").locator('[data-file="pkg/tools.py"]').count(), 1);
});

test("page-wide site CSS doesn't leak in (line numbers shown, tree rows unspaced)", async () => {
  const r = await ws("r-a").evaluate((el) => ({
    gutter: el.querySelector(".cm-gutters").getBoundingClientRect().width,
    liMargins: [...el.querySelectorAll(".qcs-tree li")].map((li) => getComputedStyle(li).marginBottom),
  }));
  assert.ok(r.gutter > 10, `line-number gutter hidden (width ${r.gutter})`);
  assert.ok(r.liMargins.every((m) => m === "0px"), `tree items have margins: ${r.liMargins}`);
});

test("read-only files can't be edited; read-only workspace has no Run/console", async () => {
  await openFile("py-a", "utils/helpers.py");
  const before = await editorText("py-a");
  await ws("py-a").locator(".cm-content").click();
  await page.keyboard.type("XYZ");
  assert.equal(await editorText("py-a"), before);
  assert.equal(await ws("py-a").locator(".qcs-ro-badge").isVisible(), true);
  await openFile("py-a", "main.py");
  assert.equal(await ws("py-a").locator(".qcs-ro-badge").isVisible(), false);

  assert.equal(await ws("ro").locator(".qcs-run").isVisible(), false);
  assert.equal(await ws("ro").locator(".qcs-console-pane").isVisible(), false);
  await ws("ro").locator(".cm-content").click();
  const roBefore = await editorText("ro");
  await page.keyboard.type("XYZ");
  assert.equal(await editorText("ro"), roBefore);
});

test("editor-only: just the editor, no tree, tab bar, console or Run", async () => {
  const w = ws("ed-only");
  for (const sel of [".qcs-tree-pane", ".qcs-tabbar", ".qcs-run", ".qcs-files-toggle", ".qcs-console-pane", ".qcs-sash-x", ".qcs-sash-y", ".qcs-widen"]) {
    assert.equal(await w.locator(sel).isVisible(), false, `${sel} should be hidden`);
  }
  assert.equal(await w.locator(".qcs-editor .cm-editor").isVisible(), true);
  assert.match(await editorText("ed-only"), /print\(twice\(21\)\)/);
  // still editable
  await w.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\n# edited");
  assert.match(await editorText("ed-only"), /# edited/);
  // Ctrl/Cmd+Enter doesn't run anything (not runnable, nowhere to print)
  await page.keyboard.press("ControlOrMeta+Enter");
  assert.equal(await w.locator(".qcs").evaluate((n) => n.classList.contains("qcs-running")), false);
});

test("tabs open from the tree and can be closed", async () => {
  await openFile("r-a", "plot.R");
  await openFile("r-a", "error.R");
  const tabs = ws("r-a").locator(".qcs-tab");
  assert.ok((await tabs.count()) >= 3);
  assert.equal(await ws("r-a").locator(".qcs-tab.is-active .qcs-tab-label").innerText(), "error.R");
  await ws("r-a").locator('.qcs-tab[data-path="error.R"] .qcs-tab-close').click();
  assert.equal(await ws("r-a").locator('.qcs-tab[data-path="error.R"]').count(), 0);
  assert.equal(await ws("r-a").locator(".qcs-editor-empty").isVisible(), false);
});

// ---------------------------------------------------------------- panels
test("panels resize by dragging: tree width, console height, total height", async () => {
  const drag = async (sel, dx, dy) => {
    await ws("py-a").locator(sel).scrollIntoViewIfNeeded();
    const box = await ws("py-a").locator(sel).boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 });
    await page.mouse.move(x + dx, y + dy, { steps: 3 });
    await page.mouse.up();
  };
  const tree0 = await cssPx("py-a", "--qcs-tree-w");
  await drag(".qcs-sash-x", 60, 0);
  assert.equal(await cssPx("py-a", "--qcs-tree-w"), tree0 + 60);

  const con0 = await cssPx("py-a", "--qcs-console-h");
  await drag(".qcs-sash-y", 0, -50); // dragging up grows the console
  assert.equal(await cssPx("py-a", "--qcs-console-h"), con0 + 50);

  const h0 = await cssPx("py-a", "height");
  await drag(".qcs-sash-bottom", 0, 80);
  assert.equal(await cssPx("py-a", "height"), h0 + 80);
});

test("splitters work from the keyboard and collapse on double-click", async () => {
  const sash = ws("py-a").locator(".qcs-sash-x");
  const w0 = await cssPx("py-a", "--qcs-tree-w");
  await sash.focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await cssPx("py-a", "--qcs-tree-w"), w0 - 16);
  assert.equal(await sash.getAttribute("role"), "separator");

  await sash.dblclick();
  assert.equal(await cssPx("py-a", "--qcs-tree-w"), 0);
  assert.equal(await ws("py-a").locator(".qcs-tree-pane").isVisible(), false);
  await sash.dblclick();
  assert.ok((await cssPx("py-a", "--qcs-tree-w")) > 100);
});

test("narrow screens: Files button opens the tree as a drawer", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    const w = ws("r-a");
    await w.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector("#r-a .qcs").classList.contains("qcs-narrow"));
    await w.locator(".qcs-tree-pane").waitFor({ state: "hidden" }); // after the slide-out transition
    assert.equal(await w.locator(".qcs-sash-x").isVisible(), false);
    await w.locator(".qcs-files-toggle").click();
    await w.locator('.qcs-tree [data-file="plot.R"] > .qcs-tree-row').click();
    assert.equal(await w.locator(".qcs-tab.is-active .qcs-tab-label").innerText(), "plot.R");
    await page.waitForFunction(() => !document.querySelector("#r-a .qcs").classList.contains("qcs-tree-open"));
    // the page itself must not scroll sideways
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  } finally {
    await page.setViewportSize({ width: 1200, height: 900 });
  }
  await page.waitForFunction(() => !document.querySelector("#r-a .qcs").classList.contains("qcs-narrow"));
  assert.equal(await ws("r-a").locator(".qcs-tree-pane").isVisible(), true);
});

test("Files button reopens a collapsed tree on wide screens", async () => {
  const w = ws("py-b");
  await w.locator(".qcs-sash-x").dblclick();
  assert.equal(await w.locator(".qcs-tree-pane").isVisible(), false);
  await w.locator(".qcs-files-toggle").click();
  assert.equal(await w.locator(".qcs-tree-pane").isVisible(), true);
  // the button stays available while the tree is open, and hides it again
  assert.equal(await w.locator(".qcs-files-toggle").getAttribute("aria-expanded"), "true");
  await w.locator(".qcs-files-toggle").click();
  assert.equal(await w.locator(".qcs-tree-pane").isVisible(), false);
  await w.locator(".qcs-files-toggle").click();
});

// ---------------------------------------------------------------- Python
test("Python: imports, hidden setup code, no setup output", { timeout: RUN_TIMEOUT }, async () => {
  const out = await runFile("py-a", "main.py");
  assert.match(out, /Hello from helpers A, A/);
  assert.match(out, /SECRET = set by hidden setup/);
  assert.match(out, /sees counter_b from B\? False/);
  assert.doesNotMatch(out, /THIS SETUP OUTPUT/);
});

test("Python: workspaces don't share modules, globals or setup", { timeout: RUN_TIMEOUT }, async () => {
  const out = await runFile("py-b", "main.py");
  assert.match(out, /Hello from helpers B, B/);
  assert.match(out, /isolated: counter not defined/);
  assert.match(out, /isolated: SECRET not defined/);
  assert.doesNotMatch(out, /BLEED/);
  const again = await runFile("py-a", "main.py");
  assert.match(again, /Hello from helpers A, A/);
  assert.match(again, /sees counter_b from B\? False/);
});

test("Python: edits to an imported file apply on the next run", { timeout: RUN_TIMEOUT }, async () => {
  await openFile("py-b", "utils/helpers.py");
  await replaceEditorText("py-b", 'def greet(name):\n    return f"Edited helpers, {name}"\n');
  assert.equal(await ws("py-b").locator('.qcs-tree [data-file="utils/helpers.py"].is-dirty').count(), 1);
  const out = await runFile("py-b", "main.py");
  assert.match(out, /Edited helpers, B/);
});

test("Python: tracebacks name workspace files only", { timeout: RUN_TIMEOUT }, async () => {
  const out = await runFile("py-a", "utils/err.py");
  assert.match(out, /ValueError: boom from err\.py/);
  assert.match(out, /File "utils\/err\.py", line 4/);
  assert.doesNotMatch(out, /\/codespaces\//);
  assert.doesNotMatch(out, /pyodide|_qcs_run/);
  assert.equal(await ws("py-a").locator(".qcs-out-error").count(), 1);
});

test("Python: persistent session keeps globals until reset; hidden files exist", { timeout: RUN_TIMEOUT }, async () => {
  const one = await runFile("py-src", "main.py");
  assert.match(one, /run 1 double: 2/);
  assert.match(one, /hidden but present on disk/);
  const two = await runFile("py-src", "main.py");
  assert.match(two, /run 2 double: 4/);
  await ws("py-src").locator(".qcs-reset-env").click();
  const three = await runFile("py-src", "main.py");
  assert.match(three, /run 1 double: 2/);
});

test("Run prints the equivalent terminal command first", { timeout: RUN_TIMEOUT }, async () => {
  const py = await runFile("py-a", "main.py");
  assert.match(py, /^\$ python main\.py\n/);
  const nested = await runFile("py-a", "utils/err.py");
  assert.match(nested, /^\$ python utils\/err\.py\n/);
  assert.equal(await ws("py-a").locator(".qcs-out-cmd").count(), 1);
});

test("Python run options: run file vs. run as module (python -m)", { timeout: RUN_TIMEOUT }, async () => {
  const w = ws("py-a");
  const more = w.locator(".qcs-run-more");
  const menu = w.locator(".qcs-run-menu");

  // As a file, the relative import fails just like `python utils/rel.py` would.
  const asFile = await runFile("py-a", "utils/rel.py");
  assert.match(asFile, /^\$ python utils\/rel\.py\n/);
  assert.match(asFile, /ImportError: attempted relative import with no known parent package/);

  // The menu lists both commands; choosing "Run as module" runs it.
  assert.equal(await more.isVisible(), true);
  await w.locator(".qcs-clear").click();
  await more.click();
  assert.equal(await menu.isVisible(), true);
  assert.equal(await more.getAttribute("aria-expanded"), "true");
  assert.equal(await menu.locator('[data-mode="file"] .qcs-run-menu-cmd').innerText(), "python utils/rel.py");
  assert.equal(await menu.locator('[data-mode="module"] .qcs-run-menu-cmd').innerText(), "python -m utils.rel");
  assert.equal(await menu.locator('[data-mode="file"]').getAttribute("aria-checked"), "true");
  await menu.locator('[data-mode="module"]').click();
  assert.equal(await menu.isVisible(), false);
  await page.waitForFunction(() => !document.querySelector("#py-a .qcs").classList.contains("qcs-running"), null, { timeout: RUN_TIMEOUT });
  const asModule = await w.locator(".qcs-console-out").innerText();
  assert.match(asModule, /^\$ python -m utils\.rel\n/);
  assert.match(asModule, /name: __main__ \| package: utils/);
  assert.match(asModule, /Hello from helpers A, module/);

  // The choice sticks for that file (Run button and its tooltip)...
  assert.match(await w.locator(".qcs-run").getAttribute("title"), /python -m utils\.rel/);
  const again = await runFile("py-a");
  assert.match(again, /^\$ python -m utils\.rel\n/);
  // ...but not for other files.
  assert.match(await runFile("py-a", "main.py"), /^\$ python main\.py\n/);

  // Keyboard: ArrowDown opens and focuses the checked item, Escape closes.
  await openFile("py-a", "utils/rel.py");
  await more.focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await menu.isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.mode), "module");
  await page.keyboard.press("Escape");
  assert.equal(await menu.isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains("qcs-run-more")), true);

  // A package's __init__.py can't be run as a module.
  await openFile("py-a", "utils/__init__.py");
  await more.click();
  assert.equal(await menu.locator('[data-mode="module"]').isDisabled(), true);
  await page.mouse.click(5, 5); // click outside closes
  assert.equal(await menu.isVisible(), false);

  // Switch back to "Run file" so the choice doesn't leak into later tests.
  await openFile("py-a", "utils/rel.py");
  await more.click();
  await menu.locator('[data-mode="file"]').click();
  await page.waitForFunction(() => !document.querySelector("#py-a .qcs").classList.contains("qcs-running"), null, { timeout: RUN_TIMEOUT });
});

test("Ctrl/Cmd+Enter runs the active file", { timeout: RUN_TIMEOUT }, async () => {
  await openFile("py-b", "main.py");
  await ws("py-b").locator(".qcs-clear").click();
  await ws("py-b").locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.waitForFunction(
    () => document.querySelector("#py-b .qcs-console-out").innerText.includes("isolated"),
    null,
    { timeout: RUN_TIMEOUT }
  );
});

// ---------------------------------------------------------------- R
test("R: box imports (nested), hidden setup code, no setup output", { timeout: RUN_TIMEOUT }, async () => {
  const out = await runFile("r-a", "main.R");
  assert.match(out, /^\$ Rscript main\.R\n/);
  assert.equal(await ws("r-a").locator(".qcs-run-more").isVisible(), false); // no run options for R
  assert.match(out, /HELLO FROM HELPERS A, A/);
  assert.match(out, /SECRET = set by hidden setup/);
  assert.doesNotMatch(out, /THIS SETUP OUTPUT/);
});

test("hidden setup: R and Python demo (setup reaches main, not imported modules)", { timeout: RUN_TIMEOUT }, async () => {
  const r = await runFile("demo-r", "main.R");
  assert.match(r, /^\$ Rscript main\.R\n/);
  assert.match(r, /setup ran: TRUE/);
  assert.match(r, /Hello, reader \| secret: from hidden setup/);
  assert.match(r, /helpers sees SECRET: FALSE/);
  assert.doesNotMatch(r, /THIS SETUP OUTPUT|Error/);
  const py = await runFile("demo-py", "main.py");
  assert.match(py, /setup ran: True/);
  assert.match(py, /Hi reader from Python \| secret: from hidden setup/);
  assert.match(py, /helpers sees SECRET: False/);
  assert.match(py, /sees R's x\? False/);
  assert.doesNotMatch(py, /THIS SETUP OUTPUT|Error/);
  // Setup code is never a file in the tree.
  assert.equal(await ws("demo-r").locator(".qcs-tree [data-file]").count(), 2);
  assert.equal(await ws("demo-py").locator(".qcs-tree [data-file]").count(), 2);
});

test("R: no globals, attached packages, or setup leak between workspaces", { timeout: RUN_TIMEOUT }, async () => {
  const out = await runFile("r-b", "main.R");
  assert.match(out, /Hello from helpers B, B/);
  assert.match(out, /counter: FALSE leaked_global: FALSE tools attached: FALSE SECRET: FALSE/);
});

test("R: errors show the message and workspace file locations", { timeout: RUN_TIMEOUT }, async () => {
  const out = await runFile("r-a", "error.R");
  assert.match(out, /Error in fail\(\): bad input from helpers/);
  assert.match(out, /at error\.R:\d+/);
  assert.match(out, /at utils\/helpers\.R:\d+/);
  assert.doesNotMatch(out, /<text>|\/codespaces\//);
  assert.ok((await ws("r-a").locator(".qcs-out-error").count()) >= 1);
});

test("R: plots render in the console; warnings and messages shown", { timeout: RUN_TIMEOUT }, async () => {
  const out = await runFile("r-a", "plot.R");
  assert.equal(await ws("r-a").locator("canvas.qcs-out-image").count(), 1);
  assert.match(out, /Warning: a warning from plot\.R/);
  assert.match(out, /a message from plot\.R/);
});

test("R: persistent session from a src directory, setup file, data file", { timeout: RUN_TIMEOUT }, async () => {
  const one = await runFile("r-persist", "main.R");
  assert.match(one, /run 1/);
  assert.match(one, /status: ok \| greeting: from setup\.R/);
  const two = await runFile("r-persist", "main.R");
  assert.match(two, /run 2/);
  // a fresh-session workspace still sees nothing from the persistent one
  const b = await runFile("r-b", "main.R");
  assert.match(b, /counter: FALSE/);
});

// ---------------------------------------------------------------- persistence
test("edits and layout survive a reload; Reset files restores defaults", async () => {
  const h = await cssPx("py-a", "height");
  await page.waitForTimeout(400); // debounce
  await page.reload();
  await page.waitForSelector("quarto-codespace.qcs-ready");
  assert.equal(await cssPx("py-a", "height"), h);
  await openFile("py-b", "utils/helpers.py");
  assert.match(await editorText("py-b"), /Edited helpers/);
  await ws("py-b").locator(".qcs-reset-files").click();
  assert.match(await editorText("py-b"), /Hello from helpers B/);
  assert.equal(await ws("py-b").locator(".qcs-tree .is-dirty").count(), 0);
});

test("no uncaught page errors", () => {
  assert.deepEqual(pageErrors, []);
});
