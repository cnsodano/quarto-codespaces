/**
 * "footnote" style notes: a numbered badge in the editor's gutter, and the
 * note's text in a numbered list directly under the workspace (not at the end
 * of the page). Hovering a badge previews the note in Quarto's own tippy.js
 * popover (the same look as the site's footnotes) when the page has it.
 * Clicking a badge jumps to the note, and the note's "↩" button jumps back.
 *
 * @module
 */
import { EditorView } from "@codemirror/view";
import { setFlash, notePositions } from "./notes.js";
import { el } from "./dom.js";

/** One workspace's footnote list and its links to and from the gutter badges. */
export class Footnotes {
  /**
   * Build the list of notes. The workspace puts `this.el` under itself.
   * @param {import("./workspace.js").QuartoCodespace} ws  the workspace
   * @param {Array} notes  its footnote-style notes
   */
  constructor(ws, notes) {
    this.ws = ws;
    this.items = new Map(); // note number -> { li, note }
    const ol = el("ol");
    for (const note of notes) {
      const line = note.lines?.[0];
      // explorer notes (tree-notes.js) point back at the explorer
      const label = note.kind === "explorer" ? "Back to the explorer" : `Back to ${note.path}, line ${line}`;
      const text = note.kind === "explorer" ? "↩ Explorer" : `↩ ${note.path.split("/").pop()}:${line}`;
      const back = el("button", "qcs-fn-back", { type: "button", textContent: text, title: label, "aria-label": label });
      back.addEventListener("click", () => this.back(note));
      const body = ws.noteNode(note.n);
      body.appendChild(back);
      // li.value: the number the list shows for this item
      const li = ol.appendChild(el("li", "", { value: note.n, id: `qcs-fn-${ws.wsId}-${note.n}`, "data-note": String(note.n) }, body));
      this.items.set(note.n, { li, note });
    }
    this.el = el("div", "qcs-footnotes qcs-theme", { role: "doc-endnotes" }, ol);
  }

  /** Mark the note of the current walkthrough step (null clears it). */
  activate(n) {
    for (const [k, { li }] of this.items) li.classList.toggle("is-active", k === n);
    if (n != null) this.#flash(this.items.get(n)?.li);
  }

  /** A gutter badge was clicked: scroll to the note and flash it. */
  jump(n) {
    const it = this.items.get(n);
    if (!it) return;
    it.li.scrollIntoView({ behavior: "smooth", block: "nearest" });
    this.#flash(it.li);
    it.li.querySelector(".qcs-fn-back")?.focus({ preventScroll: true });
  }

  /** A note's "↩" was clicked: open its file, scroll to its line and flash it
   *  (explorer notes: show the explorer and flash the note's rows). */
  back(note) {
    const ws = this.ws;
    if (note.kind === "explorer") {
      ws.showFiles();
      ws.root.scrollIntoView({ behavior: "smooth", block: "nearest" });
      ws.treeNotes?.flash(note.n);
      return;
    }
    ws.open(note.path);
    const pos = notePositions(ws.view, note.n) || [0];
    ws.root.scrollIntoView({ behavior: "smooth", block: "nearest" });
    ws.view.dispatch({ effects: [setFlash.of(note.n), EditorView.scrollIntoView(pos[0], { y: "center" })] });
    clearTimeout(this.flashTimer);
    // stop the flash after 1.8s, if the reader is still on that file
    this.flashTimer = setTimeout(() => {
      if (ws.active === note.path) ws.view.dispatch({ effects: setFlash.of(null) });
    }, 1800);
  }

  /** Give gutter badge `elm` a hover preview of note `n`: Quarto's tippy.js
   *  popover if the page has it, otherwise a plain tooltip. */
  attachPreview(n, elm) {
    const tippy = window.tippy;
    if (typeof tippy === "function") {
      tippy(elm, {
        content: () => this.ws.noteNode(n),
        allowHTML: true,
        maxWidth: 500,
        delay: 100,
        arrow: false,
        interactive: true,
        interactiveBorder: 10,
        theme: "quarto",
        placement: "bottom-start",
        appendTo: () => document.body,
      });
    } else {
      elm.title = this.ws.noteNode(n).textContent.trim();
    }
  }

  /** Play the CSS flash animation on `elm` (again, if it was already playing). */
  #flash(elm) {
    if (!elm) return;
    elm.classList.remove("qcs-fn-flash");
    void elm.offsetWidth; // reading the layout makes the browser restart the animation
    elm.classList.add("qcs-fn-flash");
  }
}
