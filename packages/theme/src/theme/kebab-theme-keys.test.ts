import { describe, expect, it } from 'vitest';

import { kebabThemeKey, withKebabThemeKeys } from './kebab-theme-keys';

describe(withKebabThemeKeys, () => {
  it('aliases camelCase keys to the kebab names tamagui v3 asks for', () => {
    // Without the alias v3 painted `border-color: border-color` (an invalid
    // declaration the browser drops), so borders fell back to currentColor.
    const themes = withKebabThemeKeys({ light: { borderColor: '#eee', backgroundHover: '#fafafa', color11: '#333' } });
    expect(themes.light).toStrictEqual({
      'border-color': '#eee',
      borderColor: '#eee',
      'background-hover': '#fafafa',
      backgroundHover: '#fafafa',
      'color-11': '#333',
      color11: '#333',
    });
  });

  it('keeps an existing kebab key over the generated alias', () => {
    expect(withKebabThemeKeys({ t: { 'border-color': 'a', borderColor: 'b' } }).t['border-color']).toBe('a');
  });

  it('converts multi-hump names', () => {
    expect(kebabThemeKey('borderColorHover')).toBe('border-color-hover');
  });
});
