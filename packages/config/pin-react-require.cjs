'use strict';

/**
 * Vitest workers `require()` CJS deps (use-sync-external-store) without
 * going through Vite aliases. The factory in vitest.ts sets MPO_VITEST_*
 * to the same physical copies the aliases bind; this setup file (prepended
 * onto every createVitestConfig setupFiles list) makes those requires land
 * there.
 */

/**
 * Node's private resolver hook, which `@types/node` does not declare.
 * @typedef {(request: string, parent: unknown, isMain: boolean, options?: unknown) => string} ResolveFilename
 * @typedef {{ _resolveFilename: ResolveFilename, _mpoOneReact?: boolean }} ModuleInternals
 */

/** @type {ModuleInternals} */
const Module = require('node:module');
const path = require('node:path');

/**
 * @typedef {{ react: string, reactDom: string, scheduler?: string }} ReactDirs
 */

/**
 * @param {string | undefined} value an environment value
 * @returns {value is string} true when the variable is set and non-empty
 */
const isSet = (value) => value !== undefined && value !== '';

/**
 * Where a request should be pinned to, if anywhere.
 * @param {string} request the module specifier being resolved
 * @param {ReactDirs} dirs physical react, react-dom and (optional) scheduler directories
 * @returns {string | null} the pinned location, or null to leave the request alone
 */
const pinnedTarget = (request, dirs) => {
  if (request === 'react') {
    return dirs.react;
  }
  if (request.startsWith('react/')) {
    return path.join(dirs.react, request.slice('react/'.length));
  }
  if (request === 'react-dom') {
    return dirs.reactDom;
  }
  if (request.startsWith('react-dom/')) {
    return path.join(dirs.reactDom, request.slice('react-dom/'.length));
  }
  return request === 'scheduler' && isSet(dirs.scheduler) ? dirs.scheduler : null;
};

/**
 * Patches `Module._resolveFilename` once per process so CJS requests for
 * react / react-dom / scheduler land on the given physical copies. Also called
 * by vitest.ts for the config-eval process; the workers get it from the env
 * below.
 * @param {ReactDirs} dirs physical react, react-dom and (optional) scheduler directories
 */
const pinReactRequire = (dirs) => {
  if (Module._mpoOneReact) {
    return;
  }
  Module._mpoOneReact = true;
  const orig = Module._resolveFilename;
  Module._resolveFilename = function _resolveFilename(request, parent, isMain, options) {
    const next = pinnedTarget(request, dirs);
    if (next !== null) {
      try {
        return orig.call(this, next, parent, isMain, options);
      } catch {
        // package layout didn't match — keep Node's original lookup
      }
    }
    return orig.call(this, request, parent, isMain, options);
  };
};

const reactDir = process.env.MPO_VITEST_REACT;
const reactDomDir = process.env.MPO_VITEST_REACT_DOM;
if (isSet(reactDir) && isSet(reactDomDir)) {
  pinReactRequire({ react: reactDir, reactDom: reactDomDir, scheduler: process.env.MPO_VITEST_SCHEDULER });
}

module.exports = { pinReactRequire };
