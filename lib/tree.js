/**
 * The file explorer on the left. It turns flat paths ("utils/helpers.py")
 * into a folder tree and draws it as a nested list that screen readers know as
 * a tree (ARIA roles tree / treeitem / group). It can be used with the
 * keyboard: arrows move, Right/Left open/close folders, Enter opens a file.
 *
 * @module
 */
import { icons, fileBadge } from "./icons.js";
import { el } from "./dom.js";

/**
 * Group files into nested folders:
 * { name, path, dirs: Map(name -> folder), files: [file, ...] }.
 */
function buildTree(files) {
  const root = { name: "", path: "", dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let node = root;
    // walk down (creating folders as needed) for every part except the file name
    for (let i = 0; i < parts.length - 1; i++) {
      const name = parts[i];
      if (!node.dirs.has(name)) {
        node.dirs.set(name, { name, path: parts.slice(0, i + 1).join("/"), dirs: new Map(), files: [] });
      }
      node = node.dirs.get(name);
    }
    node.files.push(f);
  }
  return root;
}

/** Mark a file's row as the open file (or not). */
function select(li, on) {
  li.setAttribute("aria-selected", String(on));
  li.classList.toggle("is-active", on);
}

/** One workspace's file explorer. */
export class FileTree {
  /**
   * @param {HTMLElement} container  where the tree goes
   * @param {{ onOpen: (path: string) => void }} opts  called when the reader opens a file
   */
  constructor(container, { onOpen }) {
    this.onOpen = onOpen;
    this.collapsed = new Set(); // paths of the folders that are closed
    this.active = null; // path of the open file
    this.ul = container.appendChild(el("ul", "qcs-tree", { role: "tree" }));
    this.ul.addEventListener("keydown", (e) => this.#onKey(e));
  }

  /** Draw the tree for `files` (replacing what was there). */
  render(files) {
    this.ul.textContent = "";
    this.#renderNode(buildTree(files), this.ul, 0);
    this.#syncTabStop();
  }

  /** Highlight the file at `path` as the open one (null: none). */
  setActive(path) {
    this.active = path;
    for (const li of this.ul.querySelectorAll("[data-file]")) select(li, li.dataset.file === path);
    this.#syncTabStop();
  }

  /** Add one folder's contents to the list `parentUl`: its subfolders first,
   *  then its files, each sorted by name. `depth` sets the indentation. */
  #renderNode(node, parentUl, depth) {
    // One row: <li role="treeitem"><div class="qcs-tree-row ...">icons + name</div></li>
    const item = (rowCls, html, name, onClick, attrs) => {
      const row = el("div", `qcs-tree-row ${rowCls}`, { innerHTML: html });
      row.style.setProperty("--depth", depth); // CSS indents by this
      row.querySelector(".qcs-tree-label").textContent = name; // as text, so it's never read as HTML
      row.addEventListener("click", onClick);
      return parentUl.appendChild(el("li", "", { role: "treeitem", tabIndex: -1, ...attrs }, row));
    };

    for (const d of [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      const expanded = !this.collapsed.has(d.path);
      const html = `<span class="qcs-chevron">${icons.chevron}</span>${icons.folder}<span class="qcs-tree-label"></span>`;
      const li = item("qcs-tree-dir", html, d.name, () => this.#toggleDir(d.path), {
        "data-dir": d.path,
        "aria-expanded": String(expanded),
      });
      const ul = li.appendChild(el("ul", "", { role: "group", hidden: !expanded }));
      this.#renderNode(d, ul, depth + 1);
    }

    for (const f of [...node.files].sort((a, b) => a.path.localeCompare(b.path))) {
      const html = `<span class="qcs-chevron qcs-chevron-spacer"></span>${fileBadge(f.path, f.lang)}<span class="qcs-tree-label"></span>${
        f.readonly ? `<span class="qcs-ro-icon" title="Read-only">${icons.lock}</span>` : ""
      }<span class="qcs-dirty-dot" aria-hidden="true"></span>`;
      const li = item("qcs-tree-file", html, f.path.split("/").pop(), () => this.onOpen(f.path), { "data-file": f.path });
      li.firstChild.title = f.path + (f.readonly ? " (read-only)" : "");
      select(li, f.path === this.active);
    }
  }

  /** Show (or hide) the "edited" dot on a file's row. */
  setDirty(path, dirty) {
    // CSS.escape: make the path safe inside a CSS selector
    this.ul.querySelector(`[data-file="${CSS.escape(path)}"]`)?.classList.toggle("is-dirty", dirty);
  }

  /** Open the folders around the file at `path`, so its row is on screen. */
  reveal(path) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) this.#toggleDir(parts.slice(0, i).join("/"), false);
    this.#syncTabStop();
  }

  /** Open or close a folder. `force`: true closes, false opens, omitted toggles. */
  #toggleDir(path, force) {
    const willCollapse = force ?? !this.collapsed.has(path);
    if (willCollapse) this.collapsed.add(path);
    else this.collapsed.delete(path);
    const li = this.ul.querySelector(`[data-dir="${CSS.escape(path)}"]`);
    if (li) {
      li.setAttribute("aria-expanded", String(!willCollapse));
      li.querySelector(":scope > ul").hidden = willCollapse;
    }
  }

  /** Every row that's on screen (not inside a closed folder), top to bottom. */
  #visibleItems() {
    return [...this.ul.querySelectorAll('[role="treeitem"]')].filter((li) => !li.closest("ul[hidden]"));
  }

  /**
   * Only one row can be reached with Tab ("roving tabindex": tabIndex 0 for it,
   * -1 for the rest). Make it the open file, or the first row.
   */
  #syncTabStop() {
    const items = this.#visibleItems();
    const target = items.find((li) => li.dataset.file === this.active) || items[0];
    for (const li of items) li.tabIndex = li === target ? 0 : -1;
  }

  /** Keyboard navigation inside the tree. */
  #onKey(e) {
    const items = this.#visibleItems();
    const cur = document.activeElement;
    const i = items.indexOf(cur);
    if (i < 0) return;
    // move the Tab stop to `li` and focus it
    const focus = (li) => {
      if (!li) return;
      for (const x of items) x.tabIndex = -1;
      li.tabIndex = 0;
      li.focus();
    };
    switch (e.key) {
      case "ArrowDown": focus(items[i + 1]); break;
      case "ArrowUp": focus(items[i - 1]); break;
      case "Home": focus(items[0]); break;
      case "End": focus(items[items.length - 1]); break;
      case "ArrowRight": // open a folder
        if (cur.dataset.dir) this.#toggleDir(cur.dataset.dir, false);
        break;
      case "ArrowLeft": // close an open folder, otherwise go to the parent folder
        if (cur.dataset.dir && cur.getAttribute("aria-expanded") === "true") this.#toggleDir(cur.dataset.dir, true);
        else focus(cur.parentElement.closest('[role="treeitem"]'));
        break;
      case "Enter":
      case " ":
        if (cur.dataset.file) this.onOpen(cur.dataset.file);
        else this.#toggleDir(cur.dataset.dir);
        break;
      default:
        return; // not our key: let the browser handle it
    }
    e.preventDefault();
  }
}
