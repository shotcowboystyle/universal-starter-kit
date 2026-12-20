import fs from 'node:fs';
import path from 'node:path';

import type { Plugin, UserConfig } from 'vite';

import { phosphorTokenColorPlugin } from './phosphor-token-color.ts';
import { withSingletonDepAliases } from './singleton-dep-aliases.ts';
import { ensureTamaguiWorkspacePaths } from './tamagui-workspace-paths.ts';
import { unexportedDepAliases } from './unexported-dep-aliases.ts';
import {
  discoverPublicPackageRoots,
  exportSubpaths,
  readPackageManifest,
  resolvePackageMainSource,
} from './workspace-public-packages.ts';
import type { PackageManifest } from './workspace-public-packages.ts';

const PACKAGE_JSON = 'package.json';

export interface CreateStorybookViteConfigOptions {
  /**
   * Absolute path to the monorepo workspace root.
   * Auto-detected by walking up from cwd looking for pnpm-workspace.yaml.
   */
  workspaceRoot?: string;

  /**
   * Additional resolve aliases merged after auto-discovered ones.
   * Use this for packages outside the standard workspace structure.
   */
  aliases?: Record<string, string>;

  /**
   * Additional Vite plugins appended after the built-in React plugin.
   */
  plugins?: UserConfig['plugins'];

  /**
   * Additional Vite define values merged with the defaults.
   */
  define?: UserConfig['define'];
}

const findWorkspaceRoot = (): string => {
  let dir = process.cwd();
  while (dir !== path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) {
      return dir;
    }
    if (readPackageManifest(path.join(dir, PACKAGE_JSON))?.hasWorkspaces === true) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  return process.cwd();
};

const resolveSubpathSource = (pkgDir: string, subpath: string): string | undefined => {
  const candidates = [
    path.join(pkgDir, 'src', `${subpath}.storybook.ts`),
    path.join(pkgDir, 'src', `${subpath}.storybook.tsx`),
    path.join(pkgDir, 'src', `${subpath}.ts`),
    path.join(pkgDir, 'src', `${subpath}.tsx`),
    path.join(pkgDir, 'src', subpath, 'index.storybook.ts'),
    path.join(pkgDir, 'src', subpath, 'index.storybook.tsx'),
    path.join(pkgDir, 'src', subpath, 'index.ts'),
    path.join(pkgDir, 'src', subpath, 'index.tsx'),
    path.join(pkgDir, `${subpath}.storybook.ts`),
    path.join(pkgDir, `${subpath}.storybook.tsx`),
    path.join(pkgDir, `${subpath}.ts`),
    path.join(pkgDir, `${subpath}.tsx`),
    path.join(pkgDir, subpath, 'index.storybook.ts'),
    path.join(pkgDir, subpath, 'index.storybook.tsx'),
    path.join(pkgDir, subpath, 'index.ts'),
    path.join(pkgDir, subpath, 'index.tsx'),
    path.join(pkgDir, subpath, 'index.js'),
  ];

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }

  const dirPath = path.join(pkgDir, subpath);
  if (fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory()) {
    return dirPath;
  }

  return undefined;
};

/**
 * The alias one `exports` key contributes: a subpath → its source, or a file subpath → its parent directory.
 */
const exportAlias = (pkgDir: string, pkgName: string, exportKey: string): [string, string] | null => {
  if (exportKey === '.' || exportKey === './package.json') {
    return null;
  }
  const subpath = exportKey.replace(/^\.\//u, '');
  // `./src/*` exposes a whole directory; without its own alias the package
  // root alias (a file) would swallow `pkg/src/...` as `index.ts/src/...`.
  if (subpath.endsWith('/*')) {
    const dir = path.join(pkgDir, subpath.slice(0, -2));
    return fs.existsSync(dir) && fs.statSync(dir).isDirectory() ? [`${pkgName}/${subpath.slice(0, -2)}`, dir] : null;
  }
  if (path.extname(subpath) === '') {
    const resolved = resolveSubpathSource(pkgDir, subpath);
    return resolved === undefined ? null : [`${pkgName}/${subpath}`, resolved];
  }
  const parentDir = path.dirname(subpath);
  if (parentDir === '' || parentDir === '.') {
    return null;
  }
  const fullParentDir = path.join(pkgDir, parentDir);
  return fs.existsSync(fullParentDir) && fs.statSync(fullParentDir).isDirectory()
    ? [`${pkgName}/${parentDir}`, fullParentDir]
    : null;
};

const mergePackageResolveAliases = (
  pkgDir: string,
  pkgName: string,
  pkgJson: PackageManifest,
  aliases: Record<string, string>,
) => {
  const mainEntry = resolvePackageMainSource(pkgDir);
  if (mainEntry !== undefined) {
    aliases[pkgName] = mainEntry;
  }
  for (const exportKey of exportSubpaths(pkgJson.exports)) {
    const entry = exportAlias(pkgDir, pkgName, exportKey);
    if (entry !== null) {
      const [alias, file] = entry;
      aliases[alias] = file;
    }
  }
};

/**
 * Scans packages/ for workspace packages (the @repo scope)
 * and returns resolve aliases.
 */
const discoverPackageAliases = (packagesDir: string) => {
  const aliases: Record<string, string> = {};

  if (!fs.existsSync(packagesDir)) {
    return aliases;
  }

  const entries = fs.readdirSync(packagesDir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isDirectory()) {
      const pkgDir = path.join(packagesDir, entry.name);
      const pkgJson = readPackageManifest(path.join(pkgDir, PACKAGE_JSON));
      if (pkgJson?.name?.startsWith('@repo/') === true) {
        mergePackageResolveAliases(pkgDir, pkgJson.name, pkgJson, aliases);
      }
    }
  }

  return aliases;
};

/** All workspace packages under packages/ (any npm scope), including export subpaths. */
const discoverPublicPackageViteAliases = (workspaceRoot: string) => {
  const aliases: Record<string, string> = {};
  for (const [pkgName, pkgDir] of discoverPublicPackageRoots(workspaceRoot)) {
    const pkgJson = readPackageManifest(path.join(pkgDir, PACKAGE_JSON));
    if (pkgJson !== null) {
      mergePackageResolveAliases(pkgDir, pkgName, pkgJson, aliases);
    }
  }
  return aliases;
};

/** Virtual module plugin that stubs `node:async_hooks` for browser environments. */
const nodeAsyncHooksStub = (): Plugin => ({
  name: 'storybook:node-async-hooks-stub',
  resolveId(id): string | undefined {
    if (id === 'node:async_hooks') {
      return '\0node:async_hooks';
    }
    return undefined;
  },
  load(id): string | undefined {
    if (id === '\0node:async_hooks') {
      return 'export class AsyncLocalStorage {}';
    }
    return undefined;
  },
});

/**
 * Creates a Vite configuration for Storybook in this monorepo.
 *
 * Auto-discovers packages/ entries (the @repo scope) and every workspace
 * package under packages/ with a package.json name (any scope). Aliases point at
 * TypeScript source; sub-path exports come from each package exports field.
 *
 * Includes React plugin, node:async_hooks stub, and Storybook optimizeDeps.
 *
 * @example
 * ```ts
 * // apps/storybook/vite.config.ts
 * import { createStorybookViteConfig } from "@repo/config/storybook";
 *
 * export default createStorybookViteConfig();
 * ```
 */
export const createStorybookViteConfig = (options: CreateStorybookViteConfigOptions = {}): UserConfig => {
  // See tamaguiWorkspacePaths.ts.
  ensureTamaguiWorkspacePaths();
  const workspaceRoot =
    options.workspaceRoot === undefined || options.workspaceRoot === '' ? findWorkspaceRoot() : options.workspaceRoot;
  const packagesDir = path.join(workspaceRoot, 'packages');

  const sortedAliases = withSingletonDepAliases(
    {
      ...discoverPackageAliases(packagesDir),
      ...discoverPublicPackageViteAliases(workspaceRoot),
      ...unexportedDepAliases(workspaceRoot),
    },
    workspaceRoot,
    options.aliases,
  );

  return {
    define: {
      'process.env.VITE_ENVIRONMENT': JSON.stringify('client'),
      ...options.define,
    },
    resolve: {
      // Do NOT add "source" here. Workspace packages are already mapped to
      // their TypeScript source via resolve.alias. Adding "source" to the
      // global conditions causes third-party packages like @react-navigation/*
      // (which also have a "source" export condition pointing to .tsx files)
      // to resolve to TypeScript. Vite's dep optimizer cannot pre-bundle .tsx
      // files and logs "Cannot optimize dependency", leaving their CJS
      // transitive deps (color, query-string, etc.) to be served raw,
      // causing "require is not defined" / missing-export errors in the browser.
      //
      // This list does NOT resolve @react-navigation/core's internals. Those are
      // undeclared subpaths, so no condition can reach them — see
      // unexportedDepAliases, which maps them by filesystem path instead.
      //
      // "default" must be included: Rolldown 8 strictly enforces exports
      // fields and needs "default" in the conditions list to reach a target
      // that is only reachable through the default branch — including the
      // "./lib/module/*" subpath patches/@react-navigation__core@7.17.2.patch
      // adds, which one's SSRNavigationContainer fork deep-imports. Stock
      // 7.17.2 exports only "." and "./package.json", so no condition list
      // alone resolves those files; the patch is what makes them reachable
      // and this entry is what lets the resolver pick its default target.
      conditions: ['default'],
      extensions: [
        '.storybook.ts',
        '.storybook.tsx',
        '.storybook.js',
        '.storybook.jsx',
        '.web.ts',
        '.web.tsx',
        '.web.js',
        '.web.jsx',
        '.ts',
        '.tsx',
        '.js',
        '.jsx',
        '.mjs',
        '.json',
      ],
      alias: sortedAliases,
    },
    optimizeDeps: {
      // vite-plugin-rnw sets this for `build` but not for the dev optimizer,
      // so dev dies where build shims: expo-modules-core's src/ts-declarations
      // import type-only names (EventEmitter, NativeModule, …) as values.
      rolldownOptions: { shimMissingExports: true },
      include: [
        // Force dedup — these have ESM exports but must share a single instance
        'react',
        'react-dom',
        'react-native-web',
        '@tamagui/core',
        '@tamagui/web',
        '@tamagui/helpers-icon',
        'tamagui',
        // Every @tamagui/* package the story graph can reach, so the
        // whole tamagui graph is pre-bundled in ONE optimizer generation.
        //
        // Left out of `include` they are still optimized, but each lands in
        // whichever generation discovered it, and a @tamagui/* chunk from a
        // different generation carries its own copy of the tamagui config
        // registry. A component that mounts one then calls usePropsAndStyle
        // against an unconfigured instance, throws "Can't find Tamagui
        // configuration", and renders an empty #storybook-root. Measured on
        // two long-lived servers in that state: ColorPicker, Checkboxes and
        // Calendar returned 0 nodes while twelve sibling stories stayed
        // byte-identical to a healthy server, and the throw's stack put
        // IconWrapper in @tamagui_lucide-icons-2.js?v=3c685d6c calling
        // esm-*.js?v=5fbf005a — two generations in one render.
        //
        // With these listed, one server serves the entire dep graph under a
        // single ?v= (147 files, one generation) where servers without them
        // spread the same graph over 20-24. Same argument as the charts deps
        // below, and the failure it prevents is worse: a story that renders
        // nothing is recorded by a render sweep as no data rather than as a
        // failure.
        // The two below were the last found on their own ?v= after the list
        // above landed: a fresh dev server's sweep of all 2165 stories served
        // @tamagui_animations-css (the theme's css driver) and
        // @tamagui_react-native-svg (Svg, the markdown icons) at hashes of
        // their own while the other 21 tamagui dep files shared one.
        '@tamagui/animations-css',
        '@tamagui/animations-css/extras',
        '@tamagui/react-native-svg',
        '@tamagui/colors',
        '@tamagui/config/v5',
        '@tamagui/constants',
        '@tamagui/font-inter',
        '@tamagui/get-font-sized',
        '@tamagui/get-token',
        '@tamagui/helpers-icon',
        '@tamagui/input',
        '@tamagui/label',
        '@tamagui/linear-gradient',
        '@tamagui/popover',
        '@tamagui/portal',
        '@tamagui/roving-focus',
        '@tamagui/separator',
        '@tamagui/sheet',
        '@tamagui/shorthands',
        '@tamagui/stacks',
        '@tamagui/text',
        '@tamagui/config-v5',
        '@tamagui/themes',
        '@tamagui/toast',
        '@tamagui/use-presence',
        // Keep dev on the same single record the build now pins by
        // alias, so a cookie-context bug can never be dev-only again.
        'react-cookie',
        // Subpath, not a package: packages/components/src/tamagui.ts re-exports
        // LinearGradient from "tamagui/linear-gradient", so the
        // story graph never reaches "@tamagui/linear-gradient" above. Without
        // this line the subpath is optimized in whatever generation discovers
        // it, carries its own tamagui core registry, and
        // components-lineargradient--default renders 0 nodes with "Can't find
        // Tamagui configuration" plus the duplicate-instances warning.
        // "@tamagui/config/v5" above is the same shape.
        'tamagui/linear-gradient',
        '@mdx-js/react',
        'i18next',
        'react-i18next',
        // Charts deps (components/src/charts) sit behind dynamically imported
        // story modules, so the initial crawl misses them; discovering them
        // mid-session triggers a re-optimization that bumps every ?v= hash and
        // 504s ("Outdated Optimize Dep") any module graph loaded before it.
        'd3-shape',
        'd3-scale',
        '@storybook-community/storybook-dark-mode',
        // Packages with broken ESM wrappers — advertise "import" condition but
        // the .mjs entry just re-imports a CJS file, or are ESM-only with no
        // default export, so Vite must pre-bundle them for interop
        'use-latest-callback',
        'escape-string-regexp',
        // Pure CJS with no "import" condition — must be pre-bundled so Rolldown
        // generates ESM wrappers with synthetic named exports.
        'use-sync-external-store',
        'use-sync-external-store/with-selector',
        'fast-deep-equal',
        'color',
        // query-string v7 is CJS-only (require/exports), pulled in by
        // @react-navigation/core for URL parsing. Unlike the One app which
        // aliases it to @vxrn/query-string (ESM), Storybook has no such alias.
        'query-string',
        'react-is',
      ],
      // Keeps the nav packages out of dep pre-bundling; their CJS transitive deps
      // (color, use-sync-external-store, fast-deep-equal) are already explicitly in
      // include above so they are still pre-bundled. Note this only covers the dev
      // optimizer — the undeclared @react-navigation/core internals that `one`
      // deep-imports are handled for dev AND build by unexportedDepAliases.
      exclude: [
        'one/dist/esm/vite/one-server-only.mjs',
        '@storybook/preview-api',
        '@storybook/theming',
        '@react-navigation/core',
        '@react-navigation/native',
        '@react-navigation/routers',
        '@react-navigation/elements',
        '@react-navigation/bottom-tabs',
        '@react-navigation/native-stack',
      ],
    },
    plugins: [nodeAsyncHooksStub(), phosphorTokenColorPlugin(), ...(options.plugins ?? [])],
  };
};
