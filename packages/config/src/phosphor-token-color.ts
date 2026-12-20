import path from 'node:path';

import type { Plugin } from 'vite';

const virtualPrefix = '\0mpo-phosphor-token-icon-base:';
const iconBaseFilter = /IconBase\.es\.js$/u;
const virtualIdFilter = new RegExp(`^${virtualPrefix}`, 'u');

/**
 * Where a caller's `color` becomes a paint. Tamagui tokens ("color9",
 * "red11") resolve through the theme in scope, as the native IconBase shim
 * does; anything else passes through untouched. A token the theme
 * does not carry takes the theme's ink, the fallback resolveGlyphPaint
 * uses, instead of reaching `fill` as an invalid paint that draws black. The
 * rule is inlined, not imported from @repo/theme: this module is
 * bundled into the optimized phosphor chunk, where a workspace import would
 * freeze a stale second copy of the theme package.
 */
const tokenColorIconBaseSource = (originalIconBase: string): string =>
  `import { createElement, forwardRef } from "react";
import { useTheme } from "@tamagui/core";
import IconBase from ${JSON.stringify(originalIconBase)};

const isSigilToken = (color) => typeof color === "string" && color.charAt(0) === "$";

const paintOf = (entry) => {
  const value = entry != null && typeof entry === "object" ? entry.val : entry;
  return typeof value === "string" && value.length > 0 && !isSigilToken(value) ? value : undefined;
};

// v3 tokens are bare theme keys ("color9"); a legacy "$color9" still resolves.
// A string CSS reads as a color ("red", "#fff", "currentColor") passes
// through; any other string is a theme key, and one the theme lacks takes the ink.
const COLOR_SYNTAX = /^(#|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|var)\\(|(currentcolor|transparent|inherit)$)/iu;
// Some DOM shims (happy-dom) answer true for any value; only trust a CSS.supports that rejects nonsense.
const trustsSupports =
  typeof CSS !== "undefined" && typeof CSS.supports === "function" && !CSS.supports("color", "zz-not-a-color");
const isCssColor = (value) => (trustsSupports ? CSS.supports("color", value) : COLOR_SYNTAX.test(value));

const ThemeColorIconBase = forwardRef(function ThemeColorIconBase(props, ref) {
  const theme = useTheme() || {};
  const key = isSigilToken(props.color) ? props.color.slice(1) : props.color;
  const color =
    paintOf(theme[key]) ??
    paintOf(theme.color) ??
    paintOf(theme.color12) ??
    paintOf(theme.color11);
  return createElement(IconBase, { ...props, ref, color });
});

// Only a token-shaped color reads the theme (so plain icons need no provider).
const isTokenColor = (color) =>
  typeof color === "string" && color !== "" && (isSigilToken(color) || !isCssColor(color));

const TokenColorIconBase = forwardRef(function TokenColorIconBase(props, ref) {
  return createElement(isTokenColor(props.color) ? ThemeColorIconBase : IconBase, { ...props, ref });
});
TokenColorIconBase.displayName = "IconBase";

export default TokenColorIconBase;
`;

const toPosix = (file: string): string => file.replaceAll('\\', '/');

const resolvePhosphorIconBase = (id: string, importer: string | undefined): string | null => {
  if (importer === undefined || importer === '' || importer.startsWith('\0')) {
    return null;
  }
  const importerPath = toPosix(importer);
  if (!importerPath.includes('/@phosphor-icons/react/dist/')) {
    return null;
  }
  const target = toPosix(id.startsWith('.') ? path.resolve(path.dirname(importer), id) : id);
  // The virtual id drops the `.js` so extension-filtered loaders that run
  // first in the dep optimizer (vite-plugin-rnw's flow stripper,
  // /\.(flow|jsx?)$/) don't claim it and readFile a `\0` path.
  return target.endsWith('/@phosphor-icons/react/dist/lib/IconBase.es.js')
    ? virtualPrefix + target.replace(/\.js$/u, '')
    : null;
};

const loadTokenColorIconBase = (id: string): string | null =>
  id.startsWith(virtualPrefix) ? tokenColorIconBaseSource(`${id.slice(virtualPrefix.length)}.js`) : null;

const rolldownTokenColorPlugin = () => ({
  name: 'mpo-phosphor-token-color:deps',
  resolveId: {
    filter: { id: iconBaseFilter },
    handler: resolvePhosphorIconBase,
  },
  load: {
    filter: { id: virtualIdFilter },
    handler: loadTokenColorIconBase,
  },
});

/**
 * Resolves Tamagui tokens handed to `@phosphor-icons/react` glyphs on web,
 * the web twin of apps/storybook-expo's native IconBase shim.
 *
 * Every phosphor icon renders through `dist/lib/IconBase.es.js`, which writes
 * its `color` prop straight into `<svg fill>`. Callers across the catalog pass
 * Tamagui tokens there, and a browser drops "color9" as a paint, so the glyph
 * fell back to black and vanished on the dark scheme. This swaps that one
 * module for a wrapper that resolves the token first, so no call site has to.
 *
 * The swap runs in the plugin pipeline (build, vitest with phosphor inlined)
 * and inside the dev dep optimizer, which bundles phosphor with rolldown and
 * never consults Vite plugins for a dependency's relative imports.
 */
export const phosphorTokenColorPlugin = (): Plugin => ({
  name: 'mpo-phosphor-token-color',
  enforce: 'pre',
  configEnvironment() {
    return { optimizeDeps: { rolldownOptions: { plugins: [rolldownTokenColorPlugin()] } } };
  },
  resolveId: {
    filter: { id: iconBaseFilter },
    handler: resolvePhosphorIconBase,
  },
  load: {
    filter: { id: virtualIdFilter },
    handler: loadTokenColorIconBase,
  },
});
