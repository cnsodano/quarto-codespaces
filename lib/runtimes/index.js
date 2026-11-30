/**
 * Which runtime runs which language. Each runtime is created the first time
 * it's needed, and shared by every workspace on the page.
 *
 * @module
 */
import { getPythonRuntime } from "./python.js";
import { getRRuntime } from "./r.js";

/** The runtime for `lang` ("python" | "r"), or null for other languages. */
export function getRuntime(lang) {
  if (lang === "python") return getPythonRuntime();
  if (lang === "r") return getRRuntime();
  return null;
}

export { PYODIDE_VERSION } from "./python.js";
export { WEBR_VERSION } from "./r.js";
