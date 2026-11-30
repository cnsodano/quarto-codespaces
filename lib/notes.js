/**
 * Line notes inside a file's editor: line highlights, inline "comment" notes,
 * pinned popover cards and numbered badges in the gutter (the strip with the
 * line numbers). Each file with notes gets one extension from notesExtension().
 *
 * Everything here uses CodeMirror's own building blocks:
 *   - a StateField holds which notes are shown. It's part of the editor state,
 *     so a pinned note on an editable file moves with its line when the reader
 *     edits above it. StateEffects are the messages that change it;
 *   - Decoration.line adds a CSS class to a line (the highlights), and
 *     Decoration.widget inserts our own DOM into the text (inline notes);
 *   - pinned popovers are *block* widgets: a card drawn between two lines,
 *     under the line it explains. It takes up its own space, so cards on
 *     adjacent lines stack instead of covering each other or the code.
 *     (Floating tooltips were tried first: CodeMirror moves colliding ones
 *     apart, but that pushes them over other lines or outside the editor.);
 *   - gutter() draws the numbered badges.
 * The step-by-step walkthrough popover (driver.js) lives in tour.js. It uses
 * `stepStage` below to find where the highlighted lines are.
 *
 * @module
 */
import { StateField, StateEffect, RangeSetBuilder, Facet } from "@codemirror/state";
import { EditorView, Decoration, WidgetType, gutter, GutterMarker } from "@codemirror/view";
import { el } from "./dom.js";

/** Show a walkthrough step: dispatch `setStep.of(n)`, or `setStep.of(null)` to clear. */
export const setStep = StateEffect.define();
/** Collapse (true) or reopen (false) a pinned popover note: `{n, collapsed}`. */
export const setCollapsed = StateEffect.define();
/** Briefly flash a note's lines (after "back to line" from a footnote): `n`, or null. */
export const setFlash = StateEffect.define();

// How an inline note starts, so it looks like a comment in that language.
const COMMENT = { r: "#", python: "#", json: "//", markdown: "<!--" };

/** Is note item `it` on screen? Pinned notes always are; others only while
 *  they're the current walkthrough step. (`v` is the field's value.) */
const isShown = (it, v) => it.pinned || it.n === v.step;

/**
 * The CodeMirror extension that shows one file's notes.
 * @param {object} o
 * @param {Array<{n:number, style:string, pinned:boolean, lines:number[]}>} o.notes  notes in this file
 * @param {string} o.lang  the file's language
 * @param {(n:number) => Node} o.render   fresh DOM for note n's body
 * @param {(n:number) => Node} o.renderInline  note n as inline content
 * @param {(n:number, ev:Event) => void} o.onBadge  a footnote badge was clicked
 * @param {(n:number, el:HTMLElement) => void} o.onBadgeHover  attach a hover preview to a badge
 */
export function notesExtension({ notes, lang, render, renderInline, onBadge, onBadgeHover }) {
  if (!notes.length) return []; // no notes: no extension at all, so no cost

  // The field's value: { items: [{n, style, pinned, pos: [line starts], collapsed}],
  // step: the note of the current walkthrough step, flash: the note being flashed }.
  const field = StateField.define({
    /** The starting value, from the notes' line numbers. */
    create(state) {
      // the position where line `l` starts (kept within the document)
      const lineStart = (l) => state.doc.line(Math.min(Math.max(1, l), state.doc.lines)).from;
      return {
        items: notes.map((n) => ({ n: n.n, style: n.style, pinned: n.pinned, pos: n.lines.map(lineStart), collapsed: false })),
        step: null,
        flash: null,
      };
    },
    /** The next value after a transaction (an edit and/or effects). Values are
     *  never changed in place: `{...v, x}` copies v with x replaced. */
    update(value, tr) {
      let v = value;
      if (tr.docChanged) {
        // move every position through the edit, so notes follow their lines
        v = { ...v, items: v.items.map((it) => ({ ...it, pos: it.pos.map((p) => tr.changes.mapPos(p, -1)) })) };
      }
      for (const e of tr.effects) {
        if (e.is(setStep)) v = { ...v, step: e.value };
        else if (e.is(setFlash)) v = { ...v, flash: e.value };
        else if (e.is(setCollapsed))
          v = { ...v, items: v.items.map((it) => (it.n === e.value.n ? { ...it, collapsed: e.value.collapsed } : it)) };
      }
      return v;
    },
    // Line highlights, recomputed from the field's value whenever it changes.
    provide: (f) => EditorView.decorations.from(f, (v) => lineClasses(v)),
  });

  /** A CSS class on each line of every shown (or flashing) note. */
  function lineClasses(v) {
    const ranges = [];
    for (const it of v.items) {
      const shown = isShown(it, v);
      if (!shown && v.flash !== it.n) continue;
      let cls = !shown ? "" : it.n === v.step ? "qcs-step-line" : "qcs-pinned-line";
      if (v.flash === it.n) cls += " qcs-flash-line";
      for (const p of it.pos) ranges.push(Decoration.line({ class: cls.trim() }).range(p));
    }
    return Decoration.set(ranges, true); // true: sort the ranges by position first
  }

  // Inline notes and pinned cards. Widgets need line *ends*, which depend on
  // the document, so they're computed from the whole state. (CodeMirror only
  // accepts block widgets from the state, not from a view plugin.)
  const widgets = EditorView.decorations.compute([field], (state) => {
    const v = state.field(field);
    const ranges = [];
    for (const it of v.items) {
      if (!isShown(it, v)) continue;
      if (it.style === "inline") {
        const end = state.doc.lineAt(it.pos[0]).to;
        ranges.push(Decoration.widget({ widget: new InlineNote(it.n, it.n === v.step), side: 1 }).range(end));
      } else if (it.style === "popover" && it.pinned && !it.collapsed) {
        const end = state.doc.lineAt(Math.max(...it.pos)).to; // under the note's last line
        ranges.push(Decoration.widget({ widget: new PinCard(it.n), block: true, side: 1 }).range(end));
      }
    }
    return Decoration.set(ranges, true);
  });

  // A widget class tells CodeMirror how to draw (toDOM) and compare (eq)
  // widgets. If eq() says an old and a new widget are the same, the old DOM is
  // kept instead of being redrawn.

  /** A pinned popover: a card under the note's lines, with a × to collapse it. */
  class PinCard extends WidgetType {
    constructor(n) {
      super();
      this.n = n;
    }
    eq(o) {
      return o.n === this.n;
    }
    toDOM(view) {
      const n = this.n;
      const close = el("button", "qcs-pin-close", {
        type: "button",
        "aria-label": `Hide note ${n}`,
        title: "Hide note (click its number in the gutter to show it again)",
        textContent: "×",
      });
      close.addEventListener("click", () => view.dispatch({ effects: setCollapsed.of({ n, collapsed: true }) }));
      // Block widgets must not have margins (CodeMirror measures their box),
      // so the spacing is padding on a wrapper.
      return el("div", "qcs-pin-wrap", {},
        el("div", "qcs-pin-popover", { "data-note": String(n), role: "note" }, close, el("div", "qcs-pin-body", {}, render(n))));
    }
    ignoreEvent() {
      return true; // clicks in the card are ours, not the editor's
    }
  }

  /** An inline note at the end of its line, drawn like a comment ("# ..."). */
  class InlineNote extends WidgetType {
    constructor(n, active) {
      super();
      this.n = n;
      this.active = active;
    }
    eq(o) {
      return o.n === this.n && o.active === this.active;
    }
    toDOM() {
      const mark = el("span", "qcs-inline-note-mark", { textContent: (COMMENT[lang] || "#") + " " });
      return el("span", "qcs-inline-note" + (this.active ? " is-active" : ""), { "data-note": String(this.n) }, mark, renderInline(this.n));
    }
    ignoreEvent() {
      return false; // let the editor handle clicks (e.g. placing the cursor)
    }
  }

  // ----- gutter badges --------------------------------------------------------
  /** A numbered badge in the gutter: a footnote's number, or a collapsed pinned card. */
  class Badge extends GutterMarker {
    constructor(n, kind) {
      super();
      this.n = n;
      this.kind = kind; // "footnote" | "collapsed" | "spacer"
    }
    eq(o) {
      return o.n === this.n && o.kind === this.kind;
    }
    toDOM() {
      const b = el("button", `qcs-badge qcs-badge-${this.kind}`, {
        type: "button",
        textContent: String(this.n),
        "data-note": String(this.n),
        "aria-label": this.kind === "footnote" ? `Note ${this.n}: jump to the note` : `Show note ${this.n}`,
      });
      if (this.kind === "footnote") onBadgeHover(this.n, b);
      return b;
    }
    /** Called when the badge is removed: also remove its hover preview. */
    destroy(dom) {
      dom._tippy?.destroy();
    }
  }

  const badges = gutter({
    class: "qcs-note-gutter",
    /** The badges to draw, at most one per line, in document order. */
    markers: (view) => {
      const v = view.state.field(field);
      const list = [];
      for (const it of v.items) {
        if (!isShown(it, v)) continue;
        let kind = null;
        if (it.style === "footnote") kind = "footnote";
        else if (it.style === "popover" && it.pinned && it.collapsed) kind = "collapsed";
        if (kind) list.push({ pos: it.pos[0], m: new Badge(it.n, kind) });
      }
      list.sort((a, c) => a.pos - c.pos);
      const b = new RangeSetBuilder(); // needs the markers in order, hence the sort
      let last = -1;
      for (const { pos, m } of list) {
        if (pos === last) continue; // one badge per line
        b.add(pos, pos, m);
        last = pos;
      }
      return b.finish();
    },
    // an invisible badge that makes the gutter wide enough from the start
    initialSpacer: () => new Badge(88, "spacer"),
    domEventHandlers: {
      /** A badge was clicked: reopen a collapsed card, or jump to the footnote. */
      click(view, block, ev) {
        const btn = ev.target.closest?.(".qcs-badge");
        if (!btn) return false;
        const n = Number(btn.dataset.note);
        if (btn.classList.contains("qcs-badge-collapsed")) view.dispatch({ effects: setCollapsed.of({ n, collapsed: false }) });
        else onBadge(n, ev);
        return true;
      },
    },
  });

  return [field, widgets, badges, noteFieldFacet.of(field)];
}

// A Facet lets other code ask an editor state for a value. Here it holds the
// open file's note field, so tour.js and footnotes.js can find it.
export const noteFieldFacet = Facet.define({ combine: (v) => v[0] || null });

/** The field item for note `n` in the file open in `view`, or null. */
function noteItem(view, n) {
  const f = view.state.facet(noteFieldFacet);
  return (f && view.state.field(f).items.find((x) => x.n === n)) || null;
}

/**
 * Where the lines of note `n` are, as a box in the coordinates of the
 * editor's scrolling element (for the walkthrough popover to point at).
 * Null if the note isn't in the open file.
 */
export function stepStage(view, n) {
  const it = noteItem(view, n);
  if (!it) return null;
  const first = view.lineBlockAt(Math.min(...it.pos));
  const last = view.lineBlockAt(Math.max(...it.pos));
  const scroller = view.scrollDOM;
  const top = view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop;
  const left = view.contentDOM.offsetLeft;
  return {
    top: top + first.top,
    height: last.bottom - first.top,
    left,
    width: Math.max(40, scroller.clientWidth - left + scroller.scrollLeft - 4),
  };
}

/** The positions (line starts) of note `n` in the open file, or null. */
export function notePositions(view, n) {
  return noteItem(view, n)?.pos ?? null;
}
