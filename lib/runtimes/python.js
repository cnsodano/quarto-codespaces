/**
 * The Python runtime: Pyodide (Python compiled to WebAssembly, so it runs in
 * the browser), shared by every workspace on the page. It's downloaded from
 * the CDN on the first Python run.
 *
 * The Python code in RUNNER (below) is loaded into Pyodide once. It does the
 * actual work of a run; the JavaScript here passes the files to it and
 * forwards the output to the console.
 *
 * Isolation model (see README "Isolation"):
 *   * each workspace's files live in their own directory, `/codespaces/<id>/`
 *   * every run gets a fresh globals dict (or, with session="persistent", the
 *     workspace's own saved dict) -- never another workspace's
 *   * modules imported from /codespaces/** are purged from sys.modules before
 *     and after every run, so `import helpers` always loads *this* workspace's
 *     helpers.py, with the latest edits
 *   * sys.path and the working directory are set for the run and restored after
 *   * runs are serialised through a queue so they can't interleave
 *
 * @module
 */
import { Runtime } from "./queue.js";

export const PYODIDE_VERSION = "0.29.5";
const BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

const RUNNER = String.raw`
import sys, os, io, builtins, traceback, importlib, importlib.util, contextlib, shutil
from pyodide.code import eval_code_async

_QCS_ROOT = "/codespaces"
_qcs_sessions = {}

# Write the workspace's files to /codespaces/<id>/, replacing what was there.
def _qcs_write_files(ws_id, files):
    root = f"{_QCS_ROOT}/{ws_id}"
    if os.path.isdir(root):
        shutil.rmtree(root)
    os.makedirs(root, exist_ok=True)
    for path, content in files:
        full = os.path.join(root, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as fh:
            fh.write(content)
    return root

# Was module mod loaded from a workspace's files?
def _qcs_from_workspace(mod):
    f = getattr(mod, "__file__", None) or ""
    if f.startswith(_QCS_ROOT + "/"):
        return True
    p = getattr(mod, "__path__", None)  # namespace packages have no __file__
    try:
        return p is not None and any(str(x).startswith(_QCS_ROOT + "/") for x in list(p))
    except Exception:
        return False

# Forget every module imported from a workspace, so the next import reads the file again.
def _qcs_purge_modules():
    for name, mod in list(sys.modules.items()):
        if _qcs_from_workspace(mod):
            del sys.modules[name]
    importlib.invalidate_caches()

# The traceback for error e, showing only frames in the workspace's files,
# with paths relative to the workspace (File "utils/err.py", line 4).
def _qcs_format_exc(e, root):
    frames = [fr for fr in traceback.extract_tb(e.__traceback__) if fr.filename.startswith(root + "/")]
    out = []
    if frames:
        out.append("Traceback (most recent call last):\n")
        out.extend(traceback.format_list(frames))
    out.extend(traceback.format_exception_only(type(e), e))
    return "".join(out).replace(root + "/", "")

class _CWSetupError(Exception):
    """An error in the hidden setup code."""

class _CWCommandError(Exception):
    """An error the python command itself reports (no traceback)."""

def _qcs_module_spec(entry, entry_path):
    # Like "python -m pkg.mod": import the parent packages (running their
    # __init__.py), then describe the entry file as module pkg.mod.
    name = entry.removesuffix(".py").replace("/", ".")
    if not all(part.isidentifier() for part in name.split(".")):
        raise _CWCommandError(f"python: No module named {name}")
    parent = name.rpartition(".")[0]
    if parent:
        try:
            importlib.import_module(parent)
        except ModuleNotFoundError as e:
            raise _CWCommandError(
                f"python: Error while finding module specification for {name!r} (ModuleNotFoundError: {e})")
    return importlib.util.spec_from_file_location(name, entry_path)

# One run: write the files, run the setup code and then the entry file, and
# return the error text to show (None if it worked). Printed output reaches
# the console while it runs.
async def _qcs_run(ws_id, files, entry, setup, persistent, mode="file"):
    root = _qcs_write_files(ws_id, files.to_py())
    _qcs_purge_modules()
    entry_path = os.path.join(root, entry)
    old_path, old_cwd = list(sys.path), os.getcwd()
    # Run from the workspace root, like a terminal there. "python <entry>" puts
    # the script's own directory first on sys.path; "python -m <module>" puts
    # the current directory (the root) first. No other workspace is on it.
    first = root if mode == "module" else os.path.dirname(entry_path)
    sys.path[:] = [first] + [p for p in old_path if not str(p).startswith(_QCS_ROOT)]
    os.chdir(root)
    g = _qcs_sessions.get(ws_id) if persistent else None
    try:
        if g is None:
            g = {"__name__": "__main__", "__builtins__": builtins}
            if setup:
                try:
                    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                        await eval_code_async(setup, g, filename="<setup>", return_mode="none")
                except BaseException as e:
                    raise _CWSetupError("".join(traceback.format_exception_only(type(e), e)).strip())
            if persistent:
                _qcs_sessions[ws_id] = g
        g["__file__"] = entry_path
        if mode == "module":
            spec = _qcs_module_spec(entry, entry_path)
            g["__spec__"], g["__package__"] = spec, spec.parent
        else:
            g["__spec__"], g["__package__"] = None, None
        with open(entry_path, encoding="utf-8") as fh:
            src = fh.read()
        await eval_code_async(src, g, filename=entry_path, return_mode="none")
        return None
    except _CWSetupError as e:
        return f"Error in hidden setup code: {e}\n"
    except _CWCommandError as e:
        return f"{e}\n"
    except SystemExit as e:
        return None if e.code in (None, 0) else f"SystemExit: {e.code}\n"
    except BaseException as e:
        return _qcs_format_exc(e, root)
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
        sys.path[:] = old_path
        os.chdir(old_cwd)
        _qcs_purge_modules()

# Forget a persistent workspace's variables ("Reset environment").
def _qcs_reset(ws_id):
    _qcs_sessions.pop(ws_id, None)
`;

/** Runs Python files in Pyodide. `extends Runtime`: it also has everything in
 *  Runtime (queue.js): init(), resetSession(), the run queue. */
class PythonRuntime extends Runtime {
  sink = null; // where printed output goes during a run: (stream, text) => void

  /** Download Pyodide, send its printed output to `sink`, and load RUNNER. */
  async load(onStatus) {
    onStatus?.("Loading Python (first run only)…");
    const { loadPyodide } = await import(/* webpackIgnore: true */ `${BASE}pyodide.mjs`);
    const py = await loadPyodide({ indexURL: BASE });
    for (const stream of ["stdout", "stderr"]) {
      // Python writes bytes; a TextDecoder turns them into text (`stream: true`
      // keeps a character split across two writes in one piece).
      const decoder = new TextDecoder();
      py[stream === "stdout" ? "setStdout" : "setStderr"]({
        write: (buf) => {
          this.sink?.(stream, decoder.decode(buf, { stream: true }));
          return buf.length;
        },
      });
    }
    await py.runPythonAsync(RUNNER);
    this.py = py;
    this.runFn = py.globals.get("_qcs_run");
    this.resetFn = py.globals.get("_qcs_reset");
  }

  /** Install what the code needs: packages Pyodide ships that are imported in
   *  `sources` (numpy, requests, ...), and the author's `extra` packages
   *  (with micropip, Pyodide's package installer). */
  async #ensurePackages(sources, extra, onStatus) {
    const py = this.py;
    await py.loadPackagesFromImports(sources.join("\n"), {
      messageCallback: () => {},
      errorCallback: () => {},
    });
    const todo = this.notInstalled(extra);
    if (todo.length) {
      onStatus?.(`Installing ${todo.join(", ")}…`);
      await py.loadPackage("micropip", { messageCallback: () => {} });
      const micropip = py.pyimport("micropip");
      for (const p of todo) {
        await micropip.install(p);
        this.installed.add(p);
      }
    }
  }

  /**
   * Run a workspace's file (queued behind other runs).
   * @param {{id: string, files: {path: string, content: string}[], entry: string,
   *          setup: string, persistent: boolean, packages?: string[],
   *          mode?: "file" | "module"}} job   mode: "python file.py" or "python -m pkg.file"
   * @param {{onOutput: (stream: string, text: string) => void, onStatus?: (s: string) => void}} io
   * @returns {Promise<{ok: boolean}>}
   */
  run(job, io) {
    return this.queue.push(async () => {
      await this.init(io.onStatus);
      const pyFiles = job.files.filter((f) => f.path.endsWith(".py")).map((f) => f.content);
      await this.#ensurePackages([...pyFiles, job.setup || ""], job.packages, io.onStatus);
      io.onStatus?.("Running…");
      this.sink = io.onOutput;
      try {
        const files = job.files.map((f) => [f.path, f.content]);
        const err = await this.runFn(job.id, files, job.entry, job.setup || "", !!job.persistent, job.mode || "file");
        if (err) io.onOutput("error", err);
        return { ok: !err };
      } finally {
        this.sink = null;
      }
    });
  }

  /** Forget workspace `id`'s saved variables (nothing to do before the first run). */
  reset(id) {
    this.resetFn?.(id);
  }
}

let instance = null;
/** The page's one PythonRuntime (created on first use). */
export function getPythonRuntime() {
  return (instance ??= new PythonRuntime());
}
