/**
 * Test-only reader for what an element's Tamagui atomic classes paint.
 *
 * v2 class names encoded the value (`_h-44px`, `_btc-color10`), so tests
 * matched the class list. v3 hashes them (`_h-624230653`), and happy-dom's
 * `getComputedStyle` leaves `var(--token)` colors empty. This walks the
 * injected stylesheets instead and returns the declaration the element's own
 * classes set: the base rule, or the one under a state pseudo (`'hover'`,
 * `'focus-visible'`, …). Theme colors come back as `var(--color6)`.
 *
 * happy-dom drops some rule bodies it cannot parse (the `flex` shorthand), so
 * a missing value is `undefined`, never a guess.
 */
const isStyleRule = (rule: CSSRule): rule is CSSStyleRule => 'selectorText' in rule;

const hasChildRules = (rule: CSSRule): rule is CSSGroupingRule => 'cssRules' in rule;

const ownsRule = (rule: CSSStyleRule, classes: readonly string[], state: string | undefined): boolean => {
  const selector = rule.selectorText;
  const inState = state === undefined ? !selector.includes(':') : selector.includes(`:${state}`);
  return inState && classes.some((c) => selector.includes(`.${c}`));
};

export const paintedDecl = (node: Element, props: string | readonly string[], state?: string): string | undefined => {
  const names = [props].flat();
  const classes = [...node.classList];
  let found: string | undefined;
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (isStyleRule(rule)) {
        if (ownsRule(rule, classes, state)) {
          found = names.map((name) => rule.style.getPropertyValue(name)).findLast((v) => v !== '') ?? found;
        }
      } else if (hasChildRules(rule)) {
        visit(rule.cssRules);
      }
    }
  };
  for (const sheet of document.styleSheets) {
    visit(sheet.cssRules);
  }
  return found;
};
