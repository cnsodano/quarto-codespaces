/**
 * Saving and loading a workspace's state (reader edits, panel sizes, open
 * tabs) in the browser's localStorage, so it survives a page reload.
 *
 * localStorage can be unavailable (private windows, blocked site data) or
 * full. Then every access throws an error. The component must keep working
 * without it, so every access goes through `safe()`.
 *
 * @module
 */

// Every key starts with this, so our entries don't clash with the site's.
// Bump "v1" if the saved shape ever changes incompatibly.
const PREFIX = "quarto-codespaces:v1:";

/** Call `fn()`. If it throws, return `fallback` instead of crashing. */
function safe(fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** The saved value for `key` (parsed from JSON), or null if there is none. */
export const loadState = (key) => safe(() => JSON.parse(localStorage.getItem(PREFIX + key)), null);

/** Save `value` under `key` (as JSON). If storage fails, edits just won't persist. */
export const saveState = (key, value) => safe(() => localStorage.setItem(PREFIX + key, JSON.stringify(value)));

/** Delete the saved value for `key`. */
export const clearState = (key) => safe(() => localStorage.removeItem(PREFIX + key));

/**
 * A short fingerprint of a string (the FNV-1a 32-bit hash, as hex text).
 * Used to notice when the author changed a page's files: saved edits then
 * belong to old code and are dropped.
 */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i); // ^ is bitwise XOR
    h = Math.imul(h, 0x01000193); // 32-bit integer multiply
  }
  return (h >>> 0).toString(16); // >>> 0 makes it an unsigned (positive) number
}
