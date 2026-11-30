/**
 * What the two runtimes (python.js, r.js) have in common.
 *
 * @module
 */

/**
 * Runs jobs one at a time, in order. All workspaces on a page share one
 * interpreter per language, so runs must never overlap: each one temporarily
 * changes the working directory, the import path, etc.
 */
export class JobQueue {
  #tail = Promise.resolve(); // the last job's promise; the next one waits for it

  /** Run `job` (an async function) after every job before it. Returns a
   *  promise of its result. */
  push(job) {
    const result = this.#tail.then(job);
    // Keep the chain going even if this job fails.
    this.#tail = result.catch(() => {});
    return result;
  }
}

/**
 * The base of PythonRuntime and RRuntime. A subclass provides:
 *   load(onStatus)  download and start the interpreter (async)
 *   reset(id)       forget workspace `id`'s saved session
 *   run(job, io)    run a file (see the subclasses)
 */
export class Runtime {
  queue = new JobQueue();
  installed = new Set(); // packages installed so far
  ready = null; // the promise of the interpreter being started

  /** Start the interpreter, once; later calls get the same promise. If
   *  starting fails (e.g. the network), the next call tries again. */
  init(onStatus) {
    this.ready ??= this.load(onStatus).catch((err) => {
      this.ready = null;
      throw err;
    });
    return this.ready;
  }

  /** The packages in `pkgs` that aren't installed yet. */
  notInstalled(pkgs) {
    return (pkgs || []).filter((p) => !this.installed.has(p));
  }

  /** Forget workspace `id`'s variables (session="persistent"), after any queued runs. */
  resetSession(id) {
    return this.queue.push(() => this.reset(id));
  }
}
