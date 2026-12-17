/**
 * A guarded `structuredClone`, because dagre needs one and two of this
 * package's three layout realms do not have it.
 *
 * FOUND BY RUNNING THE ARTEFACT, not by reading a changelog.
 * `worker.generated.test.ts` evaluates the bundled worker in a synthetic
 * worker scope and drives a real layout through it; the first run came back
 * `{"t":"error","message":"structuredClone is not defined"}`. dagre 3.1.1 calls
 * it twice — once in `graphlib`'s JSON writer, and once on the POSITIONING hot
 * path (`positionX`'s balance step), which every `layout()` call reaches.
 *
 * Where it is missing:
 *
 *  - **Hermes.** React Native 0.83.2 ships an implementation at
 *    `src/private/webapis/structuredClone/structuredClone.js` and installs it
 *    as a global from nowhere — nothing in `Libraries/Core` imports it. So the
 *    `hermes-inline` runner, which design §8 makes a first-class runner and
 *    not a fallback, would throw on the first tidy on device. That is the
 *    failure this file exists to prevent, and it is exactly the kind that a
 *    green web suite hides.
 *  - **Older WebViews.** `structuredClone` is Safari 15.4 / iOS 15.4 and
 *    Chrome 98. A WKWebView below that parses the worker fine and dies on the
 *    first layout, which is the worst shape of failure this package has.
 *
 * WHAT IT CLONES. Only what dagre asks of it: plain objects, arrays, `Map`,
 * `Set`, `Date`, `RegExp` and primitives, with cycles preserved. Not transfer
 * lists, not `ArrayBuffer`, not `Blob`, not `Error`. A value outside that set
 * throws, the way the real algorithm throws `DataCloneError` — inventing a
 * silent shallow copy for a case dagre never produces would be a worse lie
 * than a loud refusal.
 *
 * It installs on `globalThis` ONLY when the global is absent, so a real engine
 * implementation always wins and nothing here shadows the platform.
 */

/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-known-value-widening, anti-slop/no-object-parameters, anti-slop/no-runtime-typeof, anti-slop/no-unsafe-dictionary-type -- a structuredClone polyfill takes and returns arbitrary values; `typeof` is how the algorithm classifies them */

type CloneCache = Map<unknown, unknown>;

/** Clones one nested value; each container helper is handed it so the mutual recursion stays one-way. */
type CloneStep = (value: unknown) => unknown;

const cloneArray = (value: readonly unknown[], seen: CloneCache, step: CloneStep): unknown[] => {
  const out: unknown[] = Array.from({ length: value.length });
  seen.set(value, out);
  for (let index = 0; index < value.length; index += 1) {
    out[index] = step(value[index]);
  }
  return out;
};

const cloneMap = (value: ReadonlyMap<unknown, unknown>, seen: CloneCache, step: CloneStep): Map<unknown, unknown> => {
  const out = new Map<unknown, unknown>();
  seen.set(value, out);
  for (const [key, item] of value) {
    out.set(step(key), step(item));
  }
  return out;
};

const cloneSet = (value: ReadonlySet<unknown>, seen: CloneCache, step: CloneStep): Set<unknown> => {
  const out = new Set<unknown>();
  seen.set(value, out);
  for (const item of value) {
    out.add(step(item));
  }
  return out;
};

const clonePlainObject = (value: object, seen: CloneCache, step: CloneStep): Record<string, unknown> => {
  const prototype = Reflect.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`structuredClone: ${prototype?.constructor?.name ?? 'object'} could not be cloned.`);
  }

  const out: Record<string, unknown> = {};
  seen.set(value, out);
  for (const [key, item] of Object.entries(value)) {
    out[key] = step(item);
  }
  return out;
};

const cloneObject = (value: object, seen: CloneCache, step: CloneStep): unknown => {
  if (value instanceof Date) {
    return new Date(value);
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  if (Array.isArray(value)) {
    return cloneArray(value, seen, step);
  }
  if (value instanceof Map) {
    return cloneMap(value, seen, step);
  }
  if (value instanceof Set) {
    return cloneSet(value, seen, step);
  }
  return clonePlainObject(value, seen, step);
};

const cloneInto = (value: unknown, seen: CloneCache): unknown => {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'function') {
      throw new TypeError('structuredClone: a function could not be cloned.');
    }
    return value;
  }
  const cached = seen.get(value);
  if (cached !== undefined) {
    return cached;
  }
  return cloneObject(value, seen, (item) => cloneInto(item, seen));
};

/** The shim itself, exported so a spec can drive it without touching a global. */
export const cloneStructured = <T>(value: T): T =>
  // SAFETY: cloneInto returns a deep copy with the same structure as its input,
  // or throws for a value it cannot clone.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the recursive cloner is untyped; the copy mirrors T
  cloneInto(value, new Map()) as T;

interface CloneCapableGlobal {
  structuredClone?: <T>(value: T) => T;
}

/**
 * Idempotent and cheap: one `typeof` on the happy path, which is every browser
 * and every worker made this decade. Called at the top of `layoutWithDagre`
 * rather than as a module side effect so nothing depends on import ORDER —
 * a formatter that reorders two imports must not be able to break a runtime.
 */
export const ensureStructuredClone = (): void => {
  // SAFETY: CloneCapableGlobal only declares an optional `structuredClone`,
  // which is checked with typeof before it is relied on.
  const scope = globalThis as CloneCapableGlobal;
  if (typeof scope.structuredClone === 'function') {
    return;
  }
  scope.structuredClone = cloneStructured;
};
