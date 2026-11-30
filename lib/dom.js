/**
 * One small helper for building HTML elements, shared by every other file.
 *
 * @module
 */

/**
 * Create an element in one call, instead of createElement + className +
 * setAttribute + appendChild line by line.
 *
 * - `cls` is the class string ("" or null for none).
 * - `props`: keys containing "-" (`aria-*`, `data-*`) and `role` are set as HTML
 *   attributes; every other key is set as a property of the element
 *   (textContent, innerHTML, title, type, tabIndex, value, width, ...).
 * - Any further arguments are appended as children (elements or text).
 * Returns the new element.
 *
 * @example
 * ```js
 * el("button", "qcs-x", { type: "button", "aria-label": "Close" }, child1, child2)
 * ```
 */
export function el(tag, cls, props = {}, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [key, value] of Object.entries(props)) {
    if (key.includes("-") || key === "role") e.setAttribute(key, value);
    else e[key] = value;
  }
  e.append(...children);
  return e;
}
