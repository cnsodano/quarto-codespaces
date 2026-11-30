/**
 * The guided walkthrough: steps through a workspace's notes in number order.
 *
 * "popover" steps use driver.js (https://driverjs.com): it dims the page
 * except one element, and shows a popover next to it with Back / Next and the
 * progress. That element is a box we position over the step's lines inside
 * the editor's scroller (or the console pane, for run and console steps;
 * the explorer, its rows, or the explorer and editor together for explorer
 * steps).
 * "inline" and "footnote" steps don't dim the page: the lines are highlighted
 * and the note is shown in place.
 *
 * Status: new (locked, not started) -> active (locked) -> paused (skipped:
 * unlocked, remembers the step) or done (unlocked). It's saved with the layout.
 *
 * @module
 */
import { driver } from "driver.js";
import { EditorView } from "@codemirror/view";
import { setStep, stepStage, notePositions } from "./notes.js";
import { icons } from "./icons.js";
import { el } from "./dom.js";

/** A promise that resolves after the browser has drawn two more frames, i.e.
 *  once the layout has settled. */
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

/** One workspace's walkthrough: its bar, its steps and the driver.js popover. */
export class Tour {
  /**
   * @param {import("./workspace.js").QuartoCodespace} ws  the workspace
   * @param {Array} steps  its notes that aren't pinned, sorted by number
   * @param {{status?: string, index?: number}} saved  what was saved last time
   */
  constructor(ws, steps, saved = {}) {
    this.ws = ws;
    this.steps = steps;
    // `x | 0` turns x into a whole number (0 if it's missing)
    this.index = Math.min(Math.max(0, saved.index | 0), steps.length - 1);
    // Reloading mid-walkthrough: start locked again, offering to continue.
    this.status = saved.status === "active" ? "new" : saved.status || "new";
    this.drv = null; // the driver.js instance, created on first use
    this.seq = 0; // counts step changes, to cancel a step still waiting for layout
    this.consoleNote = null; // the note text on the bar during console steps

    this.bar = el("div", "qcs-tourbar", { role: "group", "aria-label": "Walkthrough" });
    this.stage = el("div", "qcs-step-stage", { "aria-hidden": "true" });

    // Keep the popover on the lines (or explorer rows) while they scroll, and
    // on the explorer once the narrow drawer has slid in.
    const follow = () => {
      if (this.drv?.isActive() && this.stage.isConnected) {
        this.#placeStage();
        this.drv.refresh();
      }
    };
    ws.view.scrollDOM.addEventListener("scroll", follow, { passive: true });
    ws.root.querySelector(".qcs-tree-scroll").addEventListener("scroll", follow, { passive: true });
    ws.root.querySelector(".qcs-tree-pane").addEventListener("transitionend", () => this.drv?.isActive() && this.drv.refresh());
    // ← / → step through, except while typing in the editor or when the
    // driver.js popover is open (it has its own keys).
    ws.root.addEventListener("keydown", (e) => {
      if (this.status !== "active" || e.target.closest?.(".cm-content") || this.drv?.isActive()) return;
      if (e.key === "ArrowRight") (e.preventDefault(), this.next());
      if (e.key === "ArrowLeft") (e.preventDefault(), this.prev());
    });
  }

  /** Are the files locked? (Before and during the walkthrough.) */
  get locked() {
    return this.status === "new" || this.status === "active";
  }

  /** What the workspace saves for the walkthrough. */
  get saved() {
    return { status: this.status, index: this.index };
  }

  // ---------------------------------------------------------------------------
  // the bar above the editor
  // ---------------------------------------------------------------------------
  /** Rebuild the bar's buttons for the current status and step. */
  render() {
    const n = this.steps.length;
    const b = this.bar;
    // The buttons are rebuilt, so remember which one had keyboard focus
    // (by its qcs-tour-* class) and focus the new one afterwards.
    const focused = b.contains(document.activeElement)
      ? [...document.activeElement.classList].find((c) => c.startsWith("qcs-tour-") && c !== "qcs-tour-btn")
      : null;
    b.dataset.status = this.status;
    b.textContent = "";
    // add a button / a piece of text to the bar
    const btn = (cls, html, title, onClick) => {
      const x = b.appendChild(el("button", `qcs-tour-btn ${cls}`, { type: "button", innerHTML: html }));
      if (title) x.title = title;
      x.addEventListener("click", onClick);
      return x;
    };
    const text = (cls, s) => b.appendChild(el("span", cls, { textContent: s }));

    if (this.status === "new") {
      const label = this.index > 0 ? `Continue walkthrough (${this.index + 1}/${n})` : "Start walkthrough";
      btn("qcs-tour-start is-primary", `${icons.play}<span>${label}</span>`, "", () => this.start(this.index));
      text("qcs-tour-hint", "The code unlocks when you finish or skip.");
      btn("qcs-tour-skip", "Skip", "Skip the walkthrough and unlock the code", () => this.#stop("paused"));
    } else if (this.status === "active") {
      btn("qcs-tour-prev", "‹ Back", "Previous step (←)", () => this.prev()).disabled = this.index === 0;
      text("qcs-tour-progress", `Step ${this.index + 1} of ${n}`);
      btn("qcs-tour-next is-primary", this.index === n - 1 ? "Finish" : "Next ›", "Next step (→)", () => this.next());
      this.consoleNote = text("qcs-tour-note", "");
      btn("qcs-tour-skip", "Skip", "Stop the walkthrough and unlock the code", () => this.#stop("paused"));
    } else if (this.status === "paused") {
      btn("qcs-tour-resume is-primary", `${icons.play}<span>Resume walkthrough (${this.index + 1}/${n})</span>`, "", () => this.start(this.index));
      btn("qcs-tour-restart", `${icons.restart}<span>Restart</span>`, "Start the walkthrough from step 1", () => this.start(0));
    } else {
      btn("qcs-tour-replay", `${icons.restart}<span>Replay walkthrough</span>`, "", () => this.start(0));
    }
    if (focused) (b.querySelector(`.${focused}:not(:disabled)`) || b.querySelector(".is-primary"))?.focus();
  }

  // ---------------------------------------------------------------------------
  // moving between steps
  // ---------------------------------------------------------------------------
  /** Start (or resume) at step `i`. Edited files are reset first, after asking. */
  start(i = 0) {
    if ((this.status === "paused" || this.status === "done") && this.ws.hasEdits()) {
      const ok = window.confirm("The walkthrough uses the original code. Your edits to the files will be cleared and lost. Continue?");
      if (!ok) return;
      this.ws.resetFiles({ confirm: false });
    }
    this.status = "active";
    this.ws.setLocked(true);
    this.go(i);
  }

  /** Show step `i`: open its file, highlight its lines, show its note. */
  async go(i) {
    const seq = ++this.seq;
    this.index = Math.min(Math.max(0, i), this.steps.length - 1);
    const s = this.steps[this.index];
    const ws = this.ws;
    // Keep driver.js running between two popover steps, so it animates the move.
    this.#clear(s.style === "popover");
    this.render();
    ws.saveSoon();

    if (s.kind === "run" || s.kind === "console") {
      const pane = ws.root.querySelector(".qcs-console-pane");
      ws.showConsole();
      ws.root.classList.add("qcs-console-focus");
      // run: the step's file, or the file of the last step, or the open one
      if (s.kind === "run") ws.run(s.file || ws.lastStepPath || ws.active, undefined, { force: true });
      if (s.style === "popover") {
        await nextFrame();
        if (seq !== this.seq) return; // the reader moved on meanwhile
        this.#popover(pane, s, "top");
      } else {
        this.consoleNote?.replaceChildren(ws.noteInline(s.n));
        pane.scrollIntoView({ block: "nearest" });
      }
      return;
    }

    if (s.kind === "explorer") {
      // open the file first: on narrow workspaces opening a file closes the drawer
      if (s.open) ws.open(s.open);
      ws.showFiles();
      ws.treeNotes?.setStep(s.n);
      if (!s.files.length) ws.root.classList.add("qcs-explorer-focus");
      if (s.style === "footnote") ws.footnotes?.activate(s.n);
      if (s.style !== "popover") {
        ws.root.scrollIntoView({ block: "nearest", behavior: "smooth" });
        return;
      }
      await nextFrame();
      if (seq !== this.seq) return;
      // with open=: the explorer and the editor; otherwise the pane or the rows
      let target = ws.root.querySelector(s.open ? ".qcs-body" : ".qcs-tree-pane");
      if (!s.open && s.files.length) {
        ws.root.querySelector(".qcs-tree-scroll").appendChild(this.stage);
        this.stageRect = () => ws.treeNotes?.stage(s.n);
        this.#placeStage();
        target = this.stage;
      }
      this.#popover(target, s, s.open ? "bottom" : "right");
      return;
    }

    ws.lastStepPath = s.path;
    ws.open(s.path);
    const view = ws.view;
    const pos = notePositions(view, s.n) || [0];
    view.dispatch({ effects: [setStep.of(s.n), EditorView.scrollIntoView(Math.min(...pos), { y: "center", yMargin: 40 })] });
    if (s.style === "footnote") ws.footnotes?.activate(s.n);
    if (s.style !== "popover") {
      ws.root.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return;
    }
    await nextFrame();
    if (seq !== this.seq) return;
    view.scrollDOM.appendChild(this.stage);
    this.stageRect = () => stepStage(view, s.n);
    this.#placeStage();
    this.#popover(this.stage, s, "bottom");
  }

  /** The next step, or finish after the last one. */
  next() {
    if (this.status !== "active") return;
    if (this.index >= this.steps.length - 1) this.#stop("done");
    else this.go(this.index + 1);
  }

  /** The previous step. */
  prev() {
    if (this.status === "active" && this.index > 0) this.go(this.index - 1);
  }

  /** End the walkthrough: "done" (finished) or "paused" (skipped). Unlocks the files. */
  #stop(status) {
    this.seq++;
    this.#clear();
    this.status = status;
    this.ws.setLocked(false);
    this.render();
    this.ws.saveNow();
  }

  // ---------------------------------------------------------------------------
  // display helpers
  // ---------------------------------------------------------------------------
  /** Remove the current step's highlights and popover (`keepDriver`: leave the
   *  driver.js overlay up, because another popover step follows). */
  #clear(keepDriver = false) {
    const ws = this.ws;
    if (!keepDriver && this.drv?.isActive()) this.drv.destroy();
    this.stage.remove();
    this.stageRect = null;
    ws.view.dispatch({ effects: setStep.of(null) });
    ws.treeNotes?.setStep(null);
    ws.root.classList.remove("qcs-console-focus", "qcs-explorer-focus");
    ws.footnotes?.activate(null);
    if (this.consoleNote) this.consoleNote.textContent = "";
  }

  /** Move the stage box over the current step's lines (or explorer rows). */
  #placeStage() {
    const r = this.stageRect?.();
    if (!r) return;
    Object.assign(this.stage.style, { top: `${r.top - 2}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height + 4}px` });
  }

  /** The driver.js instance (created the first time). */
  #driver() {
    this.drv ??= driver({
      animate: true,
      smoothScroll: true,
      overlayOpacity: 0.45,
      stagePadding: 4,
      stageRadius: 6,
      allowClose: true,
      overlayClickBehavior: "none",
      allowPageInteraction: true, // the bar stays usable
      allowScroll: true,
      allowKeyboardControl: true,
      popoverClass: "qcs-driver-popover qcs-theme",
      // Escape or the × button: the same as Skip. (Our own destroy() calls
      // don't trigger this hook.)
      onDestroyStarted: () => this.#stop("paused"),
    });
    return this.drv;
  }

  /** Show step `s`'s note in a driver.js popover on `side` of `element`. */
  #popover(element, s, side) {
    const n = this.steps.length;
    this.#driver().highlight({
      element,
      popover: {
        title: s.title || { run: "Run", console: "Console", explorer: "Explorer" }[s.kind] || "",
        description: " ", // filled in by onPopoverRender
        side,
        align: "start",
        showButtons: ["previous", "next", "close"],
        disableButtons: this.index === 0 ? ["previous"] : [],
        showProgress: true,
        progressText: `${this.index + 1} of ${n}`,
        nextBtnText: this.index === n - 1 ? "Finish" : "Next ›",
        prevBtnText: "‹ Back",
        closeBtnLabel: "Skip walkthrough",
        onNextClick: () => this.next(),
        onPrevClick: () => this.prev(),
        // Put the note's rendered content (links, code, math) in the popover.
        onPopoverRender: (pop) => {
          pop.description.replaceChildren(this.ws.noteNode(s.n));
          pop.description.style.display = "block";
          if (!pop.title.textContent) pop.title.style.display = "none";
          pop.wrapper.dataset.cwWorkspace = this.ws.wsId;
          pop.wrapper.dataset.cwStep = String(s.n);
        },
      },
    });
  }
}
