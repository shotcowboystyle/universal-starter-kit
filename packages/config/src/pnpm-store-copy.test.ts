import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCanonicalCopy } from './pnpm-store-copy.ts';

const write = (file: string, content = '') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};

const install = (dir: string, version: string, files = ['index.js']) => {
  write(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', version }));
  for (const file of files) {
    write(path.join(dir, file));
  }
};

describe(createCanonicalCopy, () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mpo-pnpm-store-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const rootModules = () => path.join(root, 'node_modules');
  const hoistedDir = (pkg: string) => path.join(rootModules(), pkg);
  const storeDir = (pkg: string, version = '1.0.0') =>
    path.join(rootModules(), '.pnpm', `${pkg.replace('/', '+')}@${version}_peer`, 'node_modules', pkg);

  it('maps a store file to the hoisted copy of the same version', () => {
    install(hoistedDir('react'), '1.0.0');
    install(storeDir('react'), '1.0.0');

    const canonical = createCanonicalCopy(rootModules());

    expect(canonical({ id: path.join(storeDir('react'), 'index.js') })).toBe(
      path.join(hoistedDir('react'), 'index.js'),
    );
  });

  it('maps scoped packages, and leaves a bare package dir (not a file) alone', () => {
    install(hoistedDir('@scope/pkg'), '2.0.0');
    install(storeDir('@scope/pkg', '2.0.0'), '2.0.0');

    const canonical = createCanonicalCopy(rootModules());

    expect(canonical({ id: path.join(storeDir('@scope/pkg', '2.0.0'), 'index.js') })).toBe(
      path.join(hoistedDir('@scope/pkg'), 'index.js'),
    );
    expect(canonical({ id: storeDir('@scope/pkg', '2.0.0') })).toBeNull();
  });

  it('keeps genuine multi-version installs apart', () => {
    install(hoistedDir('viem'), '2.0.0');
    install(storeDir('viem', '1.0.0'), '1.0.0');

    expect(createCanonicalCopy(rootModules())({ id: path.join(storeDir('viem', '1.0.0'), 'index.js') })).toBeNull();
  });

  it('leaves a store file the hoisted copy lacks alone', () => {
    install(hoistedDir('react'), '1.0.0');
    install(storeDir('react'), '1.0.0', ['index.js', 'extra.js']);

    expect(createCanonicalCopy(rootModules())({ id: path.join(storeDir('react'), 'extra.js') })).toBeNull();
  });

  it('is a no-op when the hoisted entry is a symlink into the store', () => {
    install(storeDir('react'), '1.0.0');
    fs.mkdirSync(rootModules(), { recursive: true });
    fs.symlinkSync(storeDir('react'), hoistedDir('react'));

    expect(createCanonicalCopy(rootModules())({ id: path.join(storeDir('react'), 'index.js') })).toBeNull();
  });

  it('leaves a package with no hoisted copy alone', () => {
    install(storeDir('react'), '1.0.0');

    expect(createCanonicalCopy(rootModules())({ id: path.join(storeDir('react'), 'index.js') })).toBeNull();
  });

  it('ignores anything outside the store, externals and missing resolutions', () => {
    install(hoistedDir('react'), '1.0.0');
    install(storeDir('react'), '1.0.0');
    const canonical = createCanonicalCopy(rootModules());

    expect(canonical(null)).toBeNull();
    expect(canonical({ id: path.join(hoistedDir('react'), 'index.js') })).toBeNull();
    expect(canonical({ id: path.join(storeDir('react'), 'index.js'), external: true })).toBeNull();
    expect(canonical({ id: path.join(storeDir('react'), 'index.js'), external: 'absolute' })).toBeNull();
  });

  it('treats an empty or false external flag as internal', () => {
    install(hoistedDir('react'), '1.0.0');
    install(storeDir('react'), '1.0.0');
    const canonical = createCanonicalCopy(rootModules());
    const id = path.join(storeDir('react'), 'index.js');

    expect(canonical({ id, external: false })).toBe(path.join(hoistedDir('react'), 'index.js'));
    expect(canonical({ id, external: '' })).toBe(path.join(hoistedDir('react'), 'index.js'));
  });

  it('caches the twin lookup per package', () => {
    install(hoistedDir('react'), '1.0.0');
    install(storeDir('react'), '1.0.0');
    const canonical = createCanonicalCopy(rootModules());
    const id = path.join(storeDir('react'), 'index.js');
    canonical({ id });
    fs.rmSync(hoistedDir('react'), { recursive: true });
    write(path.join(hoistedDir('react'), 'index.js'));

    expect(canonical({ id })).toBe(path.join(hoistedDir('react'), 'index.js'));
  });
});
