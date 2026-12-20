// A hump (`borderColor`) or a letter-digit step (`color5`, the v3 `color-5`).
const CAMEL_HUMP = /(?<=[a-z0-9])(?=[A-Z])|(?<=[a-zA-Z])(?=\d)/gu;

/** `borderColorHover` → `border-color-hover`, `color5` → `color-5`; other names come back unchanged. */
export const kebabThemeKey = (key: string): string => key.replace(CAMEL_HUMP, '-').toLowerCase();

/**
 * Tamagui v3 names theme values in kebab case (`border-color`,
 * `background-hover`) — its own components and the migrated call sites ask for
 * those names, and its built-ins read the ramp as `color-5` — while the v5
 * theme builders still emit camelCase keys and `color5`. An
 * unknown name is emitted verbatim (`border-color: border-color`), so every
 * camelCase key also gets its kebab alias, pointing at the same value. Existing
 * kebab keys win over generated aliases.
 */
export const withKebabThemeKeys = <V>(themes: Record<string, Record<string, V>>): Record<string, Record<string, V>> =>
  Object.fromEntries(
    Object.entries(themes).map(([name, theme]) => {
      const aliases = Object.fromEntries(
        Object.entries(theme).map(([key, value]) => [kebabThemeKey(key), value] as const),
      );
      return [name, { ...aliases, ...theme }];
    }),
  );
