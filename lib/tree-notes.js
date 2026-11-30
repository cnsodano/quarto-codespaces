/**
 * Notes on the file explorer: `[]{.explorer}` (the whole pane) and
 * `[]{filenames="a.py,utils/b.py"}` (those files' rows). The editor's notes
 * (notes.js) are drawn by CodeMirror. The tree is plain DOM, so these are
 * redrawn from scratch whenever something changes. They reuse the editor's
 * look:
 *   - row tints like highlighted lines (`qcs-step-row`, `qcs-pinned-row`);
 *   - pinned popovers: the same card, as a list item under the note's last
 *     row (at the end of the tree for the whole pane), with the × that
 *     collapses it to a badge;
 *   - badges (footnotes, collapsed cards) at the end of the note's first row,
 *     or on the Explorer title bar for the whole pane.
 * Inline notes can't target the explorer (the filter stops the render).
 *
 * @module
 */
import { el } from "./dom.js";

/** One workspace's explorer notes. */
export class TreeNotes {
  /**
   * @param {import("./workspace.js").QuartoCodespace} ws  the workspace
   * @param {Array<{n:number, style:string, pinned:boolean, files:string[]}>} notes  its explorer notes
   */
  constructor(ws, notes) {
    this.ws = ws;
    this.notes = notes;
    this.ul = ws.root.querySelector(".qcs-tree");
    this.title = ws.root.querySelector(".qcs-tree-pane > .qcs-pane-title");
    this.step = null; // the note of the current walkthrough step
    this.collapsed = new Set(); // pinned popovers closed with their ×
    this.draw();
  }

  /** The note with number `n`, or undefined. */
  #note(n) {
    return this.notes.find((x) => x.n === n);
  }

  /** The rows (`.qcs-tree-row`) of note `n`'s files, top to bottom. */
  rows(n) {
    const files = new Set(this.#note(n)?.files || []);
    return [...this.ul.querySelectorAll("[data-file]")].filter((li) => files.has(li.dataset.file)).map((li) => li.firstChild);
  }

  /** Show walkthrough step `n` (null clears it): open the folders of its
   *  files and scroll the rows into view. */
  setStep(n) {
    this.step = n;
    this.draw();
    const note = this.#note(n);
    if (!note) return;
    for (const p of note.files) this.ws.tree.reveal(p);
    this.rows(n)[0]?.scrollIntoView({ block: "nearest" });
  }

  /** Briefly flash note `n`'s rows (after "back to the explorer" from a footnote). */
  flash(n) {
    for (const p of this.#note(n)?.files || []) this.ws.tree.reveal(p);
    const rows = this.#note(n)?.files.length ? this.rows(n) : [this.title];
    rows[0]?.scrollIntoView({ block: "nearest" });
    for (const r of rows) {
      r.classList.remove("qcs-flash-row");
      void r.offsetWidth; // reading the layout makes the browser restart the animation
      r.classList.add("qcs-flash-row");
    }
  }

  /** Where note `n`'s rows are, as a box in the coordinates of the tree's
   *  scrolling element (for the walkthrough popover to point at). */
  stage(n) {
    const rows = this.rows(n);
    if (!rows.length) return null;
    const top = Math.min(...rows.map((r) => r.offsetTop));
    const bottom = Math.max(...rows.map((r) => r.offsetTop + r.offsetHeight));
    return { top, height: bottom - top, left: 0, width: this.ul.parentElement.clientWidth };
  }

  /** Redraw the tints, cards and badges. */
  draw() {
    // (_tippy: a footnote badge's hover preview)
    this.ws.root.querySelectorAll(".qcs-tree-note, .qcs-tree-pane .qcs-badge").forEach((x) => (x._tippy?.destroy(), x.remove()));
    this.ul.querySelectorAll(".qcs-step-row, .qcs-pinned-row").forEach((r) => r.classList.remove("qcs-step-row", "qcs-pinned-row"));
    const badged = new Set(); // one badge per row (as in the gutter)
    for (const note of this.notes) {
      const n = note.n;
      const isStep = n === this.step;
      if (!note.pinned && !isStep) continue;
      const rows = this.rows(n);
      for (const r of rows) r.classList.add(isStep ? "qcs-step-row" : "qcs-pinned-row");
      let badge = null;
      if (note.style === "footnote") badge = "footnote";
      else if (note.style === "popover" && note.pinned && this.collapsed.has(n)) badge = "collapsed";
      else if (note.style === "popover" && note.pinned) this.#card(note, rows);
      const at = note.files.length ? rows[0] : this.title;
      if (badge && at && !badged.has(at)) {
        badged.add(at);
        at.appendChild(this.#badge(n, badge));
      }
    }
  }

  /** A pinned popover card under the last of `rows` (the end of the tree for the whole pane). */
  #card(note, rows) {
    const n = note.n;
    const close = el("button", "qcs-pin-close", {
      type: "button",
      "aria-label": `Hide note ${n}`,
      title: "Hide note (click its number to show it again)",
      textContent: "×",
    });
    close.addEventListener("click", () => (this.collapsed.add(n), this.draw()));
    const last = rows[rows.length - 1];
    const li = el("li", "qcs-tree-note", { role: "none" },
      el("div", "qcs-pin-wrap", {},
        el("div", "qcs-pin-popover", { "data-note": String(n), role: "note" }, close, el("div", "qcs-pin-body", {}, this.ws.noteNode(n)))));
    if (last) li.style.setProperty("--depth", last.style.getPropertyValue("--depth"));
    // after the row's own item, and after cards already there (they stack in number order)
    let anchor = last ? last.parentElement : this.ul.lastElementChild;
    while (anchor?.nextElementSibling?.classList.contains("qcs-tree-note")) anchor = anchor.nextElementSibling;
    if (anchor) anchor.after(li);
    else this.ul.appendChild(li);
  }

  /** A numbered badge: a footnote's number, or a collapsed pinned card. */
  #badge(n, kind) {
    const b = el("button", `qcs-badge qcs-badge-${kind}`, {
      type: "button",
      textContent: String(n),
      "data-note": String(n),
      "aria-label": kind === "footnote" ? `Note ${n}: jump to the note` : `Show note ${n}`,
    });
    // the row opens its file and the title bar closes the pane: not for badge clicks
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (kind === "collapsed") (this.collapsed.delete(n), this.draw());
      else this.ws.footnotes?.jump(n);
    });
    if (kind === "footnote") this.ws.footnotes?.attachPreview(n, b);
    return b;
  }
}
