/**
 * The R runtime: webR (R compiled to WebAssembly, so it runs in the
 * browser), shared by every workspace on the page. It's downloaded from the
 * CDN on the first R run.
 *
 * The R code in RUNNER (below) is loaded into webR once. It does the actual
 * work of a run; the JavaScript here passes the files to it and forwards the
 * output to the console. Unlike Python's, R's output arrives all at once when
 * the run ends.
 *
 * Isolation model (see README "Isolation"):
 *   * each workspace's files live in their own directory, `/codespaces/<id>/`
 *   * every run evaluates in a fresh environment whose parent is the global
 *     environment (or, with session="persistent", the workspace's own saved
 *     environment) -- never another workspace's
 *   * after every run, anything the code put in the global environment
 *     (e.g. with `<<-` or assign(..., envir = globalenv())) is removed, and any
 *     packages it attached with library() are detached again; persistent
 *     workspaces re-attach their own packages before their next run
 *   * box's module cache is purged before each run, so `box::use(./helpers)`
 *     always loads *this* workspace's helpers.R, with the latest edits
 *   * options() and the working directory are restored after each run
 *   * runs are serialised through a queue so they can't interleave
 *
 * @module
 */
import { Runtime } from "./queue.js";

export const WEBR_VERSION = "0.6.0";
const BASE = `https://webr.r-wasm.org/v${WEBR_VERSION}/`;
const DEFAULT_PACKAGES = ["box", "jsonlite"]; // always installed

const RUNNER = String.raw`
local({
  qcs <- new.env()
  qcs$sessions <- new.env()
  qcs$pkgs <- new.env()

  # Write the workspace's files under root, replacing what was there.
  qcs$write_files <- function(root, paths, contents) {
    unlink(root, recursive = TRUE)
    dir.create(root, recursive = TRUE, showWarnings = FALSE)
    for (i in seq_along(paths)) {
      f <- file.path(root, paths[[i]])
      dir.create(dirname(f), recursive = TRUE, showWarnings = FALSE)
      con <- file(f, open = "wb")
      writeBin(charToRaw(enc2utf8(contents[[i]])), con)
      close(con)
    }
  }

  # "file:line" locations, innermost last, for calls that came from this
  # workspace's files (needs keep.source = TRUE).
  qcs$locations <- function(calls, root) {
    locs <- character()
    for (cl in calls) {
      sr <- attr(cl, "srcref")
      if (is.null(sr)) next
      fn <- attr(sr, "srcfile")$filename
      if (is.null(fn) || !nzchar(fn) || startsWith(fn, "<")) next  # <text>: runner code
      if (startsWith(fn, paste0(root, "/"))) fn <- substring(fn, nchar(root) + 2L)
      else if (startsWith(fn, "/")) next
      locs <- c(locs, sprintf("%s:%d", fn, sr[[1L]]))
    }
    unique(locs)
  }

  # Deparsed call for a condition, or NULL when it's only source()'s internal
  # eval of a top-level expression (meaningless to the reader).
  qcs$call_label <- function(call) {
    if (is.null(call)) return(NULL)
    txt <- paste(deparse(call, nlines = 1L), collapse = "")
    if (startsWith(txt, "eval(ei, envir)") || startsWith(txt, "withVisible(")) return(NULL)
    txt
  }

  # The text for error e: "Error in <call>: message", then "  at file:line" lines.
  qcs$format_error <- function(e, calls, root) {
    call <- qcs$call_label(conditionCall(e))
    head <- if (is.null(call)) "Error: " else paste0("Error in ", call, ": ")
    locs <- qcs$locations(calls, root)
    paste0(head, conditionMessage(e), "\n",
           if (length(locs)) paste0("  at ", rev(locs), "\n", collapse = "") else "")
  }

  # One run: the setup code, then source() the entry file. Returns TRUE if it
  # worked. What it changes globally is undone in on.exit().
  qcs$run <- function(id, root, entry, setup, persistent) {
    old_wd <- setwd(root)
    old_opts <- options()
    globals_before <- ls(globalenv(), all.names = TRUE)
    search_before <- search()
    on.exit({
      # Undo anything that would leak into other workspaces.
      leaked <- setdiff(ls(globalenv(), all.names = TRUE), globals_before)
      rm(list = leaked, envir = globalenv())
      added <- setdiff(search(), search_before)
      if (persistent) {
        prev <- get0(id, envir = qcs$pkgs, inherits = FALSE, ifnotfound = character())
        assign(id, union(prev, added[startsWith(added, "package:")]), envir = qcs$pkgs)
      }
      for (nm in added) try(detach(nm, character.only = TRUE), silent = TRUE)
      options(old_opts)
      setwd(old_wd)
    }, add = TRUE)

    if (persistent) {
      for (p in get0(id, envir = qcs$pkgs, inherits = FALSE, ifnotfound = character())) {
        suppressPackageStartupMessages(library(sub("^package:", "", p), character.only = TRUE))
      }
    }
    if (requireNamespace("box", quietly = TRUE)) box::purge_cache()

    env <- if (persistent) get0(id, envir = qcs$sessions, inherits = FALSE) else NULL
    fresh <- is.null(env)
    if (fresh) env <- new.env(parent = globalenv())

    calls <- NULL
    ok <- tryCatch(
      withCallingHandlers({
        if (fresh && nzchar(setup)) {
          setup_ok <- tryCatch({
            utils::capture.output(suppressMessages(suppressWarnings(
              eval(parse(text = setup, keep.source = FALSE), envir = env)
            )))
            TRUE
          }, error = function(e) {
            cat("Error in hidden setup code: ", conditionMessage(e), "\n", sep = "", file = stderr())
            FALSE
          })
          if (!setup_ok) return(invisible(FALSE))
        }
        if (persistent && fresh) assign(id, env, envir = qcs$sessions)
        source(entry, local = env, echo = FALSE, print.eval = TRUE, keep.source = TRUE)
        TRUE
      },
      error = function(e) calls <<- sys.calls(),
      warning = function(w) {
        call <- qcs$call_label(conditionCall(w))
        cat("Warning", if (!is.null(call)) paste0(" in ", call), ": ",
            conditionMessage(w), "\n", sep = "", file = stderr())
        invokeRestart("muffleWarning")
      }),
      error = function(e) {
        cat(qcs$format_error(e, calls, root), file = stderr())
        FALSE
      }
    )
    invisible(ok)
  }

  # Forget a persistent workspace's variables and packages ("Reset environment").
  qcs$reset <- function(id) {
    if (exists(id, envir = qcs$sessions, inherits = FALSE)) rm(list = id, envir = qcs$sessions)
    if (exists(id, envir = qcs$pkgs, inherits = FALSE)) rm(list = id, envir = qcs$pkgs)
  }

  # Reachable as .qcs$... from any code, without being in the global environment.
  attach(NULL, name = "tools:quarto-codespaces")
  assign(".qcs", qcs, envir = as.environment("tools:quarto-codespaces"))
})
`;

/** Runs R files in webR (also has everything in Runtime, see queue.js). */
class RRuntime extends Runtime {
  /** Download webR, install the default packages, and load RUNNER. */
  async load(onStatus) {
    onStatus?.("Loading R (first run only, this can take a while)…");
    const { WebR } = await import(/* webpackIgnore: true */ `${BASE}webr.mjs`);
    const webR = new WebR({ baseUrl: BASE, interactive: false });
    await webR.init();
    this.webR = webR;
    onStatus?.("Installing R packages…");
    await this.#install(DEFAULT_PACKAGES);
    await webR.evalRVoid(RUNNER);
  }

  /** Install the R packages in `pkgs` that aren't installed yet. */
  async #install(pkgs) {
    const todo = this.notInstalled(pkgs);
    if (!todo.length) return;
    await this.webR.installPackages(todo, { quiet: true });
    todo.forEach((p) => this.installed.add(p));
  }

  /**
   * Run a workspace's file (queued behind other runs).
   * @param {{id: string, files: {path: string, content: string}[], entry: string,
   *          setup: string, persistent: boolean, packages?: string[],
   *          plotWidth?: number}} job
   * @param {{onOutput: (stream: string, text: string) => void,
   *          onImage?: (bmp: ImageBitmap) => void, onStatus?: (s: string) => void}} io
   */
  run(job, io) {
    return this.queue.push(async () => {
      await this.init(io.onStatus);
      if (job.packages?.length) {
        io.onStatus?.(`Installing ${job.packages.join(", ")}…`);
        await this.#install(job.packages);
      }
      io.onStatus?.("Running…");
      const webR = this.webR;
      // A Shelter tracks the R objects this run creates, so they can all be
      // freed at the end (purge).
      const shelter = await new webR.Shelter();
      try {
        const root = `/codespaces/${job.id}`;
        // plots as wide as the console, within 320..900px
        const width = Math.max(320, Math.min(900, Math.round(job.plotWidth || 600)));
        const res = await shelter.captureR(
          `.qcs$write_files(root, paths, contents)
           .qcs$run(id, root, entry, setup, persistent)`,
          {
            env: {
              root,
              paths: job.files.map((f) => f.path),
              contents: job.files.map((f) => f.content),
              id: job.id,
              entry: job.entry,
              setup: job.setup || "",
              persistent: !!job.persistent,
            },
            captureStreams: true,
            captureConditions: false,
            captureGraphics: { width, height: Math.round(width * 0.65) },
          }
        );
        let inError = false;
        for (const o of res.output) {
          if (o.type === "stdout") {
            inError = false;
            io.onOutput("stdout", o.data + "\n");
          } else if (o.type === "stderr") {
            // Style errors (and their "  at file:line" trace) distinctly
            // from ordinary messages and warnings.
            if (/^Error\b/.test(o.data)) inError = true;
            else if (!/^ {2}at /.test(o.data)) inError = false;
            io.onOutput(inError ? "error" : "stderr", o.data + "\n");
          }
        }
        for (const img of res.images || []) io.onImage?.(img);
        const ok = await res.result.toBoolean?.(); // what .qcs$run returned
        return { ok: ok !== false };
      } finally {
        await shelter.purge();
      }
    });
  }

  /** Forget workspace `id`'s saved variables (nothing to do before the first run). */
  async reset(id) {
    if (this.webR) await this.webR.evalRVoid(".qcs$reset(id)", { env: { id } });
  }
}

let instance = null;
/** The page's one RRuntime (created on first use). */
export function getRRuntime() {
  return (instance ??= new RRuntime());
}
