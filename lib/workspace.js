/**
 * The `<quarto-codespace>` custom element: a small VS Code-like editor with a
 * file explorer, tabs, a console and a Run button. This file builds it and
 * connects the parts that live in the other files:
 *   editor.js (CodeMirror), tree.js (explorer), console.js (output),
 *   splitter.js (draggable panel edges), notes.js / tour.js / footnotes.js
 *   (notes and walkthroughs), columns.js (side-by-side layout and widening),
 *   runtimes/ (running R and Python in the browser), storage.js (saving).
 *
 * The Quarto filter (_extensions/quarto-codespaces/quarto-codespaces.lua) writes the
 * element into the page, with its settings as JSON in a child
 * `<script type="application/json" class="qcs-config">`, shaped like:
 *
 * ```js
 * {
 *   "id": "first-call",                // required, unique per page
 *   "readonly": false,                 // lock every file
 *   "runnable": true,                  // false = no Run button / console
 *   "height": "28rem",                 // any CSS length
 *   "console": "open" | "collapsed" | "none",
 *   "tree": "auto" | "show" | "hide" | "collapsed", // auto hides it for a single file
 *   "editorOnly": false,               // just the editor: no tree, tab bar or console (not runnable)
 *   "persist": true,                   // keep reader edits in localStorage
 *   "session": "fresh" | "persistent", // fresh environment per run, or one per workspace
 *   "packages": { "r": [], "python": [] },
 *   "open": "main.R",
 *   "files": [{ "path": "main.R", "content": "...", "readonly": false, "hidden": false }],
 *   "setup": [{ "lang": "r", "code": "..." }],  // hidden code run before user code
 *   "notes": [{ "n": 1, "style": "popover"|"inline"|"footnote", "pinned": false,
 *               "kind": "lines"|"run"|"console"|"explorer", "path": "main.R", "lines": [2, 6],
 *               "title": "...", "file": "main.R",
 *               "files": ["utils/a.py"], "open": "main.py" }]  // explorer notes; files [] = the whole pane
 * }
 * ```
 *
 * The element also holds the filter's fallback (the files as plain code
 * blocks, for readers without JavaScript). The CSS hides it once the
 * component has started (the `qcs-ready` class). Note bodies are rendered by
 * Quarto into that fallback (.qcs-notes > .qcs-note[data-qcs-note=n]) and copied
 * from there into popovers, inline notes and footnotes.
 *
 * @module
 */
import { createFileState, createView, langFromPath, RUNNABLE, lockCompartment, lockExtensions } from "./editor.js";
import { notesExtension } from "./notes.js";
import { Tour } from "./tour.js";
import { Footnotes } from "./footnotes.js";
import { TreeNotes } from "./tree-notes.js";
import { setupColumns, setupWiden } from "./columns.js";
import { FileTree } from "./tree.js";
import { OutputConsole } from "./console.js";
import { makeSplitter } from "./splitter.js";
import { loadState, saveState, clearState, hashString } from "./storage.js";
import { icons, fileBadge } from "./icons.js";
import { el } from "./dom.js";
import { getRuntime } from "./runtimes/index.js";

// Narrower than this (px), the explorer becomes a drawer over the editor.
const NARROW_PX = 560;
// The console's share of the workspace height when it opens.
const CONSOLE_SHARE = 0.36;

/** Quote a path for display in a shell command, only when it needs it. */
function shellQuote(p) {
  return /^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`;
}

/** "pkg/sub/mod.py" -> "pkg.sub.mod" (what `python -m` takes). */
function moduleName(path) {
  return path.replace(/\.py$/, "").split("/").join(".");
}

/** Can file `f` run as a module? Python files can, except a package's
 *  __init__.py (`python -m pkg` runs pkg/__main__.py, not __init__.py). */
function canRunAsModule(f) {
  return f.lang === "python" && !/(^|\/)__init__\.py$/.test(f.path);
}

/** The terminal command (from the workspace root) that a run is equivalent to. */
function commandFor(f, mode = "file") {
  if (f.lang === "r") return `Rscript ${shellQuote(f.path)}`;
  if (mode === "module" && canRunAsModule(f)) return `python -m ${moduleName(f.path)}`;
  return `python ${shellQuote(f.path)}`;
}

/** Has the reader changed this file? */
const isDirty = (f) => f.content !== f.default;

// Ids already used on this page.
const usedIds = new Set();

/** An id that's safe to use in a path and unique on the page:
 *  "my id" -> "my-id"; a second "my-id" -> "my-id-2". */
function uniqueId(raw) {
  const base = String(raw || "codespace").replace(/[^A-Za-z0-9_-]/g, "-") || "codespace";
  let id = base;
  let n = 2;
  while (usedIds.has(id)) id = `${base}-${n++}`;
  usedIds.add(id);
  return id;
}

/** A version of `fn` that only runs once calls have stopped for `ms`
 *  milliseconds (so saving after every keystroke happens once, at the end). */
function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// A custom element is a class that extends HTMLElement. The browser calls its
// connectedCallback() when a <quarto-codespace> appears in the page.
export class QuartoCodespace extends HTMLElement {
  #started = false; // `#name` fields and methods are private to the class

  connectedCallback() {
    if (this.#started) return;
    // When the script loads in <head>, the element is connected before its
    // children (the JSON config) have been parsed: wait for them.
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => this.#start(), { once: true });
    } else {
      this.#start();
    }
  }

  /** Read the JSON config and build the workspace. On any error, leave the
   *  no-JavaScript fallback showing and log the problem. */
  #start() {
    if (this.#started) return;
    this.#started = true;
    let cfg;
    try {
      cfg = JSON.parse(this.querySelector(":scope > script.qcs-config").textContent);
    } catch (err) {
      console.error("quarto-codespaces: missing or invalid config", err, this);
      return;
    }
    try {
      this.#setup(cfg);
      this.classList.add("qcs-ready");
    } catch (err) {
      console.error("quarto-codespaces: failed to start", err, this);
    }
  }

  // ---------------------------------------------------------------------------
  // setup
  // ---------------------------------------------------------------------------
  /** Build everything from the config `raw`. Runs once per workspace. */
  #setup(raw) {
    // The defaults, overridden by whatever the config sets (`...raw` copies its keys).
    const cfg = (this.cfg = {
      readonly: false,
      runnable: true,
      height: "28rem",
      console: "open",
      tree: "auto",
      persist: true,
      session: "fresh",
      ...raw,
    });
    // editor-only: nothing but the editor. No explorer, no console, and no
    // tab bar (tabs, Run, Files, widen). Without a console there's nowhere for
    // output to go, so it isn't runnable either (Ctrl/Cmd+Enter does nothing).
    cfg.editorOnly = !!cfg.editorOnly; // `!!x` turns x into true/false
    if (cfg.editorOnly) Object.assign(cfg, { tree: "hide", console: "none", runnable: false });
    // pandoc's JSON encoder writes an empty Lua list as {} instead of [].
    const asList = (v) => (Array.isArray(v) ? v : []);
    cfg.files = asList(cfg.files);
    cfg.setup = asList(cfg.setup);
    cfg.notes = asList(cfg.notes);
    const pk = cfg.packages && typeof cfg.packages === "object" ? cfg.packages : {};
    cfg.packages = { r: asList(pk.r), python: asList(pk.python ?? pk.py) };
    this.wsId = uniqueId(cfg.id || this.id);
    this.storageKey = `${location.pathname}#${this.wsId}`;
    this.saveSoon = debounce(() => this.#save(), 300); // save after a pause
    this.saveNow = () => this.#save();

    // ----- files ------------------------------------------------------------
    // path -> { path, lang, default (the author's text), content (now), readonly, hidden, state }
    this.files = new Map();
    for (const f of cfg.files) {
      const path = String(f.path).replace(/^\.?\//, ""); // drop a leading "./" or "/"
      this.files.set(path, {
        path,
        lang: f.lang || langFromPath(path),
        default: f.content ?? "",
        content: f.content ?? "",
        readonly: !!(cfg.readonly || f.readonly),
        hidden: !!f.hidden,
        state: null, // the file's editor state, created when it's first opened
      });
    }
    // the files the reader can see (not hidden="true")
    const visible = () => this.fileList.filter((f) => !f.hidden);
    this.defaultsHash = hashString(JSON.stringify(this.fileList.map((f) => [f.path, f.default, f.readonly])));

    // ----- restore saved edits and layout --------------------------------------
    let saved = cfg.persist ? loadState(this.storageKey) : null;
    // The author changed the page's files: old edits would hide the new code.
    if (saved && saved.hash !== this.defaultsHash) saved = { ui: saved.ui };
    for (const [path, content] of Object.entries(saved?.edits || {})) {
      const f = this.files.get(path);
      if (f && !f.readonly && typeof content === "string") f.content = content;
    }
    const ui = saved?.ui || {};

    // ----- notes -----------------------------------------------------------------
    this.noteSource = this.querySelector(":scope > .qcs-fallback .qcs-notes");
    this.notesByPath = new Map(); // path -> the notes on lines of that file
    for (const n of cfg.notes) {
      if (n.kind === "explorer") n.files = asList(n.files);
      if (n.kind !== "lines" || !this.files.get(n.path)) continue;
      n.lines = asList(n.lines);
      if (!this.notesByPath.has(n.path)) this.notesByPath.set(n.path, []);
      this.notesByPath.get(n.path).push(n);
    }
    // walkthrough steps: every note that isn't pinned (and whose file exists)
    const steps = cfg.notes.filter((n) => !n.pinned && (n.kind !== "lines" || this.files.get(n.path)));

    // ----- DOM -----------------------------------------------------------------
    const root = (this.root = el("div", "qcs"));
    root.innerHTML = `
      <div class="qcs-body">
        <nav class="qcs-tree-pane" aria-label="Files">
          <div class="qcs-pane-title"><button type="button" class="qcs-pane-title-btn qcs-tree-title" title="Hide files" aria-label="Hide files">Explorer</button></div>
          <div class="qcs-tree-scroll"></div>
        </nav>
        <div class="qcs-sash qcs-sash-x"></div>
        <section class="qcs-editor-pane" aria-label="Editor">
          <div class="qcs-tabbar">
            <button type="button" class="qcs-icon-btn qcs-files-toggle" title="Show files" aria-label="Show files" aria-expanded="false" hidden>${icons.files}</button>
            <div class="qcs-tabs" role="tablist"></div>
            <div class="qcs-actions">
              <span class="qcs-ro-badge" hidden>${icons.lock}<span>Read-only</span></span>
              <div class="qcs-run-group">
                <button type="button" class="qcs-run" title="Run (Ctrl/Cmd+Enter)">${icons.play}<span>Run</span></button>
                <button type="button" class="qcs-run-more" aria-haspopup="menu" aria-expanded="false" aria-label="Run options" title="Run options" hidden>${icons.chevronDown}</button>
              </div>
            </div>
          </div>
          <div class="qcs-editor"></div>
          <div class="qcs-editor-empty" hidden>Select a file from the explorer.</div>
        </section>
      </div>
      <div class="qcs-sash qcs-sash-y"></div>
      <section class="qcs-console-pane" aria-label="Console">
        <div class="qcs-pane-title">
          <span>Console</span>
          <span class="qcs-status" aria-live="polite"></span>
          <span class="qcs-console-actions">
            <button type="button" class="qcs-icon-btn qcs-reset-env" title="Reset environment (forget variables from previous runs)" hidden>${icons.restart}</button>
            <button type="button" class="qcs-icon-btn qcs-reset-files" title="Reset files to their original content">${icons.reset}</button>
            <button type="button" class="qcs-icon-btn qcs-clear" title="Clear console">${icons.clear}</button>
          </span>
        </div>
        <div class="qcs-console-out" tabindex="0" aria-live="polite" aria-label="Console output"></div>
      </section>
      <div class="qcs-sash qcs-sash-bottom" title="Drag to resize"></div>
      <div class="qcs-run-menu" role="menu" aria-label="Run options" hidden>
        <button type="button" role="menuitemradio" class="qcs-run-menu-item" data-mode="file" aria-checked="true">
          <span class="qcs-run-menu-check" aria-hidden="true"></span><span class="qcs-run-menu-label">Run file</span><code class="qcs-run-menu-cmd"></code>
        </button>
        <button type="button" role="menuitemradio" class="qcs-run-menu-item" data-mode="module" aria-checked="false">
          <span class="qcs-run-menu-check" aria-hidden="true"></span><span class="qcs-run-menu-label">Run as module</span><code class="qcs-run-menu-cmd"></code>
        </button>
      </div>`;
    this.appendChild(root);

    // `$(".x")`: the first element inside this workspace with class x
    const $ = (s) => root.querySelector(s);
    this.tabsEl = $(".qcs-tabs");
    this.runBtn = $(".qcs-run");
    this.runMoreBtn = $(".qcs-run-more");
    this.runMenu = $(".qcs-run-menu");
    this.roBadge = $(".qcs-ro-badge");
    this.emptyEl = $(".qcs-editor-empty");
    this.resetFilesBtn = $(".qcs-reset-files");
    this.bottomSash = $(".qcs-sash-bottom");
    this.filesBtn = $(".qcs-files-toggle");
    this.consolePane = $(".qcs-console-pane");
    this.view = createView($(".qcs-editor"));
    this.console = new OutputConsole($(".qcs-console-out"), $(".qcs-status"));
    this.tree = new FileTree($(".qcs-tree-scroll"), { onOpen: (p) => this.open(p) });
    this.tree.render(visible());

    // ----- walkthrough and footnotes ----------------------------------------------
    this.locked = false; // true while the walkthrough locks the files
    if (steps.length) {
      this.tour = new Tour(this, steps, ui.tour || {});
      $(".qcs-tabbar").after(this.tour.bar);
      this.locked = this.tour.locked;
      root.classList.toggle("qcs-locked", this.locked);
      this.tour.render();
    }
    const explorerNotes = cfg.tree === "hide" ? [] : cfg.notes.filter((n) => n.kind === "explorer");
    const footnoteNotes = cfg.notes.filter(
      (n) => n.style === "footnote" && ((n.kind === "lines" && this.files.get(n.path)) || explorerNotes.includes(n))
    );
    if (footnoteNotes.length) {
      this.footnotes = new Footnotes(this, footnoteNotes);
      root.after(this.footnotes.el);
    }
    if (explorerNotes.length) this.treeNotes = new TreeNotes(this, explorerNotes);

    // ----- sizes ------------------------------------------------------------------
    root.style.height = cfg.height;
    const measured = root.getBoundingClientRect().height || 448; // the author's height in px
    // Per-file run mode for Python files: "file" (python x.py) or "module" (python -m x).
    this.runModes = ui.runModes && typeof ui.runModes === "object" ? { ...ui.runModes } : {};
    const hasConsole = cfg.runnable && cfg.console !== "none";
    this.multiFile = visible().length > 1;
    this.hasTree = cfg.tree !== "hide";
    const treeDefault = cfg.tree === "hide" || cfg.tree === "collapsed" || (cfg.tree === "auto" && !this.multiFile) ? 0 : 190;
    // Panel sizes in px (0 = collapsed). Saved sizes win over the defaults.
    this.size = {
      height: ui.height ?? measured,
      treeW: ui.treeW ?? treeDefault,
      consoleH: hasConsole ? ui.consoleH ?? (cfg.console === "collapsed" ? 0 : Math.round(measured * CONSOLE_SHARE)) : 0,
    };
    // Parts the settings turn off: [condition, elements to hide when it's true].
    // (With tree="hide" not even the handle is left to drag the explorer out.)
    const hide = [
      [!hasConsole, ".qcs-sash-y", ".qcs-console-pane"],
      [!this.hasTree, ".qcs-sash-x", ".qcs-tree-pane"],
      [!cfg.runnable, ".qcs-run-group"],
      [cfg.editorOnly, ".qcs-tabbar"],
      [cfg.readonly, ".qcs-reset-files"],
    ];
    for (const [when, ...selectors] of hide) if (when) for (const s of selectors) $(s).hidden = true;
    root.classList.toggle("qcs-editor-only", cfg.editorOnly);
    if (cfg.session === "persistent") $(".qcs-reset-env").hidden = false;
    this.#applySizes();

    // The three draggable edges. Each resizes one entry of this.size.
    const sash = (selector, key, opts) =>
      makeSplitter($(selector), {
        get: () => this.size[key],
        set: (px) => ((this.size[key] = px), this.#applySizes()),
        onEnd: () => this.#save(),
        ...opts,
      });
    this.sashes = {
      tree: sash(".qcs-sash-x", "treeW", {
        axis: "x",
        label: "Resize file explorer",
        min: 110,
        max: () => Math.max(110, root.clientWidth - 220),
        collapsible: true,
      }),
      console: sash(".qcs-sash-y", "consoleH", {
        axis: "y",
        label: "Resize console",
        invert: true, // the console is below its handle: dragging up grows it
        min: 56,
        max: () => Math.max(56, this.size.height - 110),
        collapsible: true,
      }),
      height: sash(".qcs-sash-bottom", "height", { axis: "y", label: "Resize codespace height", min: 220, max: 2400 }),
    };
    this.#refreshSashes();

    // ----- buttons -------------------------------------------------------------
    this.runBtn.addEventListener("click", () => this.run());
    this.#setupRunMenu();
    $(".qcs-clear").addEventListener("click", () => this.console.clear());
    // Clicking the Console title bar (not its buttons) collapses or restores
    // it, like the Explorer title.
    $(".qcs-console-pane > .qcs-pane-title").addEventListener("click", (e) => {
      if (!e.target.closest("button")) this.sashes.console.toggle();
    });
    this.resetFilesBtn.addEventListener("click", () => this.resetFiles());
    $(".qcs-reset-env").addEventListener("click", () => this.resetEnvironment());

    // ----- the explorer: a side panel, or a drawer over the editor when narrow ----
    this.filesBtn.addEventListener("click", () => this.toggleFiles());
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && root.classList.contains("qcs-tree-open")) {
        this.toggleFiles(false);
        this.filesBtn.focus();
      }
    });
    // The "Explorer" title bar closes the pane (drawer or side panel). The
    // whole bar is the target; the button inside is for keyboard users.
    $(".qcs-tree-pane > .qcs-pane-title").addEventListener("click", () => {
      this.toggleFiles(false);
      if (!this.filesBtn.hidden) this.filesBtn.focus();
    });
    // The drawer covers the editor: a press anywhere outside it (editor,
    // console, tabs, the rest of the page) closes it. The press itself still
    // goes through, e.g. to place the cursor in the editor. (`true` = the
    // capture phase: this runs before the click reaches its target.)
    const treePane = $(".qcs-tree-pane");
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!root.classList.contains("qcs-tree-open")) return;
        if (treePane.contains(e.target) || this.filesBtn.contains(e.target)) return;
        this.toggleFiles(false);
      },
      true
    );
    // Switch the `qcs-narrow` class when the workspace's width crosses NARROW_PX.
    const onResize = () => {
      const narrow = root.clientWidth > 0 && root.clientWidth < NARROW_PX;
      if (narrow !== root.classList.contains("qcs-narrow")) {
        root.classList.toggle("qcs-narrow", narrow);
        // Leaving narrow mode: close the drawer, but leave the side tree as it was.
        if (!narrow) root.classList.remove("qcs-tree-open");
        this.#updateFilesButton();
      }
    };
    onResize();
    // A ResizeObserver calls onResize whenever the element's size changes.
    if ("ResizeObserver" in window) new ResizeObserver(onResize).observe(root);
    this.#updateFilesButton();

    // ----- open files -----------------------------------------------------------
    const firstOpen = (this.#visibleFile(cfg.open) && cfg.open) || visible()[0]?.path;
    const tabs = (ui.tabs || []).filter((p) => this.#visibleFile(p));
    this.tabs = tabs.length ? tabs : firstOpen ? [firstOpen] : []; // open tabs, by path
    // Without an explorer, tabs are the only way to reach a file: open them all.
    if (!this.hasTree) {
      for (const f of visible()) if (!this.tabs.includes(f.path)) this.tabs.push(f.path);
    }
    const active = ui.active && this.tabs.includes(ui.active) ? ui.active : this.tabs[0];
    if (active) this.open(active);
    else this.#renderTabs();
    for (const f of this.files.values()) this.tree.setDirty(f.path, isDirty(f));
    this.#updateActions();

    // ----- side-by-side layout, or the widen button ---------------------------------
    const cols = this.closest(".qcs-columns");
    if (cols) setupColumns(cols, this);
    else {
      const wrap = this.closest(".qcs-wrap");
      if (wrap) setupWiden(wrap, this);
    }
  }

  /** All files, as an array (this.files is a Map). */
  get fileList() {
    return [...this.files.values()];
  }

  /** The file at `path` if it exists and isn't hidden, otherwise undefined. */
  #visibleFile(path) {
    const f = this.files.get(path);
    return f && !f.hidden ? f : undefined;
  }

  /** Show or hide the explorer: a drawer on narrow workspaces, the side panel
   *  otherwise. `force`: true shows, false hides, omitted toggles. */
  toggleFiles(force) {
    const root = this.root;
    if (root.classList.contains("qcs-narrow")) {
      const open = force ?? !root.classList.contains("qcs-tree-open");
      root.classList.toggle("qcs-tree-open", open);
      if (open) root.querySelector('.qcs-tree [tabindex="0"]')?.focus();
    } else {
      const shown = this.size.treeW > 0;
      if ((force ?? !shown) !== shown) this.sashes.tree.toggle();
    }
    this.#updateFilesButton();
  }

  /** Show the explorer if it's hidden (walkthrough explorer steps), without
   *  moving the keyboard focus into it. */
  showFiles() {
    if (!this.hasTree) return;
    if (this.root.classList.contains("qcs-narrow")) this.root.classList.add("qcs-tree-open");
    else if (this.size.treeW === 0) this.sashes.tree.toggle();
    this.#updateFilesButton();
  }

  /** Update the Files button for whether the explorer is shown. */
  #updateFilesButton() {
    const narrow = this.root.classList.contains("qcs-narrow");
    const shown = narrow ? this.root.classList.contains("qcs-tree-open") : this.size.treeW > 0;
    // Every workspace has the Files button, open or closed, unless the
    // author turned the explorer off (tree="hide").
    this.filesBtn.hidden = !this.hasTree;
    this.filesBtn.setAttribute("aria-expanded", String(shown));
    this.filesBtn.title = shown ? "Hide files" : "Show files";
  }

  /** Apply this.size to the page: the height, and CSS variables that the
   *  stylesheet uses for the explorer's width and the console's height. */
  #applySizes() {
    const s = this.size;
    s.consoleH = Math.min(s.consoleH, Math.max(0, s.height - 110)); // leave room for the editor
    this.root.style.height = `${s.height}px`;
    this.root.style.setProperty("--qcs-tree-w", `${s.treeW}px`);
    this.root.style.setProperty("--qcs-console-h", `${s.consoleH}px`);
    this.root.classList.toggle("qcs-tree-collapsed", s.treeW === 0);
    this.root.classList.toggle("qcs-console-collapsed", s.consoleH === 0);
    this.#updateFilesButton();
  }

  /** Update every draggable edge after the sizes changed in code. */
  #refreshSashes() {
    for (const s of Object.values(this.sashes)) s.refresh();
  }

  /** Save the reader's edits and the layout (if the author allows it). */
  #save() {
    if (!this.cfg.persist) return;
    const edits = {};
    for (const f of this.files.values()) if (isDirty(f)) edits[f.path] = f.content;
    saveState(this.storageKey, {
      hash: this.defaultsHash,
      edits,
      ui: {
        ...this.size,
        // while a sticky layout fixes the height, save the reader's own height
        ...(this.freeHeight != null ? { height: this.freeHeight } : {}),
        tabs: this.tabs,
        active: this.active,
        runModes: this.runModes,
        ...(this.tour ? { tour: this.tour.saved } : {}),
      },
    });
  }

  // ---------------------------------------------------------------------------
  // tabs & files
  // ---------------------------------------------------------------------------
  /** File `f`'s editor state, created the first time it's needed. */
  #stateFor(f) {
    f.state ??= createFileState({
      doc: f.content,
      lang: f.lang,
      readonly: f.readonly || this.locked,
      extra: notesExtension({
        notes: this.notesByPath.get(f.path) || [],
        lang: f.lang,
        render: (n) => this.noteNode(n),
        renderInline: (n) => this.noteInline(n),
        onBadge: (n) => this.footnotes?.jump(n),
        onBadgeHover: (n, elm) => this.footnotes?.attachPreview(n, elm),
      }),
      // after every edit: keep the text, update the "edited" dots, save soon
      onChange: (text) => {
        f.content = text;
        this.tree.setDirty(f.path, isDirty(f));
        this.tabsEl.querySelector(`[data-path="${CSS.escape(f.path)}"]`)?.classList.toggle("is-dirty", isDirty(f));
        this.saveSoon();
      },
      onRun: () => this.run(),
    });
    return f.state;
  }

  /** Open (or switch to) a file in the editor. */
  open(path) {
    const f = this.#visibleFile(path);
    if (!f) return;
    // Keep the outgoing file's state (undo history, selection).
    if (this.active && this.files.get(this.active)) this.files.get(this.active).state = this.view.state;
    if (!this.tabs.includes(path)) this.tabs.push(path);
    this.active = path;
    this.root.dataset.lang = f.lang; // language colour: border, line numbers, logo
    this.view.setState(this.#stateFor(f));
    this.emptyEl.hidden = true;
    this.view.dom.hidden = false;
    this.tree.setActive(path);
    if (this.root.classList.contains("qcs-tree-open")) this.toggleFiles(false);
    this.#renderTabs();
    this.#updateActions();
    this.saveSoon();
  }

  /**
   * Can tabs be closed? Only if a closed file can be opened again: there's an
   * explorer and more than one file. Otherwise closing a tab would leave the
   * reader with nothing to open until they reload the page.
   */
  get tabsClosable() {
    return this.hasTree && this.multiFile;
  }

  /** Close the tab of `path`, and open the tab next to it if it was the open one. */
  close(path) {
    if (!this.tabsClosable) return;
    const i = this.tabs.indexOf(path);
    if (i < 0) return;
    if (path === this.active) this.files.get(path).state = this.view.state;
    this.tabs.splice(i, 1); // remove it from the list
    if (path === this.active) {
      const next = this.tabs[Math.min(i, this.tabs.length - 1)];
      this.active = null;
      if (next) this.open(next);
      else {
        // no tabs left: show "Select a file from the explorer."
        this.view.dom.hidden = true;
        this.emptyEl.hidden = false;
        this.tree.setActive(null);
      }
    }
    this.#renderTabs();
    this.#updateActions();
    this.saveSoon();
  }

  /** Redraw the tab bar from this.tabs. */
  #renderTabs() {
    this.tabsEl.textContent = "";
    for (const path of this.tabs) {
      const f = this.files.get(path);
      const isActive = path === this.active;
      // Only the active tab can be reached with Tab; arrows move between tabs.
      const tab = el("div", "qcs-tab", {
        role: "tab",
        tabIndex: isActive ? 0 : -1,
        "data-path": path,
        title: path + (f.readonly ? " (read-only)" : ""),
        "aria-selected": String(isActive),
      });
      tab.classList.toggle("is-active", isActive);
      tab.classList.toggle("is-dirty", isDirty(f));
      tab.innerHTML = `${fileBadge(f.path, f.lang)}<span class="qcs-tab-label"></span>${
        f.readonly ? `<span class="qcs-ro-icon">${icons.lock}</span>` : ""
      }<span class="qcs-dirty-dot" aria-hidden="true"></span>${
        this.tabsClosable
          ? `<button type="button" class="qcs-tab-close" tabindex="-1" aria-label="Close ${path}">${icons.close}</button>`
          : ""
      }`;
      tab.querySelector(".qcs-tab-label").textContent = path.split("/").pop();
      tab.addEventListener("click", (e) => {
        if (e.target.closest(".qcs-tab-close")) this.close(path);
        else this.open(path);
      });
      tab.addEventListener("auxclick", (e) => e.button === 1 && this.close(path)); // middle click
      tab.addEventListener("keydown", (e) => {
        const i = this.tabs.indexOf(path);
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          // the next/previous tab, wrapping around at the ends
          const next = this.tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + this.tabs.length) % this.tabs.length];
          this.open(next);
          this.tabsEl.querySelector(`[data-path="${CSS.escape(next)}"]`)?.focus();
          e.preventDefault();
        } else if (e.key === "Delete") {
          this.close(path);
        }
      });
      this.tabsEl.appendChild(tab);
    }
    this.#revealActiveTab();
  }

  /** Scroll the tab strip (only the strip) so the active tab is in view.
   *  scrollIntoView() would also scroll the page: every workspace opens a
   *  tab while the page loads, and the page jumped to the last one. */
  #revealActiveTab() {
    const tab = this.tabsEl.querySelector(".is-active");
    if (!tab) return;
    const t = tab.getBoundingClientRect();
    const strip = this.tabsEl.getBoundingClientRect();
    if (t.left < strip.left) this.tabsEl.scrollLeft -= strip.left - t.left;
    else if (t.right > strip.right) this.tabsEl.scrollLeft += t.right - strip.right;
  }

  /** Update the Run button, the run options button and the Read-only badge
   *  for the open file and the workspace's state (running, locked). */
  #updateActions() {
    const f = this.active && this.files.get(this.active);
    const runnable = !!(f && RUNNABLE.has(f.lang) && this.cfg.runnable);
    this.runBtn.disabled = !runnable || this.running || this.locked;
    this.runBtn.title = this.locked
      ? "Finish or skip the walkthrough to run the code"
      : runnable
      ? `Run: ${commandFor(f, this.runModeFor(f.path))} (Ctrl/Cmd+Enter)`
      : f
      ? `${f.path} can't be run`
      : "No file open";
    const options = runnable && f.lang === "python"; // the ▾ menu is for Python only
    this.runMoreBtn.hidden = !options;
    this.runMoreBtn.disabled = !options || this.running || this.locked;
    this.runBtn.classList.toggle("has-options", options);
    if (!options) this.#closeRunMenu();
    this.roBadge.hidden = !(f && (f.readonly || this.locked));
    if (!this.cfg.readonly) this.resetFilesBtn.hidden = this.locked;
  }

  /** The run mode for a file: "module" only for Python files that support it. */
  runModeFor(path) {
    const f = this.files.get(path);
    return f && canRunAsModule(f) && this.runModes[path] === "module" ? "module" : "file";
  }

  // ----- the Run options menu (Python: run file / run as module) -------------
  /** Connect the ▾ button and its menu: mouse, keyboard, and closing it on a
   *  click elsewhere. */
  #setupRunMenu() {
    const btn = this.runMoreBtn;
    const menu = this.runMenu;
    btn.addEventListener("click", () => (menu.hidden ? this.#openRunMenu() : this.#closeRunMenu()));
    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        this.#openRunMenu();
      }
    });
    // Picking an item: remember it as this file's mode, then run.
    menu.addEventListener("click", (e) => {
      const item = e.target.closest(".qcs-run-menu-item");
      if (!item || item.disabled) return;
      const path = this.active;
      this.runModes[path] = item.dataset.mode;
      this.#closeRunMenu(true);
      this.#updateActions();
      this.#save();
      this.run(path);
    });
    // Up/Down (wrapping), Home/End move between items; Escape and Tab close.
    menu.addEventListener("keydown", (e) => {
      const list = [...menu.querySelectorAll(".qcs-run-menu-item:not(:disabled)")];
      const i = list.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        list[e.key === "Home" ? 0 : list.length - 1]?.focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.#closeRunMenu(true);
      } else if (e.key === "Tab") {
        this.#closeRunMenu();
      }
    });
    this.#onOutside = (e) => {
      if (!menu.contains(e.target) && !btn.contains(e.target)) this.#closeRunMenu();
    };
  }

  // A press anywhere outside the open menu closes it (set up in #setupRunMenu).
  #onOutside = () => {};

  /** Open the run options menu under the ▾ button, showing each mode's command. */
  #openRunMenu() {
    const f = this.active && this.files.get(this.active);
    if (!f || f.lang !== "python" || this.runMoreBtn.disabled) return;
    const mode = this.runModeFor(f.path);
    for (const item of this.runMenu.querySelectorAll(".qcs-run-menu-item")) {
      const m = item.dataset.mode;
      item.querySelector(".qcs-run-menu-cmd").textContent = commandFor(f, m);
      item.disabled = m === "module" && !canRunAsModule(f);
      item.title = item.disabled ? "A package's __init__.py can't be run as a module (python -m runs __main__.py)" : "";
      item.setAttribute("aria-checked", String(m === mode));
    }
    // Position under the ▾ button, right-aligned, inside the workspace.
    const rootBox = this.root.getBoundingClientRect();
    const box = this.runMoreBtn.getBoundingClientRect();
    this.runMenu.style.top = `${box.bottom - rootBox.top + 4}px`;
    this.runMenu.style.right = `${rootBox.right - box.right}px`;
    this.runMenu.hidden = false;
    this.runMoreBtn.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", this.#onOutside, true);
    // focus the checked item (or else the first one that can be picked)
    (this.runMenu.querySelector('[aria-checked="true"]:not(:disabled)') || this.runMenu.querySelector(".qcs-run-menu-item:not(:disabled)"))?.focus();
  }

  /** Close the run options menu. `refocus`: put focus back on the ▾ button. */
  #closeRunMenu(refocus = false) {
    if (!this.runMenu || this.runMenu.hidden) return;
    this.runMenu.hidden = true;
    this.runMoreBtn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", this.#onOutside, true);
    if (refocus) this.runMoreBtn.focus();
  }

  // ---------------------------------------------------------------------------
  // running code
  // ---------------------------------------------------------------------------
  /** The hidden setup code for `lang` ("r" | "python"), all blocks joined. */
  #setupFor(lang) {
    return this.cfg.setup
      .filter((s) => (s.lang === "py" ? "python" : s.lang) === lang)
      .map((s) => s.code)
      .join("\n\n");
  }

  /**
   * Run the active file (or `path`) with the current contents of every file.
   * `mode` ("file" | "module", Python only) defaults to the file's chosen
   * mode. `force` lets the walkthrough's run steps run while files are locked.
   * `async`: it returns a promise, and `await` waits for the run to finish.
   */
  async run(path = this.active, mode = path && this.runModeFor(path), { force = false } = {}) {
    const f = path && this.files.get(path);
    if (!f || !RUNNABLE.has(f.lang) || !this.cfg.runnable || this.running) return;
    if (this.locked && !force) return;
    if (!(mode === "module" && canRunAsModule(f))) mode = "file";
    const runtime = getRuntime(f.lang);
    this.running = true;
    this.root.classList.add("qcs-running");
    this.#updateActions();
    this.showConsole();
    const out = this.console;
    out.ensureNewline();
    // The command this run is equivalent to, as typed in a terminal at the workspace root.
    out.write("cmd", `$ ${commandFor(f, mode)}\n`);
    out.status("Queued…"); // runs wait for each other (see runtimes/queue.js)
    const t0 = performance.now();
    try {
      const { ok } = await runtime.run(
        {
          id: this.wsId,
          files: this.fileList.map((x) => ({ path: x.path, content: x.content })),
          entry: f.path,
          mode,
          setup: this.#setupFor(f.lang),
          persistent: this.cfg.session === "persistent",
          packages: this.cfg.packages[f.lang],
          plotWidth: out.out.clientWidth - 32,
        },
        {
          onOutput: (stream, text) => out.write(stream, text),
          onImage: (bmp) => out.image(bmp),
          onStatus: (s) => out.status(s),
        }
      );
      out.ensureNewline();
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      out.status(ok ? `Finished in ${secs}s` : `Failed after ${secs}s`);
      // Tell the page a run ended (a `qcs-run` event, which bubbles up the page).
      this.dispatchEvent(new CustomEvent("qcs-run", { detail: { path: f.path, mode, command: commandFor(f, mode), ok }, bubbles: true }));
    } catch (err) {
      out.ensureNewline();
      out.write("error", `Could not run ${f.path}: ${err?.message || err}\n`);
      out.status("Error");
      console.error(err);
    } finally {
      // runs whether the try part worked or not
      this.running = false;
      this.root.classList.remove("qcs-running");
      this.#updateActions();
    }
  }

  /** Put every edited file back to the author's text (after asking, unless
   *  `confirm` is false) and forget the saved edits. */
  resetFiles({ confirm = true } = {}) {
    const edited = this.fileList.filter(isDirty);
    if (!edited.length) return;
    if (confirm && !window.confirm(`Reset ${edited.length} edited file(s) to the original content?`)) return;
    for (const f of edited) {
      f.content = f.default;
      f.state = null; // a new editor state (and undo history) next time
      this.tree.setDirty(f.path, false);
    }
    if (edited.some((f) => f.path === this.active)) this.view.setState(this.#stateFor(this.files.get(this.active)));
    this.#renderTabs();
    clearState(this.storageKey);
    this.#save();
  }

  /**
   * Fix the workspace's height to `px` (the sticky side-by-side layout), or
   * pass null to go back to the reader's own height. While fixed, the bottom
   * resize handle is hidden; the console's handle still works.
   */
  fitHeight(px) {
    if (px == null) {
      if (this.freeHeight == null) return;
      this.size.height = this.freeHeight;
      this.freeHeight = null;
      this.bottomSash.hidden = false;
    } else {
      if (this.freeHeight == null) this.freeHeight = this.size.height;
      if (this.size.height === px) return;
      // keep the console's share of the height
      const share = this.size.consoleH / Math.max(1, this.size.height);
      this.size.height = px;
      if (this.size.consoleH > 0) this.size.consoleH = Math.round(px * share);
      this.bottomSash.hidden = true;
    }
    this.#applySizes();
    this.#refreshSashes();
  }

  /** Have any files been edited? */
  hasEdits() {
    return this.fileList.some(isDirty);
  }

  /** Open the console if it's collapsed (runs and walkthrough console steps). */
  showConsole() {
    if (this.size.consoleH === 0 && !this.consolePane.hidden) {
      this.size.consoleH = Math.round(this.size.height * CONSOLE_SHARE);
      this.#applySizes();
      this.sashes.console.refresh();
    }
  }

  /**
   * Lock (walkthrough running) or unlock every file and the Run button.
   * Unlocking restores each file's own read-only setting.
   */
  setLocked(locked) {
    this.locked = locked;
    this.root.classList.toggle("qcs-locked", locked);
    for (const f of this.files.values()) {
      const effects = lockCompartment.reconfigure(lockExtensions(f.readonly || locked));
      if (f.path === this.active) this.view.dispatch({ effects });
      else if (f.state) f.state = f.state.update({ effects }).state;
    }
    this.#updateActions();
  }

  /** A fresh copy of note n's rendered body, without its number. */
  noteNode(n) {
    const src = this.noteSource?.querySelector(`.qcs-note[data-qcs-note="${n}"]`);
    const out = el("div", "qcs-note-body");
    if (!src) return out;
    const clone = src.cloneNode(true); // true: copy everything inside it too
    clone.querySelector(".qcs-note-num")?.remove();
    // drop the space that followed the number (nodeType 3 is a text node)
    const p = clone.firstElementChild;
    if (p?.firstChild?.nodeType === 3) p.firstChild.textContent = p.firstChild.textContent.replace(/^\s+/, "");
    out.append(...clone.childNodes);
    return out;
  }

  /** Note n as inline content: a single paragraph's content (links, code
   *  keep working), or else its plain text. */
  noteInline(n) {
    const body = this.noteNode(n);
    const kids = [...body.children];
    const span = el("span", "qcs-note-inline");
    if (kids.length === 1 && kids[0].tagName === "P") span.append(...kids[0].childNodes);
    else span.textContent = body.textContent.trim();
    return span;
  }

  /** Forget this workspace's variables in every language it uses
   *  (the "Reset environment" button of session="persistent" workspaces). */
  async resetEnvironment() {
    const langs = new Set(this.fileList.map((f) => f.lang).filter((l) => RUNNABLE.has(l)));
    for (const l of langs) await getRuntime(l).resetSession(this.wsId);
    this.console.write("info", "Environment reset.\n");
  }
}

/** Register `<quarto-codespace>` with the browser (once). */
export function defineQuartoCodespace() {
  if (!customElements.get("quarto-codespace")) customElements.define("quarto-codespace", QuartoCodespace);
}
