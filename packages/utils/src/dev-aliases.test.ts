import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { oneServerOnlyBrowserStub, workspaceSourceAliases } from './dev';

const resolution = vi.hoisted(() => ({ resolve: (_base: string): string => '' }));

vi.mock(import('node:module'), async (importOriginal) => ({
  ...(await importOriginal()),
  createRequire: ((base: string) => ({ resolve: () => resolution.resolve(base) })) as never,
}));

const STUB_RELATIVE = 'dist/esm/vite/one-server-only.native.js';

const write = (file: string, content = ''): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};

const oneDirWithStub = (root: string): string => {
  const oneDir = path.join(root, 'one-install');
  write(path.join(oneDir, STUB_RELATIVE));
  return oneDir;
};

describe('dev aliases', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mpo-dev-alias-'));
    resolution.resolve = () => {
      throw new Error('not resolvable');
    };
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  describe(workspaceSourceAliases, () => {
    it('returns no aliases when the workspace has no packages dir', () => {
      expect(workspaceSourceAliases(root)).toStrictEqual({});
    });

    it('maps names and extensionless subpath exports to TS sources, longest key first', () => {
      const pkg = path.join(root, 'packages/alpha');
      write(
        path.join(pkg, 'package.json'),
        JSON.stringify({
          name: '@x/alpha',
          exports: {
            '.': './dist/index.js',
            './util': './dist/util.js',
            './package.json': './package.json',
            './style.css': './s.css',
          },
        }),
      );
      write(path.join(pkg, 'src/index.ts'));
      write(path.join(pkg, 'src/util/index.tsx'));
      write(path.join(root, 'packages/stray-file.txt'));

      const aliases = workspaceSourceAliases(root);

      expect(aliases).toStrictEqual({
        '@x/alpha/util': path.join(pkg, 'src/util/index.tsx'),
        '@x/alpha': path.join(pkg, 'src/index.ts'),
      });
      expect(Object.keys(aliases)).toStrictEqual(['@x/alpha/util', '@x/alpha']);
    });

    it('skips unnamed, manifest-less and source-less packages and non-object exports', () => {
      write(path.join(root, 'packages/unnamed/package.json'), JSON.stringify({ exports: {} }));
      write(path.join(root, 'packages/empty-name/package.json'), JSON.stringify({ name: '' }));
      fs.mkdirSync(path.join(root, 'packages/no-manifest'), { recursive: true });
      write(path.join(root, 'packages/string-exports/package.json'), JSON.stringify({ name: 'se', exports: './x.js' }));
      write(path.join(root, 'packages/string-exports/src/index.ts'));
      write(path.join(root, 'packages/null-exports/package.json'), JSON.stringify({ name: 'ne', exports: null }));
      write(
        path.join(root, 'packages/no-source/package.json'),
        JSON.stringify({ name: 'ns', exports: { './missing': './m.js' } }),
      );

      expect(workspaceSourceAliases(root)).toStrictEqual({
        se: path.join(root, 'packages/string-exports/src/index.ts'),
      });
    });

    it('ignores malformed manifests', () => {
      write(path.join(root, 'packages/broken/package.json'), '{not json');

      expect(workspaceSourceAliases(root)).toStrictEqual({});
    });
  });

  describe(oneServerOnlyBrowserStub, () => {
    type ResolveId = (id: string, importer?: string) => string | null;

    const resolveIdOf = (plugin: ReturnType<typeof oneServerOnlyBrowserStub>): ResolveId =>
      plugin.resolveId as ResolveId;

    it('redirects one-server-only imports made from one itself, trying each resolution base', () => {
      const oneDir = oneDirWithStub(root);
      // Only the second base (workspace root) resolves.
      resolution.resolve = (base) => {
        if (base === path.join(root, 'package.json')) {
          return path.join(oneDir, 'package.json');
        }
        throw new Error('not resolvable');
      };
      const resolveId = resolveIdOf(oneServerOnlyBrowserStub(root));

      expect(resolveId('./one-server-only.mjs', `${oneDir}/dist/x.js`)).toBe(path.join(oneDir, STUB_RELATIVE));
      expect(resolveId('./one-server-only.mjs', '/a/node_modules/one/dist/x.js')).toBe(
        path.join(oneDir, STUB_RELATIVE),
      );
    });

    it('leaves unrelated ids and imports from consumer modules alone', () => {
      const oneDir = oneDirWithStub(root);
      resolution.resolve = () => path.join(oneDir, 'package.json');
      const resolveId = resolveIdOf(oneServerOnlyBrowserStub(root));

      expect(resolveId('./other.js', `${oneDir}/x.js`)).toBeNull();
      expect(resolveId('./one-server-only.mjs')).toBeNull();
      expect(resolveId('./one-server-only.mjs', '')).toBeNull();
      expect(resolveId('./one-server-only.mjs', '/app/src/one-server-only-user.ts')).toBeNull();
    });

    it('throws when the one install has no browser stub', () => {
      const oneDir = path.join(root, 'bare-one');
      write(path.join(oneDir, 'package.json'));
      resolution.resolve = () => path.join(oneDir, 'package.json');
      const resolveId = resolveIdOf(oneServerOnlyBrowserStub(root));

      expect(() => resolveId('./one-server-only.mjs', `${oneDir}/x.js`)).toThrow('stub target does not exist');
    });

    it('falls back to this package resolution when the cwd and root bases fail', () => {
      const oneDir = oneDirWithStub(root);
      resolution.resolve = (base) => {
        if (base.startsWith('file:')) {
          return path.join(oneDir, 'package.json');
        }
        throw new Error('not resolvable');
      };
      const resolveId = resolveIdOf(oneServerOnlyBrowserStub(root));

      expect(resolveId('./one-server-only.mjs', `${oneDir}/x.js`)).toBe(path.join(oneDir, STUB_RELATIVE));
    });

    it('scans node_modules upward when nothing resolves', () => {
      const oneDir = path.join(root, 'node_modules/one');
      write(path.join(oneDir, 'package.json'));
      write(path.join(oneDir, STUB_RELATIVE));
      const nested = path.join(root, 'apps/web');
      fs.mkdirSync(nested, { recursive: true });
      const resolveId = resolveIdOf(oneServerOnlyBrowserStub(nested));

      expect(resolveId('./one-server-only.mjs', `${oneDir}/x.js`)).toBe(path.join(oneDir, STUB_RELATIVE));
    });

    it('warns and installs no redirect when one is not installed', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const plugin = oneServerOnlyBrowserStub(root);

      expect(plugin.resolveId).toBeUndefined();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('cannot resolve the "one" package'));
    });
  });
});
