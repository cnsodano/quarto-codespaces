/**
 * A draggable handle between two panels (VS Code calls it a "sash"). It can be
 * dragged with the mouse or pointer, moved with the arrow keys, and
 * double-clicked (or Enter/Space) to collapse or restore its panel.
 *
 * @module
 */

/** `v` itself, or its result if it's a function (min/max may be either). */
const val = (v) => (typeof v === "function" ? v() : v);

/**
 * Turn the element `handle` into a splitter. Returns `{ toggle, refresh }`.
 *
 * @example
 * ```js
 * makeSplitter(handle, {
 *   axis: "x" | "y",          // x = drag left/right, y = drag up/down
 *   get: () => number,        // the current size (px) of the panel it resizes
 *   set: (px) => void,        // apply a new size
 *   min, max: number | () => number,
 *   invert: boolean,          // true when dragging *towards* the panel grows it
 *                             // (e.g. a console below the handle)
 *   collapsible: boolean,     // double-click / Enter collapses to 0 and back
 *   onEnd: () => void,        // called after a change ends (to save the layout)
 *   label: string,            // read out by screen readers
 * })
 * ```
 */
export function makeSplitter(handle, opts) {
  // Destructuring: copy these options into variables, with defaults.
  const { axis, get, set, invert = false, collapsible = false, onEnd = () => {} } = opts;
  // the current limits (`??`: use 0 if opts.min is null or undefined)
  const min = () => val(opts.min ?? 0);
  const max = () => val(opts.max ?? Infinity);
  const sign = invert ? -1 : 1;
  let restoreSize = null; // the size to go back to after a collapse

  // ARIA attributes: screen readers announce it as a movable separator.
  handle.setAttribute("role", "separator");
  handle.setAttribute("tabindex", "0");
  handle.setAttribute("aria-orientation", axis === "x" ? "vertical" : "horizontal");
  if (opts.label) handle.setAttribute("aria-label", opts.label);

  /** Keep a size within min..max. A collapsible panel dragged below half its
   *  minimum snaps shut (0). */
  const clamp = (px) => {
    const lo = min();
    if (collapsible && px < lo / 2) return 0;
    return Math.round(Math.min(Math.max(px, lo), max()));
  };

  /** Show `size` on the handle: its ARIA value, and a class when collapsed. */
  const show = (size) => {
    handle.setAttribute("aria-valuenow", String(size));
    handle.classList.toggle("is-collapsed", size === 0);
  };

  /** Resize the panel to `px` (clamped). */
  const apply = (px) => {
    const size = clamp(px);
    set(size);
    show(size);
  };

  // ----- dragging with a mouse, pen or finger -----------------------------------
  handle.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return; // left button only
    ev.preventDefault();
    // Pointer capture: keep receiving move events even when the pointer
    // leaves the thin handle.
    handle.setPointerCapture(ev.pointerId);
    const start = axis === "x" ? ev.clientX : ev.clientY;
    const startSize = get();
    handle.classList.add("is-dragging");
    document.documentElement.classList.add(axis === "x" ? "qcs-dragging-x" : "qcs-dragging-y");
    // Aborting this controller removes all three listeners added with its signal.
    const listeners = new AbortController();
    // while dragging: the new size is the start size plus how far the pointer moved
    const move = (e) => apply(startSize + ((axis === "x" ? e.clientX : e.clientY) - start) * sign);
    // drag ended: stop listening, tidy up, save
    const up = (e) => {
      handle.releasePointerCapture(e.pointerId);
      listeners.abort();
      handle.classList.remove("is-dragging");
      document.documentElement.classList.remove("qcs-dragging-x", "qcs-dragging-y");
      onEnd();
    };
    handle.addEventListener("pointermove", move, { signal: listeners.signal });
    handle.addEventListener("pointerup", up, { signal: listeners.signal });
    handle.addEventListener("pointercancel", up, { signal: listeners.signal });
  });

  // ----- collapse / restore -------------------------------------------------------
  /** Collapse the panel to 0, or restore it to its size before the collapse. */
  const toggle = () => {
    if (!collapsible) return;
    const cur = get();
    if (cur > 0) {
      restoreSize = cur;
      apply(0);
    } else {
      apply(restoreSize || Math.max(min(), 160));
    }
    onEnd();
  };
  handle.addEventListener("dblclick", toggle);

  // ----- keyboard: arrows move the handle 16px (64px with Shift) -----------------
  handle.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      toggle();
      return;
    }
    const grow = axis === "x" ? "ArrowRight" : "ArrowDown";
    const shrink = axis === "x" ? "ArrowLeft" : "ArrowUp";
    const dir = ev.key === grow ? 1 : ev.key === shrink ? -1 : 0;
    if (!dir) return; // some other key: leave it alone
    ev.preventDefault();
    apply(get() + dir * (ev.shiftKey ? 64 : 16) * sign);
    onEnd();
  });

  return {
    toggle,
    /** Update the handle after the panel was resized by other code. */
    refresh: () => show(get()),
  };
}
