/**
 * The console pane's output area.
 *
 * A run writes its output in chunks, each tagged with a stream name:
 * "stdout", "stderr", "error", "info" or "cmd" (the `$ python main.py` line).
 * Each chunk goes in a `<span class="qcs-out qcs-out-<stream>">` so the CSS can
 * colour it. Consecutive chunks from the same stream are merged into one span.
 * R plots arrive as images and are drawn on a `<canvas>`.
 *
 * @module
 */
import { el } from "./dom.js";

/** The output area of one workspace's console. */
export class OutputConsole {
  /**
   * @param {HTMLElement} outEl     the scrolling output box (.qcs-console-out)
   * @param {HTMLElement} statusEl  the short status text in the console's title bar
   */
  constructor(outEl, statusEl) {
    this.out = outEl;
    this.statusEl = statusEl;
    this.last = null; // the <span> the next chunk may be merged into
  }

  /**
   * Run `add()`, which appends output. If the reader was at the bottom of the
   * console before, scroll so the new output shows. If they had scrolled up to
   * read something, leave them there. (`#name` methods are private to the class.)
   */
  #append(add) {
    const o = this.out;
    const atBottom = o.scrollHeight - o.scrollTop - o.clientHeight < 24;
    add();
    if (atBottom) o.scrollTop = o.scrollHeight;
  }

  /** Add `text` to the console as part of `stream` (see the top of this file). */
  write(stream, text) {
    if (!text) return;
    this.#append(() => {
      // `?.` reads .dataset only if this.last isn't null
      if (this.last?.dataset.stream === stream) this.last.textContent += text;
      else this.last = this.out.appendChild(el("span", `qcs-out qcs-out-${stream}`, { "data-stream": stream, textContent: text }));
    });
  }

  /** Start a new line if the console doesn't already end with one. */
  ensureNewline() {
    const t = this.out.textContent;
    if (t && !t.endsWith("\n")) this.write(this.last?.dataset.stream || "stdout", "\n");
  }

  /** Show an image (an R plot, given as an ImageBitmap) by drawing it on a canvas. */
  image(bitmap) {
    const canvas = el("canvas", "qcs-out-image", { width: bitmap.width, height: bitmap.height, role: "img", "aria-label": "Plot output" });
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    this.#append(() => this.out.appendChild(canvas));
    this.last = null; // text after an image starts a new span
  }

  /** Remove all output. */
  clear() {
    this.out.textContent = "";
    this.last = null;
  }

  /** Set the status text in the title bar ("Running…", "Finished in 1.2s"). */
  status(text) {
    this.statusEl.textContent = text || "";
  }
}
