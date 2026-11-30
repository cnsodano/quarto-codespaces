/**
 * Side-by-side layout (a workspace in one column, prose in the other), and the
 * widen button that switches a workspace between the text column and the
 * page width.
 *
 * ```markdown
 * :::: {.qcs-columns editor="left|right" sticky="true" split="50%" wide="true"}
 * ::: {.codespace} ... :::
 * prose ...
 * ::::
 * ```
 *
 * The filter wraps the parts in .qcs-col-editor / .qcs-col-prose and adds
 * Quarto's `column-page` class, so the page grid makes room when the layout is
 * widened. Here we add the divider (drag or arrow keys), the widen button, and
 * sticky sizing: with sticky="true" the editor column stays in view and the
 * workspace is sized to the viewport while the prose scrolls past it.
 *
 * @module
 */
import { makeSplitter } from "./splitter.js";
import { loadState, saveState } from "./storage.js";
import { icons } from "./icons.js";
import { el } from "./dom.js";

// Narrower than this: one column, not sticky. The site's text column is
// ~800px on desktop, so the normal-width layout stays side by side there.
const STACK_PX = 760;

/** True the first time it's called for `elm`, false after that (a data-
 *  attribute marks it), so each layout is set up only once. */
function firstTime(elm) {
  if (elm.dataset.cwInit) return false;
  elm.dataset.cwInit = "1";
  return true;
}

/** The ⤢ / ⤡ button, at the left of the tab bar's actions (before Read-only / Run). */
function makeWidenButton(ws, onClick) {
  const btn = el("button", "qcs-icon-btn qcs-widen", { type: "button" });
  btn.addEventListener("click", onClick);
  ws.root.querySelector(".qcs-actions")?.prepend(btn);
  return btn;
}

/** Set the button's icon and tooltip for the current state (`wide`). `reason`
 *  replaces the tooltip, e.g. to say why the button is disabled. */
function labelWidenButton(btn, wide, reason) {
  btn.innerHTML = wide ? icons.shrink : icons.expand;
  btn.title = reason || (wide ? "Back to the normal text width" : "Widen to the page width");
  btn.setAttribute("aria-label", btn.title);
  btn.setAttribute("aria-pressed", String(wide));
}

/**
 * A standalone workspace: the filter wraps it in `.qcs-wrap`. The button
 * switches it between the text column (default; `wide="true"` starts wide) and
 * the page width, and the choice is remembered.
 *
 * Quarto's page grid only exists on sections that hold a `column-*` element.
 * The wrapper deliberately has none (quarto.js collapses the table of contents
 * next to any such element, even at text width), so the grid is set up here
 * instead: the wrapper's sections get `page-columns page-full`, which is what
 * Quarto would add. On a page without Quarto's grid (no `.page-columns`
 * ancestor) there's nothing to widen into, so there's no button.
 */
export function setupWiden(wrap, ws) {
  if (!firstTime(wrap)) return;
  const main = wrap.closest(".page-columns");
  if (!main) return;
  for (let el = wrap.parentElement; el && el !== main; el = el.parentElement) {
    if (!el.classList.contains("page-columns")) el.classList.add("page-columns", "page-full");
  }
  if (getComputedStyle(wrap.parentElement).display !== "grid") return;

  const key = `wide:${location.pathname}#${ws.wsId}`;
  // the reader's saved choice, or else the author's wide="true|false"
  let wide = loadState(key)?.wide ?? wrap.dataset.wide === "true";
  // show the current choice
  const apply = () => {
    wrap.classList.toggle("qcs-wide", wide);
    labelWidenButton(btn, wide);
    marginToc.update();
  };
  const btn = makeWidenButton(ws, () => {
    wide = !wide;
    apply();
    saveState(key, { wide });
  });
  marginToc.watch(wrap);
  apply();
}

/**
 * Quarto doesn't know about a widened workspace (no `column-*` class), so
 * its table of contents in the right margin would sit on top of it. While any
 * widened workspace is on screen, fade the margin sidebar out (Quarto does the
 * same for its own wide elements).
 */
const marginToc = (() => {
  // (A function that runs once and returns the object below; the variables
  // here stay private to it.)
  const visible = new Set(); // the wrappers on screen now
  const wraps = new Set(); // the wrappers being watched
  const io =
    "IntersectionObserver" in window
      ? new IntersectionObserver((entries) => {
          for (const e of entries) e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
          update();
        })
      : null;
  /** Hide the margin's table of contents while a widened workspace is on screen. */
  function update() {
    const hide = [...visible].some((w) => w.classList.contains("qcs-wide"));
    document.body.classList.toggle("qcs-wide-in-view", hide);
  }
  return {
    /** Start watching a workspace wrapper (once). */
    watch(wrap) {
      if (wraps.has(wrap)) return;
      wraps.add(wrap);
      io?.observe(wrap);
    },
    update,
  };
})();

/**
 * Set up a `.qcs-columns` layout around workspace `ws`: the divider between
 * the columns, the widen button, sticky sizing and stacking on narrow
 * screens. `cols` is the layout's element.
 */
export function setupColumns(cols, ws) {
  if (!firstTime(cols)) return;
  const editorCol = cols.querySelector(":scope > .qcs-col-editor");
  const proseCol = cols.querySelector(":scope > .qcs-col-prose");
  if (!editorCol || !proseCol) return;

  const right = cols.dataset.editor === "right";
  const sticky = cols.dataset.sticky !== "false";
  cols.classList.add("qcs-cols-ready", right ? "qcs-editor-right" : "qcs-editor-left");
  cols.classList.toggle("qcs-sticky", sticky);

  const key = `cols:${location.pathname}#${ws.wsId}`;
  const saved = loadState(key) || {};
  let wide = saved.wide ?? cols.dataset.wide === "true";
  // Editor column width as a fraction of the layout (the divider position).
  const initial = parseFloat(cols.dataset.split) / 100;
  let frac = saved.frac ?? (initial > 0.15 && initial < 0.85 ? initial : 0.5);

  const sash = el("div", "qcs-col-sash");
  editorCol.after(sash);

  // `wide` is the reader's choice; fit() decides what's shown (see there).
  // apply: put the divider where `frac` says, then fit.
  const apply = () => {
    cols.style.setProperty("--qcs-col-editor", `${(frac * 100).toFixed(2)}%`);
    fit();
  };
  // save the reader's choices
  const persist = () => saveState(key, { wide, frac });

  // ----- widen button (in the workspace's tab bar) ------------------------------
  const widenBtn = makeWidenButton(ws, () => {
    wide = !wide;
    apply();
    persist();
  });

  // ----- divider -------------------------------------------------------------------
  // the width the two columns share
  const total = () => cols.clientWidth - sash.offsetWidth;
  const splitter = makeSplitter(sash, {
    axis: "x",
    label: "Resize editor and text columns",
    invert: right,
    get: () => Math.round(frac * total()),
    set: (px) => {
      frac = Math.min(0.8, Math.max(0.2, px / Math.max(1, total())));
      apply();
    },
    min: () => Math.round(total() * 0.2),
    max: () => Math.round(total() * 0.8),
    onEnd: persist,
  });

  // ----- sticky sizing and stacking ------------------------------------------------
  /** How far from the top of the window the sticky workspace sits: below a
   *  fixed or sticky navbar that's on screen, plus a 12px gap. */
  function stickyTop() {
    const h = document.querySelector("#quarto-header, header.headroom, .navbar.fixed-top");
    const pos = h && getComputedStyle(h).position;
    if (pos !== "fixed" && pos !== "sticky") return 12;
    const r = h.getBoundingClientRect();
    return (r.bottom > 0 ? Math.round(r.height) : 0) + 12;
  }
  // What's shown, from the reader's choice and the room there is:
  //   - text width, if chosen and two columns fit in the text column;
  //   - otherwise page width: the text column is too narrow on many laptops
  //     (~700px at a 1100px window), and choosing text width there used to
  //     stack the columns and hide this button, with no way back;
  //   - stacked, only when even the page width is too narrow.
  // The choice itself is kept, so text width comes back on a wider window.
  function fit() {
    // the layout's width at text width (false) or page width (true)
    const width = (w) => (cols.classList.toggle("qcs-wide", w), cols.clientWidth);
    const textW = width(false);
    const pageW = width(true);
    const textFits = textW >= STACK_PX;
    const showWide = wide || !textFits;
    cols.classList.toggle("qcs-wide", showWide);
    const shownW = showWide ? pageW : textW;
    const stacked = shownW > 0 && shownW < STACK_PX;
    cols.classList.toggle("qcs-stacked", stacked);
    sash.hidden = stacked;
    // The button: hidden when there's nothing to switch (stacked, or no page
    // grid to widen into); disabled, and saying why, when text width can't fit.
    widenBtn.hidden = stacked || pageW - textW < 40;
    labelWidenButton(widenBtn, showWide, !textFits && "Using the page width: the text column is too narrow for two columns in this window");
    widenBtn.disabled = !textFits;
    if (sticky && !stacked) {
      const top = stickyTop();
      cols.style.setProperty("--qcs-sticky-top", `${top}px`);
      ws.fitHeight(Math.max(320, window.innerHeight - top - 16));
    } else {
      ws.fitHeight(null);
    }
    splitter.refresh();
  }
  window.addEventListener("resize", fit, { passive: true });
  // Quarto's navbar hides on scroll down and comes back on scroll up
  // (headroom), sliding in/out over ~200ms. Follow it: the editor sits just
  // below it, or at the top. Check on the next frame and after the slide.
  const followNavbar = () => {
    if (!sticky) return;
    const top = `${stickyTop()}px`;
    if (cols.style.getPropertyValue("--qcs-sticky-top") !== top) fit();
  };
  // At most one check per frame while scrolling (`ticking`), plus one 350ms
  // after scrolling stops (`settle`).
  let ticking = false;
  let settle;
  window.addEventListener(
    "scroll",
    () => {
      clearTimeout(settle);
      settle = setTimeout(followNavbar, 350);
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        followNavbar();
      });
    },
    { passive: true }
  );
  if ("ResizeObserver" in window) new ResizeObserver(fit).observe(cols);
  apply();
}
