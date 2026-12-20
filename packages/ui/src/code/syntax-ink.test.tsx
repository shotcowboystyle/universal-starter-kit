/**
 * Every shiki surface (CodeBlock, MDXCodeBlock, markdown CodeBlock,
 * CodeEditorField) tokenizes through useShikiTokens and paints through
 * HighlightedCode. By default the ink is a theme token in either scheme, so
 * the span paints the token's variable (`var(--syntaxPurple)`), not a hex
 * (`#D73A49`) that no scheme or knob can reach.
 */

import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
import { createDefaultThemeConfig } from '@repo/theme';
import { cleanup, render, waitFor } from '@testing-library/react';
import { TamaguiProvider } from 'tamagui';
import { afterEach, describe, expect, it } from 'vitest';

import { HighlightedCode } from './HighlightedCode';
import { useShikiTokens } from './Highlighter';

const houseConfig = createDefaultThemeConfig();
/** The color a span paints, read from the injected atomic rules. */
const inkOf = (span: Element | undefined) => (span ? paintedDecl(span, 'color') : undefined);

const Probe = ({ code, language, theme }: { code: string; language: string; theme?: string }) => {
  const tokens = useShikiTokens(code, language, theme);
  return <HighlightedCode tokens={tokens}>{code}</HighlightedCode>;
};

const tokenSpan = (container: HTMLElement, text: string) => {
  const matches = [...container.querySelectorAll('span')].filter((span) => span.textContent === text);
  return matches.find((span) => !matches.some((other) => other !== span && span.contains(other)));
};

describe('shiki ink is a theme token in both schemes', () => {
  afterEach(cleanup);

  it.each(['light', 'dark'] as const)(
    '%s: keyword, string and comment take the held tokens',
    async (scheme) => {
      const { container } = render(
        <TamaguiProvider
          config={houseConfig.tamagui}
          defaultTheme={scheme}
          disableInjectCSS>
          <Probe
            code={'// note\nconst greeting = "hi";'}
            language="typescript"
          />
        </TamaguiProvider>,
      );
      await waitFor(
        () => {
          expect(inkOf(tokenSpan(container, 'const'))).toBe('var(--syntaxPurple)');
        },
        {
          timeout: 30_000,
        },
      );
      expect(inkOf(tokenSpan(container, '"hi"'))).toBe('var(--syntaxGreen)');
      expect(inkOf(tokenSpan(container, '// note'))).toBe('var(--color11)');
    },
    35_000,
  );
});
