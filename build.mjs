// Builds the quarto-codespace bundle into the Quarto extension.
//   npm run build          one-off build (minified)
//   npm run watch          rebuild on change (unminified, with sourcemaps)
import * as esbuild from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url)); // the repository root
const outDir = path.resolve(here, "_extensions/quarto-codespaces/resources");
const watch = process.argv.includes("--watch");
/** The text of a file in this folder. (`await` works at the top level of a module.) */
const read = (file) => readFile(path.join(here, file), "utf8");
const driverVersion = JSON.parse(await read("node_modules/driver.js/package.json")).version;

await mkdir(outDir, { recursive: true });

// An esbuild plugin: after each build, write the stylesheet too.
const copyCss = {
  name: "copy-css",
  // esbuild calls this once; onEnd runs after every build
  setup(build) {
    // One stylesheet for the page: driver.js's CSS (walkthrough popovers)
    // first, then ours, which themes it.
    build.onEnd(async () => {
      const driverCss = await read("node_modules/driver.js/dist/driver.css");
      let ours = await read("quarto-codespaces.css");
      // url("asset:python.svg") -> an inline data: URI from assets/, so the
      // extension doesn't depend on files elsewhere in the site.
      const assets = [...new Set([...ours.matchAll(/url\("asset:([\w.-]+)"\)/g)].map((m) => m[1]))];
      for (const name of assets) {
        const svg = await read(`assets/${name}`);
        const uri = `data:image/svg+xml,${encodeURIComponent(svg.trim())}`;
        ours = ours.replaceAll(`url("asset:${name}")`, `url("${uri}")`);
      }
      await writeFile(
        path.join(outDir, "quarto-codespaces.css"),
        `/* driver.js ${driverVersion} (MIT) — https://driverjs.com */\n${driverCss}\n\n${ours}`
      );
    });
  },
};

const options = {
  entryPoints: [path.join(here, "index.js")],
  bundle: true,
  format: "iife",
  target: ["es2022"],
  outfile: path.join(outDir, "quarto-codespaces.js"),
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  // webR and Pyodide are loaded at run time from their CDNs.
  external: ["https://*"],
  legalComments: "eof",
  logLevel: "info",
  plugins: [copyCss],
};

if (watch) await (await esbuild.context(options)).watch();
else await esbuild.build(options);
