/**
 * Test-only bridge from v2 atom assertions to v3 painted values.
 *
 * v2 class names spelled the value (`_fow-400`, `_col-color11`), so text
 * specs compared class lists. v3 hashes them, so this reads the declaration
 * each atom paints (`paintedDecl`) and spells it back as `<prefix><value>`,
 * with `var(--token)` shortened to `token`: identity comparisons between
 * renders keep working and the expected design values stay readable.
 */
import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';

const PREFIX_PROPS = new Map([
  ['_col-', 'color'],
  ['_fow-', 'font-weight'],
  ['_ff-', 'font-family'],
  ['_fos-', 'font-size'],
  ['_lh-', 'line-height'],
  ['_ls-', 'letter-spacing'],
]);

const VAR = /^var\(--(?<token>[\w-]+)\)$/u;

const atomValue = (value: string): string => VAR.exec(value)?.groups?.token ?? value;

/** The painted atoms for `prefixes` on the element itself, sorted, v2-spelled. */
export const paintedAtoms = (el: Element, prefixes: readonly string[]): string[] =>
  prefixes
    .flatMap((prefix) => {
      const prop = PREFIX_PROPS.get(prefix);
      if (prop === undefined) {
        throw new Error(`paintedAtoms: no CSS property mapped for ${prefix}`);
      }
      const value = paintedDecl(el, prop);
      return value === undefined ? [] : [`${prefix}${atomValue(value)}`];
    })
    .toSorted();

/**
 * The font scope on the text node: `font_<name>`. A registered font paints
 * `var(--f-family)` under its scope class. The v5 test config registers only
 * `body` and `heading`, so a house font missing there (`mono`) paints its key
 * verbatim, beside whatever scope class the styled default left; that key
 * stands in for the scope class the app config would emit.
 */
export const fontScope = (el: Element): string => {
  const family = paintedDecl(el, 'font-family');
  if (family !== undefined && !family.startsWith('var(')) {
    return `font_${family}`;
  }
  return [...el.classList].find((c) => c.startsWith('font_')) ?? '';
};
