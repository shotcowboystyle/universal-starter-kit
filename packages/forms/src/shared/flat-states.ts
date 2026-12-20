/* oxlint-disable anti-slop/no-unsafe-dictionary-type, anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-runtime-typeof, anti-slop/no-known-value-widening -- this module rewrites arbitrary Tamagui props bags: values are any style value, handler or child by design, and typeof is how a style value's shape (clause string, object form, base) is told apart */
/**
 * Tamagui v3 dropped the `hoverStyle` / `pressStyle` / `enterStyle` / …
 * pseudo-style objects: a state is now a clause on the style prop itself
 * (`bg="a hover:b"`, or the object form `bg={{ default: 'a', hover: 'b' }}`).
 * The house knobs still hand state fragments over as objects, so
 * `flattenStateStyles` folds a props bag that carries them into the object
 * form. A state-only value (no base) keeps the lower tier's base, same as a
 * v2 pseudo object did.
 *
 * Fold the WHOLE merged bag once: two folded spreads would each own the full
 * prop value, so a later one would drop the earlier one's base.
 *
 * Keys left `undefined` after the merge are dropped: v2 skipped an undefined
 * style prop, while v3 treats it as set and wipes the styled base under it.
 */
const STATE_KEYS = {
  hoverStyle: 'hover',
  pressStyle: 'press',
  focusStyle: 'focus',
  focusVisibleStyle: 'focus-visible',
  focusWithinStyle: 'focus-within',
  enterStyle: 'enter',
  exitStyle: 'exit',
} as const;

type StateKey = keyof typeof STATE_KEYS;

const WHITESPACE = /\s+/u;
/** A `modifier:value` clause somewhere in the string (`'0 focus:2px'`, `'focus-visible:0px'`). */
const CLAUSE = /(?:^|\s)[a-z@][\w/-]*:[^\s(]/u;

const isStateKey = (key: string): key is StateKey => Object.hasOwn(STATE_KEYS, key);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFlatStateObject = (value: unknown): value is Record<string, unknown> =>
  isPlainObject(value) && ('default' in value || Object.values(STATE_KEYS).some((m) => m in value));

/** A clause string (`'a hover:b'`) or flat object as its object form; anything else is the base. */
const toFlatObject = (value: unknown): Record<string, unknown> => {
  if (value === undefined) {
    return {};
  }
  if (isFlatStateObject(value)) {
    return { ...value };
  }
  if (typeof value === 'string' && CLAUSE.test(value)) {
    const flat: Record<string, unknown> = {};
    for (const part of value.trim().split(WHITESPACE)) {
      const colon = part.lastIndexOf(':');
      if (colon === -1) {
        flat.default = part;
      } else {
        flat[part.slice(0, colon)] = part.slice(colon + 1);
      }
    }
    return flat;
  }
  return { default: value };
};

type WithoutStates<T> = Omit<T, StateKey>;

export const flattenStateStyles = <const T extends object>(props: T): WithoutStates<T> => {
  const out: Record<string, unknown> = {};
  const states: [string, Record<string, unknown>][] = [];
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) {
      continue;
    }
    if (!isStateKey(key)) {
      out[key] = value;
    } else if (isPlainObject(value)) {
      states.push([STATE_KEYS[key], value]);
    }
  }
  for (const [modifier, fragment] of states) {
    for (const [prop, value] of Object.entries(fragment)) {
      if (value !== undefined) {
        out[prop] = { ...toFlatObject(out[prop]), [modifier]: value };
      }
    }
  }
  // SAFETY: every non-state key is copied through; a folded key's value is the
  // flat-object form, which every Tamagui style prop accepts alongside the base value type.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fromEntries-style rebuild erases the key types
  return out as WithoutStates<T>;
};

const isStateValue = (value: unknown): boolean =>
  (typeof value === 'string' && CLAUSE.test(value)) || isFlatStateObject(value);

const isBaseValue = (value: unknown): boolean => typeof value === 'string' || typeof value === 'number';

/**
 * Fold several props bags in order, the way v2 layered them: each layer is
 * folded on its own, then merged per prop. A later plain value replaces only
 * the base (`default`) and keeps earlier hover/press states, as a v2
 * `backgroundColor` left an earlier `hoverStyle` alone; a later clause or
 * object form replaces only the states it names, so a consumer's
 * `bg="hover:transparent"` beats a default `hoverStyle`. A single merged bag
 * cannot express that: its state objects always land after every base.
 */
/** Props any layer styles per state (the keys inside its `hoverStyle` / `pressStyle` / … objects). */
const collectStateProps = (layers: readonly object[]): Set<string> => {
  const stateProps = new Set<string>();
  for (const layer of layers) {
    for (const [key, value] of Object.entries(layer)) {
      if (isStateKey(key) && isPlainObject(value)) {
        for (const prop of Object.keys(value)) {
          stateProps.add(prop);
        }
      }
    }
  }
  return stateProps;
};

export const foldStateLayers = (...input: readonly (object | null | undefined)[]): Record<string, unknown> => {
  // Like object spread, an absent layer contributes nothing.
  const layers = input.filter((layer): layer is object => layer != null);
  // Only props some layer styles per state merge by layer; everything else
  // (children, aria-*, handlers, unrelated style props) is plain last-wins.
  const stateProps = collectStateProps(layers);
  const out: Record<string, unknown> = {};
  for (const layer of layers) {
    for (const [key, value] of Object.entries(flattenStateStyles(layer))) {
      if (!stateProps.has(key)) {
        out[key] = value;
      } else if (isStateValue(value)) {
        // An absent key reads undefined, which toFlatObject turns into {}.
        out[key] = { ...toFlatObject(out[key]), ...toFlatObject(value) };
      } else if (isBaseValue(value) && key in out) {
        out[key] = { ...toFlatObject(out[key]), default: value };
      } else {
        out[key] = value;
      }
    }
  }
  return out;
};

/** The value one state clause of a style prop sets (`'focus-visible'` of `'0 focus-visible:2px'` → `'2px'`). */
export const stateClauseValue = (value: unknown, modifier: string): unknown => toFlatObject(value)[modifier];
