import fs from 'node:fs';
import path from 'node:path';

import { readPackageManifest } from './workspace-public-packages.ts';

/** A resolution as rollup's plugin context reports it. */
export interface ResolvedModule {
  id: string;
  external?: boolean | string;
}

/**
 * <...>/node_modules/.pnpm/<pkg>@<ver>_<peerhash>/node_modules/<name>[/<rest>]
 */
const pnpmStorePath =
  /[\\/]node_modules[\\/]\.pnpm[\\/][^\\/]+[\\/]node_modules[\\/](?<pkg>(?:@[^\\/]+[\\/])?[^\\/]+)(?:[\\/](?<rest>.*))?$/u;

const versionOf = (dir: string): string | null => readPackageManifest(path.join(dir, 'package.json'))?.version ?? null;

const isExternalResolution = (resolved: ResolvedModule): boolean =>
  resolved.external !== undefined && resolved.external !== false && resolved.external !== '';

/** Same package, same version => identical library code. */
const hasSameVersion = (rootDir: string, storeDir: string): boolean => {
  const rootVersion = versionOf(rootDir);
  return rootVersion !== null && rootVersion !== '' && rootVersion === versionOf(storeDir);
};

/** The two dirs are genuinely distinct (not one symlinked onto the other). */
const areDistinctDirs = (a: string, b: string): boolean => {
  try {
    return fs.realpathSync(a) !== fs.realpathSync(b);
  } catch {
    // Safe to continue: a dir that cannot be resolved is not a usable stand-in.
    return false;
  }
};

/** The hoisted root dir when it can stand in for the store dir, else null. */
const findHoistedTwin = (rootDir: string, storeDir: string): string | null =>
  fs.existsSync(rootDir) && hasSameVersion(rootDir, storeDir) && areDistinctDirs(rootDir, storeDir) ? rootDir : null;

/** `rest` inside the copy at `copyDir` (the copy's entry when `rest` is empty), when that is a file. */
const fileInCopy = (copyDir: string, rest: string): string | null => {
  const candidate = rest === '' ? copyDir : path.join(copyDir, rest);
  return fs.existsSync(candidate) && fs.statSync(candidate).isFile() ? candidate : null;
};

interface StoreResolution {
  pkg: string;
  rest: string;
  storeDir: string;
}

/** Split a resolution inside the virtual store into its package, the path within it and the package dir. */
const parseStoreResolution = (resolved: ResolvedModule | null): StoreResolution | null => {
  if (resolved === null || isExternalResolution(resolved)) {
    return null;
  }
  const groups = pnpmStorePath.exec(resolved.id)?.groups;
  if (groups === undefined) {
    return null;
  }
  const rest = groups.rest ?? '';
  return {
    pkg: (groups.pkg ?? '').split(path.sep).join('/'),
    rest,
    storeDir: resolved.id.slice(0, resolved.id.length - (rest === '' ? 0 : rest.length + 1)),
  };
};

/**
 * Builds the lookup that maps a store-resident resolution to its hoisted root
 * copy: the copy must exist under `rootModules`, carry the same version and
 * actually have the file. Null otherwise (also for anything outside the store).
 */
export const createCanonicalCopy = (rootModules: string): ((resolved: ResolvedModule | null) => string | null) => {
  // package name -> hoisted root dir that is a safe stand-in, or null
  const hoisted = new Map<string, string | null>();
  const hoistedTwin = (pkg: string, storeDir: string): string | null => {
    if (!hoisted.has(pkg)) {
      hoisted.set(pkg, findHoistedTwin(path.join(rootModules, pkg), storeDir));
    }
    return hoisted.get(pkg) ?? null;
  };
  const canonicalCopy = (resolved: ResolvedModule | null): string | null => {
    const store = parseStoreResolution(resolved);
    const twin = store === null ? null : hoistedTwin(store.pkg, store.storeDir);
    return store === null || twin === null ? null : fileInCopy(twin, store.rest);
  };
  return canonicalCopy;
};
