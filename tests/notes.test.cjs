// Tests for notes, guided walkthroughs, the side-by-side layout and
// tree="collapsed" (fixture-notes.md).
//
//   1. render:   tests/render.sh
//   2. serve:    python3 -m http.server 8766 --bind 127.0.0.1   (repo root)
//   3. run:      node --test tests/notes.test.cjs
//
// The walkthrough's run step loads Pyodide from cdn.jsdelivr.net.
// The filter-error tests need pandoc on PATH (or PANDOC=...).
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { chromium } = require("playwright");

const URL = process.env.CW_NOTES_URL || "http://localhost:8766/tests/out/fixture-notes.html";
const RUN_TIMEOUT = 240_000;
const PANDOC = process.env.PANDOC || "pandoc";

let browser, page;
const pageErrors = [];
const dialogs = [];

before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    d.accept();
  });
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector("quarto-codespace.qcs-ready");
});

after(async () => {
  await browser?.close();
});

const ws = (id) => page.locator(`#${id}`);
const bar = (id) => ws(id).locator(".qcs-tourbar");
const status = (id) => bar(id).getAttribute("data-status");
const editable = (id) => ws(id).locator(".cm-content").getAttribute("contenteditable");
const popover = () => page.locator(".driver-popover.qcs-driver-popover");

async function activeTab(id) {
  return ws(id).locator(".qcs-tab.is-active .qcs-tab-label").innerText();
}

// ---------------------------------------------------------------- filter
function renderMd(md) {
  return execFileSync(PANDOC, ["--lua-filter", "quarto-shim.lua", "-t", "html"], {
    cwd: __dirname,
    input: md,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
}
function renderError(md) {
  try {
    renderMd(md);
  } catch (e) {
    return String(e.stderr);
  }
  return null;
}
const block = (code, notes, attrs = "") =>
  `::: {.codespace #t ${attrs}}\n\`\`\`{.python filename="a.py"}\n${code}\n\`\`\`\n\n${notes}\n:::\n`;

test("filter: markers are stripped and notes become config", () => {
  const html = renderMd(block('x = 1  # <1>\ny = "a # b"  # <2>', '1. first\n2. []{.inline .pinned title="T"} second'));
  const cfg = JSON.parse(html.match(/class="qcs-config">(.*?)<\/script>/s)[1]);
  assert.equal(cfg.files[0].content, 'x = 1\ny = "a # b"');
  assert.deepEqual(
    cfg.notes.map((n) => [n.n, n.style, n.pinned, n.lines]),
    [
      [1, "popover", false, [1]],
      [2, "inline", true, [2]],
    ],
  );
  assert.equal(cfg.notes[1].title, "T");
  assert.match(html, /class="qcs-note" data-qcs-note="2"/);
});

test("filter: one line can carry several markers (a step can come back to a line)", () => {
  const html = renderMd(block("x = 1  # <1> # <3>\ny = 2  # <2>// <4>\nz = 3  # <5> # <5>", "1. a\n2. b\n3. c\n4. d\n5. e"));
  const cfg = JSON.parse(html.match(/class="qcs-config">(.*?)<\/script>/s)[1]);
  assert.equal(cfg.files[0].content, "x = 1\ny = 2\nz = 3", "every marker is stripped");
  assert.deepEqual(
    cfg.notes.map((n) => [n.n, n.lines]),
    [
      [1, [1]],
      [2, [2]],
      [3, [1]],
      [4, [2]],
      [5, [3]],
    ],
  );
});

test("filter: an inline note on a line that already has a comment fails the render", () => {
  const err = renderError(block("x = 1  # set x  # <1>", "1. []{.inline} note"));
  assert.match(err, /note 1 is an inline note, but a\.py line 1 already has a comment/);
});

test("filter: skipped list numbers, missing notes and bad options fail clearly", () => {
  // pandoc reads "1. 4." as 1, 2: note 2 has no marker
  assert.match(renderError(block("x = 1  # <1>\ny = 2  # <4>", "1. a\n4. b")), /note 2 has no `# <2>` marker/);
  assert.match(renderError(block("x = 1  # <1>", "2. b")), /marker but there is no note 1|note 2 has no/);
  assert.match(renderError(block("x = 1", "1. []{.run .pinned} b")), /can't be pinned/);
  assert.match(renderError(block("x = 1", '1. []{.run file="nope.py"} b')), /not a file in this codespace/);
});

test("filter: explorer notes: options, and inline / hidden / missing files fail clearly", () => {
  const two = (notes, attrs = "") =>
    `::: {.codespace #t ${attrs}}\n\`\`\`{.python filename="a.py"}\nx = 1\n\`\`\`\n\n\`\`\`{.python filename="u/b.py"}\ny = 2\n\`\`\`\n\n${notes}\n:::\n`;
  const cfg = (md) => JSON.parse(renderMd(md).match(/class="qcs-config">(.*?)<\/script>/s)[1]);
  const notes = cfg(two('1. []{.explorer} all\n2. []{filenames="a.py, u/b.py" open="u/b.py"} two\n3. []{.pinned filenames="a.py"} pin')).notes;
  assert.deepEqual(
    notes.map((n) => [n.kind, n.style, n.pinned, Array.isArray(n.files) ? n.files : [], n.open ?? null]),
    [
      ["explorer", "popover", false, [], null],
      ["explorer", "popover", false, ["a.py", "u/b.py"], "u/b.py"],
      ["explorer", "popover", true, ["a.py"], null],
    ],
  );
  // notes="inline" on the div: console and explorer steps fall back to popovers
  const inh = cfg(two("1. []{.explorer} a\n2. []{.console} b", 'notes="inline"')).notes;
  assert.deepEqual(inh.map((n) => n.style), ["popover", "popover"]);
  assert.match(renderError(two("1. []{.explorer .inline} a")), /a \.explorer note can't be \.inline/);
  assert.match(renderError(two('1. []{filenames="a.py" .inline} a')), /can't be \.inline/);
  assert.match(renderError(two("1. []{.console .inline} a")), /a \.console note can't be \.inline/);
  assert.match(renderError(two("1. []{.run .inline} a")), /a \.run note can't be \.inline/);
  assert.match(renderError(two('1. []{filenames="nope.py"} a')), /filenames="nope.py" is not a file/);
  assert.match(renderError(two('1. []{.explorer open="nope.py"} a')), /open="nope.py" is not a file/);
  assert.match(renderError(two("1. []{.explorer} a", 'tree="hide"')), /has none/);
  assert.match(renderError(two("1. []{.console .pinned} a")), /can't be pinned/);
});

test("filter: a .qcs-editor-column puts its text above the workspace, in the workspace's column", () => {
  const html = renderMd(
    ':::: {.qcs-columns}\n::: {.qcs-editor-column}\nIntro **text**.\n\n::: {.codespace #w}\n```{.python filename="a.py"}\nx = 1\n```\n:::\n:::\n\nProse.\n::::\n',
  );
  assert.match(html, /<div class="qcs-col-editor">\s*<p>Intro <strong>text<\/strong>\.<\/p>\s*<quarto-codespace id="w">/);
  assert.match(html, /<div class="qcs-col-prose">\s*<p>Prose\.<\/p>/);
  assert.doesNotMatch(html, /qcs-editor-column|qcs-wrap/, "the helper divs don't reach the page");
});

test("filter: qcs-columns wraps the workspace and the prose", () => {
  const html = renderMd(
    ':::: {.qcs-columns editor="right"}\n::: {.codespace #c}\n```{.python filename="a.py"}\nx = 1\n```\n:::\n\nProse.\n::::\n',
  );
  assert.match(html, /class="qcs-columns column-page"/);
  assert.match(html, /data-editor="right"/);
  assert.match(html, /<div class="qcs-col-editor">\s*<quarto-codespace id="c">/);
  assert.match(html, /<div class="qcs-col-prose">\s*<p>Prose\.<\/p>/);
});

// ---------------------------------------------------------------- walkthrough
test("a workspace with steps starts locked: read-only, no Run, Start/Skip bar", async () => {
  assert.equal(await status("tour"), "new");
  assert.equal(await editable("tour"), "false");
  assert.equal(await ws("tour").locator(".qcs-run").isDisabled(), true);
  assert.equal(await bar("tour").locator(".qcs-tour-start").isVisible(), true);
  assert.equal(await bar("tour").locator(".qcs-tour-skip").isVisible(), true);
  // the marker comments are gone from the code
  assert.doesNotMatch(await ws("tour").locator(".cm-content").innerText(), /# <\d>/);
});

test("popover step: driver.js spotlights the lines and shows the note", async () => {
  await bar("tour").locator(".qcs-tour-start").click();
  await popover().waitFor();
  assert.equal(await popover().locator(".driver-popover-title").innerText(), "Imports");
  assert.match(await popover().locator(".driver-popover-description").innerText(), /greet comes from helpers\.py/);
  assert.equal(await popover().locator(".driver-popover-progress-text").innerText(), "1 of 5");
  assert.equal(await ws("tour").locator(".cm-line.qcs-step-line").count(), 1);
  assert.equal(await page.locator(".qcs-step-stage").count(), 1);
  assert.equal(await status("tour"), "active");
});

test("steps cross files; inline step shows a comment-style note", async () => {
  await popover().locator(".driver-popover-next-btn").click();
  await ws("tour").locator(".qcs-inline-note.is-active").waitFor();
  assert.equal(await activeTab("tour"), "helpers.py");
  assert.equal(await popover().count(), 0);
  const note = await ws("tour").locator(".qcs-inline-note.is-active").innerText();
  assert.match(note, /^# defined here, used in main\.py/);
  // the pinned inline note on the next line is always shown
  assert.match(await ws("tour").locator(".qcs-inline-note:not(.is-active)").innerText(), /f-string/);
  assert.equal(await bar("tour").locator(".qcs-tour-progress").innerText(), "Step 2 of 5");
});

test("footnote step: badge in the gutter, note under the workspace is highlighted", async () => {
  await bar("tour").locator(".qcs-tour-next").click();
  await ws("tour").locator(".qcs-footnotes li.is-active").waitFor();
  assert.equal(await activeTab("tour"), "main.py");
  assert.equal(await ws("tour").locator(".cm-line.qcs-step-line").count(), 2); // lines 4 and 5
  assert.equal(await ws("tour").locator(".qcs-badge-footnote").innerText(), "3");
  assert.match(await ws("tour").locator(".qcs-footnotes li.is-active").innerText(), /Loop over the names/);
});

test("arrow keys step back and forward", async () => {
  // focus stays on the bar's buttons as they re-render between steps
  await bar("tour").locator(".qcs-tour-prev").click();
  await ws("tour").locator(".qcs-inline-note.is-active").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.className), "qcs-tour-btn qcs-tour-prev");
  await page.keyboard.press("ArrowRight");
  await ws("tour").locator(".qcs-footnotes li.is-active").waitFor();
  await page.keyboard.press("ArrowLeft");
  await ws("tour").locator(".qcs-inline-note.is-active").waitFor();
  assert.equal(await bar("tour").locator(".qcs-tour-progress").innerText(), "Step 2 of 5");
  await page.keyboard.press("ArrowRight");
  await ws("tour").locator(".qcs-footnotes li.is-active").waitFor();
});

test("Skip unlocks and remembers the step; Resume goes back to it", async () => {
  await bar("tour").locator(".qcs-tour-skip").click();
  assert.equal(await status("tour"), "paused");
  assert.equal(await editable("tour"), "true");
  assert.equal(await ws("tour").locator(".qcs-run").isDisabled(), false);
  assert.equal(await ws("tour").locator(".cm-line.qcs-step-line").count(), 0);
  assert.match(await bar("tour").locator(".qcs-tour-resume").innerText(), /Resume walkthrough \(3\/5\)/);
  await bar("tour").locator(".qcs-tour-resume").click();
  await ws("tour").locator(".qcs-footnotes li.is-active").waitFor();
  assert.equal(await bar("tour").locator(".qcs-tour-progress").innerText(), "Step 3 of 5");
  assert.equal(await editable("tour"), "false");
});

test("run step runs the file and spotlights the console; console step follows", { timeout: RUN_TIMEOUT }, async () => {
  await bar("tour").locator(".qcs-tour-next").click();
  await popover().waitFor();
  assert.equal(await popover().locator(".driver-popover-title").innerText(), "Run it");
  await page.waitForFunction(
    () => /Hello, Grace!/.test(document.querySelector("#tour .qcs-console-out").innerText),
    null,
    { timeout: RUN_TIMEOUT },
  );
  assert.match(await ws("tour").locator(".qcs-console-out").innerText(), /\$ python main\.py/);
  await popover().locator(".driver-popover-next-btn").click();
  await page.waitForFunction(() => document.querySelector(".driver-popover-title")?.innerText === "Console");
  assert.equal(await popover().locator(".driver-popover-next-btn").innerText(), "Finish");
});

test("finishing unlocks the code, but a read-only file stays read-only", async () => {
  await popover().locator(".driver-popover-next-btn").click();
  assert.equal(await status("tour"), "done");
  assert.equal(await popover().count(), 0);
  assert.equal(
    await ws("tour")
      .locator(".qcs")
      .evaluate((e) => e.classList.contains("qcs-locked")),
    false,
  );
  assert.equal(await editable("tour"), "true"); // main.py
  await ws("tour").locator('.qcs-tab[data-path="helpers.py"]').click();
  assert.equal(await editable("tour"), "false");
  assert.equal(await bar("tour").locator(".qcs-tour-replay").isVisible(), true);
});

test("Replay after edits warns, then resets the files to the original", async () => {
  await ws("tour").locator('.qcs-tab[data-path="main.py"]').click();
  const content = ws("tour").locator(".cm-content");
  await content.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.insertText("\nprint('edited')");
  assert.match(await content.innerText(), /edited/);
  dialogs.length = 0;
  await bar("tour").locator(".qcs-tour-replay").click();
  assert.equal(dialogs.length, 1);
  assert.match(dialogs[0], /edits to the files will be cleared and lost/);
  await popover().waitFor();
  assert.doesNotMatch(await content.innerText(), /edited/);
  assert.equal(await bar("tour").locator(".qcs-tour-progress").innerText(), "Step 1 of 5");
  await popover().locator(".driver-popover-close-btn").click(); // × = Skip
  assert.equal(await status("tour"), "paused");
});

test("walkthrough state survives a reload", async () => {
  await page.reload();
  await page.waitForSelector("quarto-codespace.qcs-ready");
  assert.equal(await status("tour"), "paused");
  assert.equal(await editable("tour"), "true");
});

// ---------------------------------------------------------------- pinned notes
test("pinned popovers on adjacent lines don't overlap each other or the code", async () => {
  const cards = ws("pins").locator(".qcs-pin-popover");
  assert.equal(await cards.count(), 2);
  const [a, b] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
  assert.ok(a.y + a.height <= b.y, "second card starts below the first");
  const lines = ws("pins").locator(".cm-line");
  const l2 = await lines.nth(1).boundingBox();
  const l3 = await lines.nth(2).boundingBox();
  assert.ok(a.y + a.height <= l2.y, "card 1 sits above line 2");
  assert.ok(b.y + b.height <= l3.y, "card 2 sits above line 3");
  assert.equal(await ws("pins").locator(".qcs-tourbar").count(), 0, "pinned-only: no walkthrough");
  assert.equal(await ws("pins").locator(".cm-line.qcs-pinned-line").count(), 3);
});

test("a pinned popover collapses to a gutter badge and reopens", async () => {
  await ws("pins").locator('.qcs-pin-popover[data-note="2"] .qcs-pin-close').click();
  assert.equal(await ws("pins").locator(".qcs-pin-popover").count(), 1);
  const badge = ws("pins").locator(".qcs-badge-collapsed");
  assert.equal(await badge.innerText(), "2");
  await badge.click();
  assert.equal(await ws("pins").locator(".qcs-pin-popover").count(), 2);
});

test("footnote badge jumps to the note; the note's link jumps back to the line", async () => {
  await ws("pins").locator(".qcs-badge-footnote").click();
  const li = ws("pins").locator('.qcs-footnotes li[data-note="3"]');
  await page.waitForFunction(() =>
    document.querySelector('#pins .qcs-footnotes li[data-note="3"]').classList.contains("qcs-fn-flash"),
  );
  assert.match(await li.innerText(), /How many times to retry/);
  await li.locator(".qcs-fn-back").click();
  await ws("pins").locator(".cm-line.qcs-flash-line").waitFor();
  assert.match(await ws("pins").locator(".cm-line.qcs-flash-line").innerText(), /RETRIES/);
});

// ---------------------------------------------------------------- explorer notes
const tourStart = async (id) => {
  await bar(id).locator(".qcs-tour-start, .qcs-tour-replay, .qcs-tour-restart").first().click();
};
const tourNext = () => popover().locator(".driver-popover-next-btn").click();
const box = (loc) => loc.boundingBox();
const inside = (a, b, pad = 6) =>
  a.x >= b.x - pad && a.y >= b.y - pad && a.x + a.width <= b.x + b.width + pad && a.y + a.height <= b.y + b.height + pad;

test("explorer: pinned card sits under its row, inside the tree; × collapses it to a row badge", async () => {
  const W = ws("explore");
  await W.scrollIntoViewIfNeeded();
  await W.locator(".qcs-files-toggle").click(); // tree="collapsed"
  const card = W.locator('.qcs-tree-note .qcs-pin-popover[data-note="6"]');
  await card.waitFor();
  const row = W.locator('[data-file="main.py"] > .qcs-tree-row');
  const [c, r, pane] = [await box(card), await box(row), await box(W.locator(".qcs-tree-pane"))];
  assert.ok(c.y >= r.y + r.height, "card is below the row");
  assert.ok(inside(c, pane, 0), "card fits inside the explorer (no horizontal overflow)");
  assert.match(await row.getAttribute("class"), /qcs-pinned-row/);
  // footnote 7: a badge on utils/b.py's row
  assert.equal(await W.locator('[data-file="utils/b.py"] > .qcs-tree-row > .qcs-badge-footnote').innerText(), "7");
  await card.locator(".qcs-pin-close").click();
  const badge = W.locator('[data-file="main.py"] > .qcs-tree-row > .qcs-badge-collapsed');
  assert.equal(await badge.innerText(), "6");
  assert.equal(await activeTab("explore"), "main.py");
  await badge.click(); // reopens, without opening the file
  await card.waitFor();
  assert.equal(await activeTab("explore"), "main.py");
  await W.locator(".qcs-tree-title").click(); // collapse again for the walkthrough
});

test("explorer steps: whole pane, rows, rows + editor with open=, footnote", async () => {
  const W = ws("explore");
  await tourStart("explore");
  // 1: .explorer opens the collapsed explorer and spotlights it
  await popover().waitFor();
  assert.equal(await popover().locator(".driver-popover-title").innerText(), "Explorer");
  const pane = await box(W.locator(".qcs-tree-pane"));
  assert.ok(pane.width > 100, "the collapsed explorer was opened");
  assert.ok(inside(await box(page.locator(".driver-active-element")), pane));
  await tourNext();
  await tourNext(); // 2: a code line
  // 3: two rows tinted and spotlighted together
  await page.waitForFunction(() => document.querySelectorAll("#explore .qcs-step-row").length === 2);
  // b.py also has pinned note 7: the step's edge colour wins
  const edge = (f) => W.locator(`[data-file="${f}"] > .qcs-tree-row`).evaluate((r) => getComputedStyle(r).boxShadow);
  assert.equal(await edge("utils/b.py"), await edge("utils/a.py"));
  await page.waitForFunction(() => document.querySelector(".driver-popover-title")?.textContent === "Helpers");
  const stage = await box(W.locator(".qcs-tree-scroll > .qcs-step-stage"));
  const a = await box(W.locator('[data-file="utils/a.py"] > .qcs-tree-row'));
  const b = await box(W.locator('[data-file="utils/b.py"] > .qcs-tree-row'));
  // (the stage is padded 2px above and below, as it is over code lines)
  assert.ok(Math.abs(stage.y - a.y) <= 3 && Math.abs(stage.y + stage.height - (b.y + b.height)) <= 3, "stage covers exactly the two rows");
  await tourNext();
  // 4: open= opens the file; the spotlight covers explorer and editor
  await page.waitForFunction(() => document.querySelector("#explore .qcs-body")?.classList.contains("driver-active-element"));
  assert.equal(await activeTab("explore"), "a.py");
  assert.equal(await W.locator(".qcs-step-row").count(), 1);
  await tourNext();
  // 5: footnote step: no popover, the title badge and the list item
  await page.waitForFunction(() => !document.querySelector(".driver-popover"));
  assert.equal(await W.locator(".qcs-tree-pane > .qcs-pane-title > .qcs-badge-footnote").innerText(), "5");
  assert.match(await W.locator(".qcs").getAttribute("class"), /qcs-explorer-focus/, "the pane is outlined");
  assert.match(await W.locator('.qcs-footnotes li[data-note="5"]').getAttribute("class"), /is-active/);
  assert.match(await W.locator('.qcs-footnotes li[data-note="5"] .qcs-fn-back').innerText(), /Explorer/);
  await bar("explore").locator(".qcs-tour-next").click(); // finish
  assert.equal(await status("explore"), "done");
  assert.equal(await W.locator(".qcs-step-row").count(), 0);
  assert.equal(await W.locator(".qcs-tree-pane > .qcs-pane-title > .qcs-badge").count(), 0, "step-only badge is gone");
});

test("explorer footnote: the badge jumps to the note, its link flashes the row", async () => {
  const W = ws("explore");
  await W.locator(".qcs-tree-title").click(); // hide the explorer: ↩ has to reopen it
  await W.locator('.qcs-footnotes li[data-note="7"] .qcs-fn-back').click();
  await page.waitForFunction(() => document.querySelector('#explore [data-file="utils/b.py"] > .qcs-tree-row')?.classList.contains("qcs-flash-row"));
  assert.ok((await box(W.locator(".qcs-tree-pane"))).width > 100, "the explorer was reopened");
});

test("a step can come back to a line; on a pinned line the step's colour wins", async () => {
  const W = ws("revisit");
  await W.scrollIntoViewIfNeeded();
  const line = (i) => W.locator(".cm-line").nth(i);
  const cls = async (i) => (await line(i).getAttribute("class")) || "";
  const edge = (i) => line(i).evaluate((l) => getComputedStyle(l).boxShadow);
  assert.match(await cls(1), /qcs-pinned-line/, "note 4 is pinned on line 2");
  await bar("revisit").locator(".qcs-tour-start").click();
  await popover().waitFor();
  assert.match(await cls(0), /qcs-step-line/); // step 1
  await popover().locator(".driver-popover-next-btn").click();
  await page.waitForFunction(() => document.querySelectorAll("#revisit .cm-line")[1]?.classList.contains("qcs-step-line"));
  const stepEdgeOnPinned = await edge(1); // step 2, on the pinned line
  await popover().locator(".driver-popover-next-btn").click();
  await page.waitForFunction(() => document.querySelectorAll("#revisit .cm-line")[0]?.classList.contains("qcs-step-line"));
  assert.doesNotMatch(await cls(1), /qcs-step-line/, "step 3 is back on line 1");
  assert.equal(stepEdgeOnPinned, await edge(0), "the step's edge colour, not the pinned one");
  await popover().locator(".driver-popover-next-btn").click(); // finish (4 is pinned, not a step)
  assert.equal(await status("revisit"), "done");
});

// ---------------------------------------------------------------- layout
test('tree="collapsed" starts closed; the Files button opens it', async () => {
  const root = ws("collapsed").locator(".qcs");
  assert.equal(await root.evaluate((e) => e.classList.contains("qcs-tree-collapsed")), true);
  const btn = ws("collapsed").locator(".qcs-files-toggle");
  assert.equal(await btn.isVisible(), true);
  await btn.click();
  assert.equal(await root.evaluate((e) => e.classList.contains("qcs-tree-collapsed")), false);
});

test("drawer explorer (narrow): the title and clicks on other panes close it", async () => {
  await page.setViewportSize({ width: 520, height: 900 });
  const root = ws("collapsed").locator(".qcs");
  await page.waitForFunction(() => document.querySelector("#collapsed .qcs").classList.contains("qcs-narrow"));
  const isOpen = () => root.evaluate((e) => e.classList.contains("qcs-tree-open"));
  const btn = ws("collapsed").locator(".qcs-files-toggle");
  const title = ws("collapsed").locator(".qcs-tree-pane .qcs-pane-title");

  await btn.click();
  assert.equal(await isOpen(), true, "Files button opens the drawer");
  await title.click();
  assert.equal(await isOpen(), false, "clicking the Explorer title closes it");

  await btn.click();
  assert.equal(await isOpen(), true);
  // the part of the editor the drawer doesn't cover
  const ed = await ws("collapsed").locator(".qcs-editor").boundingBox();
  await page.mouse.click(ed.x + ed.width - 20, ed.y + ed.height / 2);
  assert.equal(await isOpen(), false, "clicking the editor closes it");

  await btn.click();
  await ws("collapsed").locator(".qcs-console-out").click();
  assert.equal(await isOpen(), false, "clicking the console closes it");

  await btn.click();
  // The open drawer covers the left end of the tab strip (the only tab is
  // under it), so click the strip's uncovered right end. Clicking the tab
  // itself only worked while the drawer was still sliding in.
  const strip = await ws("collapsed").locator(".qcs-tabs").boundingBox();
  await page.mouse.click(strip.x + strip.width - 10, strip.y + strip.height / 2);
  assert.equal(await isOpen(), false, "clicking the tab strip closes it");

  // clicks inside the drawer (other than the title) keep it open
  await btn.click();
  await ws("collapsed")
    .locator(".qcs-tree-pane .qcs-tree-scroll")
    .click({ position: { x: 20, y: 120 } });
  assert.equal(await isOpen(), true, "clicking empty space in the drawer keeps it open");
  await title.click();
  await page.setViewportSize({ width: 1300, height: 900 });
});

test("side explorer (wide): clicking the Explorer title collapses it; Files reopens it", async () => {
  const root = ws("collapsed").locator(".qcs");
  await page.waitForFunction(() => !document.querySelector("#collapsed .qcs").classList.contains("qcs-narrow"));
  const collapsed = () => root.evaluate((e) => e.classList.contains("qcs-tree-collapsed"));
  if (await collapsed()) await ws("collapsed").locator(".qcs-files-toggle").click();
  assert.equal(await collapsed(), false);
  await ws("collapsed").locator(".qcs-tree-pane .qcs-pane-title").click();
  assert.equal(await collapsed(), true, "title collapses the side panel");
  await ws("collapsed").locator(".qcs-files-toggle").click();
  assert.equal(await collapsed(), false, "Files reopens it");
});

test("every workspace with an explorer has the Files button, open or closed", async () => {
  // multi-file, tree shown (wide)
  const tour = ws("tour").locator(".qcs-files-toggle");
  assert.equal(await tour.isVisible(), true);
  assert.equal(await tour.getAttribute("aria-expanded"), "true");
  // single file, tree="auto" (starts closed)
  const plain = ws("plain").locator(".qcs-files-toggle");
  assert.equal(await plain.isVisible(), true);
  assert.equal(await plain.getAttribute("aria-expanded"), "false");
  await plain.click();
  assert.equal(
    await ws("plain").locator(".qcs-tree-pane").isVisible(),
    true,
    "a single-file workspace can open its explorer",
  );
  await plain.click();
  // tree="hide": no button
  assert.equal(
    (await ws("ed-only").locator(".qcs-files-toggle").count()) === 0 ||
      !(await ws("ed-only").locator(".qcs-files-toggle").isVisible()),
    true,
  );
});

test("a single-file workspace's tab can't be closed", async () => {
  const w = ws("ed-collapsed");
  assert.equal(await w.locator(".qcs-tab").count(), 1);
  assert.equal(await w.locator(".qcs-tab-close").count(), 0, "no close button");
  const tab = w.locator(".qcs-tab").first();
  await tab.click({ button: "middle" });
  await tab.focus();
  await page.keyboard.press("Delete");
  assert.equal(await w.locator(".qcs-tab").count(), 1, "middle-click and Delete don't close it either");
  // a multi-file workspace with an explorer still can
  assert.ok((await ws("tour").locator(".qcs-tab-close").count()) > 0);
});

test('markdown: tree="collapsed" console="collapsed" starts as just an editor, both panes reachable', async () => {
  const w = ws("ed-collapsed");
  const root = w.locator(".qcs");
  assert.equal(await root.evaluate((e) => e.classList.contains("qcs-tree-collapsed")), true, "explorer collapsed");
  assert.equal(await root.evaluate((e) => e.classList.contains("qcs-console-collapsed")), true, "console collapsed");
  assert.equal(await w.locator(".qcs-tree-pane").isVisible(), false);
  assert.equal(await w.locator(".qcs-console-out").isVisible(), false);
  // the collapsed affordances are there: Files button and the Console title bar
  assert.equal(await w.locator(".qcs-files-toggle").isVisible(), true);
  const consoleTitle = w.locator(".qcs-console-pane > .qcs-pane-title");
  assert.equal(await consoleTitle.isVisible(), true);
  // and they open the panes
  await w.locator(".qcs-files-toggle").click();
  assert.equal(await w.locator(".qcs-tree-pane").isVisible(), true);
  await w.locator(".qcs-tree-pane > .qcs-pane-title").click();
  await consoleTitle.click();
  assert.equal(await w.locator(".qcs-console-out").isVisible(), true, "clicking the Console title opens it");
  await consoleTitle.click();
  assert.equal(await w.locator(".qcs-console-out").isVisible(), false, "and closes it again");
});

test('markdown: tree="hide" console="none" is just an editor; its files cannot be closed', async () => {
  const w = ws("ed-only");
  assert.equal(await w.locator(".qcs-tree-pane").isVisible(), false, "no explorer");
  assert.equal(await w.locator(".qcs-sash-x").isVisible(), false, "no explorer handle");
  assert.equal(await w.locator(".qcs-files-toggle").isVisible(), false, "no Files button");
  assert.equal(await w.locator(".qcs-console-pane").isVisible(), false, "no console, not even its title bar");
  assert.equal(await w.locator(".qcs-sash-y").isVisible(), false, "no console handle");
  // every file is open as a tab (the only way to reach them), and none can be closed
  assert.deepEqual(await w.locator(".qcs-tab .qcs-tab-label").allInnerTexts(), ["one.py", "two.py"]);
  assert.equal(await w.locator(".qcs-tab-close").count(), 0);
  const tab = w.locator(".qcs-tab").first();
  await tab.click({ button: "middle" });
  await tab.focus();
  await page.keyboard.press("Delete");
  assert.equal(await w.locator(".qcs-tab").count(), 2, "middle-click and Delete don't close tabs");
  await w.locator(".qcs-tab").nth(1).click();
  assert.match(await w.locator(".cm-content").innerText(), /print\("two"\)/);
});

test("file badges: logos, { }, extensions up to 3 letters, otherwise blank", async () => {
  const badges = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("#badges .qcs-tree-row")]
        .filter((r) => r.querySelector(".qcs-file-badge"))
        .map((r) => {
          const b = r.querySelector(".qcs-file-badge");
          const kind = b.classList.contains("qcs-file-logo")
            ? "logo"
            : b.classList.contains("qcs-file-glyph")
              ? "glyph"
              : b.classList.contains("qcs-file-blank")
                ? "blank"
                : b.textContent;
          return [r.querySelector(".qcs-tree-label").textContent, kind];
        }),
    ),
  );
  assert.deepEqual(badges, {
    "main.py": "logo",
    "analysis.R": "logo",
    "response.json": "glyph", // "{ }"
    "table.csv": "CSV",
    "README.md": "MD",
    "notes.qmd": "QMD",
    "query.sql": "SQL",
    "app.js": "JS",
    "notes.txt": "TXT",
    Makefile: "blank", // no extension
    "config.yaml": "blank", // extension longer than 3
  });
  // the same rectangle for every file type
  const sizes = await page.evaluate(() => [
    ...new Set(
      [...document.querySelectorAll("#badges .qcs-file-badge")].map((b) => {
        const r = b.getBoundingClientRect();
        return `${r.width}x${r.height}`;
      }),
    ),
  ]);
  assert.deepEqual(sizes, ["22x16"]);
});

test("file badges: text is centred in its rectangle, and the rectangle on the file name", async () => {
  const off = await page.evaluate(() => {
    const out = [];
    const baselineOf = (el) => {
      const probe = document.createElement("span");
      probe.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      el.appendChild(probe);
      const y = probe.getBoundingClientRect().top;
      probe.remove();
      return y;
    };
    const ctx = document.createElement("canvas").getContext("2d");
    for (const row of document.querySelectorAll("#badges .qcs-tree-row")) {
      const badge = row.querySelector(".qcs-file-badge");
      if (!badge) continue;
      const bb = badge.getBoundingClientRect();
      const centre = bb.top + bb.height / 2;
      // rectangle vs the file name's cap-height centre
      const label = row.querySelector(".qcs-tree-label");
      let cs = getComputedStyle(label);
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      out.push({ what: label.textContent + " box", d: centre - (baselineOf(label) - ctx.measureText("H").actualBoundingBoxAscent / 2) });
      // label text (ink) vs the rectangle
      const txt = badge.querySelector(".qcs-file-badge-txt");
      if (txt) {
        cs = getComputedStyle(txt);
        ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const m = ctx.measureText(txt.textContent);
        const ink = baselineOf(txt) + (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2;
        out.push({ what: txt.textContent + " text", d: ink - centre });
      }
    }
    return out;
  });
  // within a pixel: what's left is rounding to whole pixels and round letters' overshoot
  const bad = off.filter((o) => Math.abs(o.d) > 0.75).map((o) => `${o.what}: ${o.d.toFixed(2)}px`);
  assert.deepEqual(bad, []);
});

test("workspaces without notes are unchanged", async () => {
  assert.equal(await ws("plain").locator(".qcs-tourbar").count(), 0);
  assert.equal(await editable("plain"), "true");
  assert.match(await ws("plain").locator(".cm-content").innerText(), /# an ordinary comment/);
  assert.equal(await ws("plain").locator(".qcs-footnotes").count(), 0);
});

test("side by side: editor and prose in columns, editor stays in view while scrolling", async () => {
  const cols = page.locator("#cols-side");
  assert.equal(await cols.evaluate((e) => getComputedStyle(e).display), "grid");
  const editor = page.locator("#cols-side > .qcs-col-editor");
  const prose = page.locator("#cols-side > .qcs-col-prose");
  const e0 = await editor.boundingBox();
  const p0 = await prose.boundingBox();
  assert.ok(e0.x + e0.width <= p0.x, "editor on the left of the prose");
  await prose.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await page.evaluate(() => window.scrollBy(0, 500));
  await page.waitForTimeout(600); // Quarto's navbar may slide away (headroom)
  // the workspace sticks (the column itself stretches to the layout's height)
  const e1 = await ws("side").boundingBox();
  // just below a visible fixed navbar (Quarto), else 12px from the top
  const navBottom = await page.evaluate(() => {
    const h = document.querySelector("#quarto-header");
    return h ? Math.max(0, h.getBoundingClientRect().bottom) : 0;
  });
  assert.ok(Math.abs(e1.y - (navBottom + 12)) < 2, `editor stuck below the navbar (y=${e1.y}, navbar ${navBottom})`);
  // sticky mode sizes the workspace to the viewport
  const h = await ws("side")
    .locator(".qcs")
    .evaluate((e) => e.getBoundingClientRect().height);
  assert.ok(h > 700, `workspace fills the viewport height (h=${h})`);
});

// Regression test for the columns stacking on laptops (review/done/quarto-codespaces-columns-stacking.md).
// Only meaningful on a Quarto render (render-quarto.sh): the plain fixture has no page grid.
test("side by side at a laptop width (1100px) when the page has room for two columns", async () => {
  // Quarto's text column is ~713px wide at 1100px, but the page itself
  // (page-start..page-end) is ~1050px. Two columns fit there, so they should
  // be side by side rather than stacked.
  await page.setViewportSize({ width: 1100, height: 900 });
  try {
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector("quarto-codespace.qcs-ready");
    await page.waitForTimeout(200);
    const room = await page.evaluate(() => {
      // the width the layout gets at page width (what the widen button gives)
      const c = document.querySelector("#cols-side");
      const had = c.classList.contains("qcs-wide");
      c.classList.add("qcs-wide");
      const w = c.getBoundingClientRect().width;
      if (!had) c.classList.remove("qcs-wide");
      return w;
    });
    const e = await page.locator("#cols-side > .qcs-col-editor").boundingBox();
    const p = await page.locator("#cols-side > .qcs-col-prose").boundingBox();
    // horizontal only: with a sticky editor the two tops differ once the page is scrolled
    const sideBySide = e.x + e.width <= p.x + 1;
    assert.ok(room >= 760, `test precondition: the page has room (${Math.round(room)}px)`);
    assert.ok(
      sideBySide,
      `editor and prose side by side (editor x=${Math.round(e.x)} w=${Math.round(e.width)}, prose x=${Math.round(p.x)}, y ${Math.round(e.y)} vs ${Math.round(p.y)})`,
    );
  } finally {
    await page.setViewportSize({ width: 1300, height: 900 });
  }
});

test("side by side: the divider resizes the columns and is remembered", async () => {
  const sash = page.locator("#cols-side > .qcs-col-sash");
  const editor = page.locator("#cols-side > .qcs-col-editor");
  const w0 = (await editor.boundingBox()).width;
  const s = await sash.boundingBox();
  const y = Math.max(s.y, 0) + 100; // the sash is taller than the viewport
  await page.mouse.move(s.x + s.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(s.x + s.width / 2 + 120, y, { steps: 5 });
  await page.mouse.up();
  const w1 = (await editor.boundingBox()).width;
  assert.ok(w1 > w0 + 100, `editor column wider after dragging (${w0} -> ${w1})`);
  await page.reload();
  await page.waitForSelector("quarto-codespace.qcs-ready");
  const w2 = (await page.locator("#cols-side > .qcs-col-editor").boundingBox()).width;
  assert.ok(Math.abs(w2 - w1) < 3, `width remembered (${w1} vs ${w2})`);
});

test("side by side: starts at page width (wide), and the widen button toggles it", async () => {
  const btn = ws("side").locator(".qcs-widen");
  const cols = page.locator("#cols-side");
  const isWide = () => cols.evaluate((e) => e.classList.contains("qcs-wide"));
  assert.equal(await isWide(), true, "wide by default");
  if (!(await cols.evaluate((e) => !!e.closest(".page-columns")))) {
    // no Quarto page grid: text and page width are the same, nothing to switch
    assert.equal(await btn.isVisible(), false, "no widen button without a page grid");
    return;
  }
  assert.equal(await btn.getAttribute("aria-pressed"), "true");
  await btn.click();
  assert.equal(await isWide(), false);
  assert.equal(await btn.getAttribute("aria-pressed"), "false");
  await btn.click();
  assert.equal(await isWide(), true);
});

test("a standalone workspace can widen past the text column (Quarto page grid)", async () => {
  const wrap = ws("plain").locator("xpath=ancestor::div[contains(@class,'qcs-wrap')]");
  assert.equal(await wrap.count(), 1, "the filter wraps the workspace in .qcs-wrap");
  // no column-* class: Quarto would collapse its table of contents next to it
  assert.equal(await wrap.evaluate((e) => [...e.classList].some((c) => c.startsWith("column-"))), false);
  const btn = ws("plain").locator(".qcs-widen");
  const onGrid = await wrap.evaluate((e) => !!e.closest(".page-columns"));
  if (!onGrid) {
    // a page without Quarto's grid has nothing to widen into: no button
    assert.equal(await btn.count(), 0, "no widen button without a page grid");
    return;
  }
  // the button sits first in the tab bar's actions, before Read-only / Run
  assert.equal(await ws("plain").locator(".qcs-actions > :first-child").getAttribute("class"), "qcs-icon-btn qcs-widen");
  const width = () => ws("plain").evaluate((e) => e.getBoundingClientRect().width);
  const text = await width();
  assert.equal(await btn.getAttribute("aria-pressed"), "false", "text width by default");
  await btn.click();
  const wide = await width();
  assert.ok(wide > text + 100, `wider than the text column (${Math.round(text)} -> ${Math.round(wide)})`);
  await page.reload();
  await page.waitForSelector("quarto-codespace.qcs-ready");
  assert.ok(Math.abs((await width()) - wide) < 2, "remembered after a reload");
  // while the widened workspace is on screen, the margin table of contents fades out
  await ws("plain").scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.body.classList.contains("qcs-wide-in-view"));
  await ws("plain").locator(".qcs-widen").click();
  assert.ok(Math.abs((await width()) - text) < 2, "and back to the text column");
  assert.equal(await page.evaluate(() => document.body.classList.contains("qcs-wide-in-view")), false);
});

test("at text width, workspaces don't collapse Quarto's table of contents", async () => {
  // quarto.js collapses the margin TOC next to any element with a column-* class;
  // standalone workspaces must not carry one (only .qcs-columns layouts do).
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll("quarto-codespace")]
      .filter((w) => !w.closest(".qcs-columns"))
      .filter((w) => {
        for (let el = w; el && el.tagName !== "MAIN"; el = el.parentElement)
          if ([...el.classList].some((c) => c.startsWith("column-") && c !== "column-body")) return true;
        return false;
      })
      .map((w) => w.id),
  );
  assert.deepEqual(offenders, []);
});

// Regression: at windows under ~1150px Quarto's text column is under the
// stacking width. Pressing the button (wide -> text width) used to stack the
// columns and hide the button, leaving no way back; a remembered text-width
// choice did the same on load. Only meaningful on a Quarto render.
test("side by side: the button never leaves the columns stacked when the page has room", async () => {
  await page.setViewportSize({ width: 1100, height: 800 });
  try {
    for (const remembered of [null, false]) {
      await page.evaluate((remembered) => {
        localStorage.clear();
        if (remembered !== null)
          localStorage.setItem(
            `quarto-codespaces:v1:cols:${location.pathname}#side`,
            JSON.stringify({ wide: remembered, frac: 0.5 }),
          );
      }, remembered);
      await page.reload();
      await page.waitForSelector("quarto-codespace.qcs-ready");
      await page.locator("#cols-side").scrollIntoViewIfNeeded();
      const sideBySide = async () => {
        const e = await page.locator("#cols-side > .qcs-col-editor").boundingBox();
        const p = await page.locator("#cols-side > .qcs-col-prose").boundingBox();
        return e.x + e.width <= p.x + 1;
      };
      const btn = ws("side").locator(".qcs-widen");
      const what = remembered === null ? "default" : "remembered text width";
      assert.ok(await sideBySide(), `${what}: side by side on load`);
      if ((await btn.count()) && (await btn.isVisible()) && !(await btn.isDisabled())) await btn.click();
      assert.ok(await sideBySide(), `${what}: still side by side after pressing the button`);
      // the button is still there (enabled, or disabled and saying why), on a
      // page with Quarto's grid (without one there's no button at all)
      if (await page.locator("#cols-side").evaluate((e) => !!e.closest(".page-columns")))
        assert.equal(await btn.isVisible(), true, `${what}: the button is still visible`);
    }
  } finally {
    await page.evaluate(() => localStorage.clear());
    await page.setViewportSize({ width: 1300, height: 900 });
    await page.reload();
    await page.waitForSelector("quarto-codespace.qcs-ready");
  }
});

test("side by side with an intro: text above the workspace in its column; the text scrolls away, the workspace sticks", async () => {
  const cols = page.locator("#cols-intro");
  const editorCol = cols.locator(":scope > .qcs-col-editor");
  const proseCol = cols.locator(":scope > .qcs-col-prose");
  const intro = editorCol.locator("p").first();
  assert.match(await intro.innerText(), /Edit the list and press Run/);
  assert.equal(await proseCol.locator("text=Edit the list").count(), 0, "the intro isn't in the prose column");
  // editor on the right (editor="right"), intro above the workspace
  const ec = await editorCol.boundingBox();
  const pc = await proseCol.boundingBox();
  assert.ok(pc.x + pc.width <= ec.x + 1, "prose on the left, editor column on the right");
  const i0 = await intro.boundingBox();
  const w0 = await ws("side-intro").boundingBox();
  assert.ok(i0.y + i0.height <= w0.y, "the intro is above the workspace");
  // scroll into the layout: the intro goes off-screen, the workspace sticks
  // (not so far that the end of the layout pushes the workspace back up)
  await proseCol.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await page.evaluate(() => window.scrollBy(0, 300));
  await page.waitForTimeout(600);
  const navBottom = await page.evaluate(() => {
    const h = document.querySelector("#quarto-header");
    return h ? Math.max(0, h.getBoundingClientRect().bottom) : 0;
  });
  const i1 = await intro.boundingBox();
  const w1 = await ws("side-intro").boundingBox();
  assert.ok(i1.y + i1.height < navBottom + 1, `the intro scrolled away (bottom at ${Math.round(i1.y + i1.height)})`);
  assert.ok(Math.abs(w1.y - (navBottom + 12)) < 2, `the workspace stuck below the navbar (y=${Math.round(w1.y)})`);
  const vh = await page.evaluate(() => innerHeight);
  assert.ok(w1.y + w1.height <= vh + 1, "the whole workspace (console included) is on screen");
  assert.ok(w1.height > vh - navBottom - 60, `full height (h=${Math.round(w1.height)})`);
});

test("side by side: narrow screens stack the columns", async () => {
  await page.setViewportSize({ width: 700, height: 900 });
  await page.waitForFunction(() => document.querySelector("#cols-side").classList.contains("qcs-stacked"));
  const e = await page.locator("#cols-side > .qcs-col-editor").boundingBox();
  const p = await page.locator("#cols-side > .qcs-col-prose").boundingBox();
  assert.ok(e.y + e.height <= p.y + 1, "editor above the prose");
  await page.setViewportSize({ width: 1300, height: 900 });
});

test("no uncaught page errors", () => {
  assert.deepEqual(pageErrors, []);
});
