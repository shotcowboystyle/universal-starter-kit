/**
 * Test helper: names an element's Tamagui atomic styles.
 *
 * Tamagui v3 emits hashed atomic classes (`_b-1673701081`) whose injected
 * rule holds the value (`background-color: var(--color2)`), so tests read the
 * rules back and name each one `_<prop>-<state><value>`: `_bg-color2`,
 * `_bg-0hover-color3`, `_bg-0active-color4`, `_mih-size-3`, `_o-0.7`.
 */

const PROP_NAMES = new Map([
  ['background-color', 'bg'],
  ['opacity', 'o'],
  ['height', 'h'],
  ['min-height', 'mih'],
  ['width', 'w'],
  ['min-width', 'miw'],
  ['max-width', 'maw'],
  ['flex-grow', 'fg'],
  ['flex-shrink', 'fs'],
  ['flex-basis', 'fb'],
  ['overflow-x', 'ox'],
  ['overflow-y', 'oy'],
  ['padding-left', 'pl'],
  ['padding-right', 'pr'],
  ['padding-inline', 'px'],
  ['padding-block', 'py'],
]);

const STATE_NAMES: [pseudo: string, name: string][] = [
  [':where(:hover)', '0hover-'],
  [':where(:active)', '0active-'],
  [':where(:focus-visible)', '0focusVisible-'],
];

const CSS_VAR = /^var\(--(?:c-)?(?<name>[^)]+)\)$/u;

// Duck-typed: happy-dom does not expose the CSSRuleList / CSSStyleRule globals.
const isStyleRule = (rule: CSSRule): rule is CSSStyleRule => 'selectorText' in rule;

const hasChildRules = (rule: CSSRule): rule is CSSGroupingRule => 'cssRules' in rule;

const styleRules = (rules: CSSRuleList): CSSStyleRule[] =>
  [...rules].flatMap((rule) => {
    if (isStyleRule(rule)) {
      return [rule];
    }
    // @media / @supports wrappers (hover rules sit under `(hover: hover)`).
    return hasChildRules(rule) ? styleRules(rule.cssRules) : [];
  });

const stateOf = (selector: string) => STATE_NAMES.find(([pseudo]) => selector.endsWith(pseudo))?.[1] ?? '';

/** Every atomic style on `el`, named `_<prop>-<state><value>`. */
export const atomicClasses = (el: Element | null | undefined): string[] => {
  const classes = new Set(el?.classList);
  const rules = [...document.styleSheets].flatMap((sheet) => styleRules(sheet.cssRules));
  return rules.flatMap((rule) => {
    const [, owner] = rule.selectorText.split(/[.:]/u);
    if (owner === undefined || !classes.has(owner)) {
      return [];
    }
    const state = stateOf(rule.selectorText);
    // happy-dom's CSSStyleDeclaration is not iterable; index it.
    return Array.from({ length: rule.style.length }, (_, i) => rule.style.item(i)).flatMap((property) => {
      const value = rule.style.getPropertyValue(property).trim();
      const name = `${state}${CSS_VAR.exec(value)?.groups?.name ?? value}`;
      // v3 keeps the `overflow` shorthand as one rule; it sets both axes.
      return property === 'overflow'
        ? [`_ox-${name}`, `_oy-${name}`]
        : [`_${PROP_NAMES.get(property) ?? property}-${name}`];
    });
  });
};

/** `atomicClasses` joined, for `toMatch` / `toContain` on a class string. */
export const atomicClassName = (el: Element | null | undefined): string => atomicClasses(el).join(' ');
