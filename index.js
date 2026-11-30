// Entry point for the quarto-codespaces bundle: esbuild (build.mjs) starts here
// and bundles everything this imports into one file,
// _extensions/quarto-codespaces/resources/quarto-codespaces.js.
import { defineQuartoCodespace } from "./lib/workspace.js";
import { PYODIDE_VERSION, WEBR_VERSION } from "./lib/runtimes/index.js";

// Make <quarto-codespace> elements on the page come to life.
defineQuartoCodespace();

// Handy when debugging in the browser console.
window.QuartoCodespaces = { version: "0.1.1", PYODIDE_VERSION, WEBR_VERSION };
