import { describe, expect, it } from 'vitest';

import { legacyHueThemes } from './legacy-stock-themes';

// Expected values are @tamagui/themes@2.7.6's own, read from the package.
describe('stock hue themes frozen from v2', () => {
  it('rebuilds every stock hue theme the v2 set shipped', () => {
    const hues = ['orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
    const names = ['light', 'dark'].flatMap((scheme) =>
      hues.flatMap((hue) => ['', '_alt1', '_alt2', '_active'].map((variant) => `${scheme}_${hue}${variant}`)),
    );
    expect(Object.keys(legacyHueThemes).toSorted()).toStrictEqual(names.toSorted());
  });

  it('reproduces the stock light_red exactly', () => {
    expect(legacyHueThemes.light_red).toStrictEqual({
      color1: 'hsl(359, 100%, 99.4%)',
      color2: 'hsl(359, 100%, 98.6%)',
      color3: 'hsl(360, 100%, 96.8%)',
      color4: 'hsl(360, 97.9%, 94.8%)',
      color5: 'hsl(360, 90.2%, 91.9%)',
      color6: 'hsl(360, 81.7%, 87.8%)',
      color7: 'hsl(359, 69.5%, 74.3%)',
      color8: 'hsl(358, 75.0%, 59.0%)',
      color9: 'hsl(358, 69.4%, 55.2%)',
      color10: 'hsl(358, 65.0%, 48.7%)',
      color11: 'hsl(354, 50.0%, 14.6%)',
      color12: 'hsl(0, 0%, 9.0%)',
      background: 'hsl(359, 100%, 98.6%)',
      backgroundHover: 'hsl(360, 100%, 96.8%)',
      backgroundPress: 'hsl(360, 97.9%, 94.8%)',
      backgroundFocus: 'hsl(360, 90.2%, 91.9%)',
      backgroundStrong: 'hsl(359, 100%, 99.4%)',
      backgroundTransparent: 'hsla(359, 100%, 99.4%, 0)',
      color: 'hsl(0, 0%, 9.0%)',
      colorHover: 'hsl(354, 50.0%, 14.6%)',
      colorPress: 'hsl(0, 0%, 9.0%)',
      colorFocus: 'hsl(354, 50.0%, 14.6%)',
      colorTransparent: 'hsla(354, 50.0%, 14.6%, 0)',
      borderColor: 'hsl(360, 97.9%, 94.8%)',
      borderColorHover: 'hsl(360, 90.2%, 91.9%)',
      borderColorFocus: 'hsl(360, 97.9%, 94.8%)',
      borderColorPress: 'hsl(360, 97.9%, 94.8%)',
      placeholderColor: 'hsl(358, 69.4%, 55.2%)',
    });
  });

  it('applies the soften masks per scheme', () => {
    expect(legacyHueThemes.dark_blue_alt1?.background).toBe('hsl(214, 59.4%, 15.3%)');
    expect(legacyHueThemes.light_orange_active?.borderColor).toBe('hsl(24, 94.5%, 64.3%)');
    expect(legacyHueThemes.light_orange_active).not.toHaveProperty('color');
  });
});
