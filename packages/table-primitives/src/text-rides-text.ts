/**
 * Text rides text (catalog arm) — the single wrap-and-coalesce helper for
 * child slots that render into Views. Lives in table-primitives (the lowest
 * layer) and is re-exported by forms/ui; markdown and forms Button import it
 * directly. The singleton auto-wrap misses
 * `{label}{cond ? suffix : ""}` (TWO string children), which web renders and
 * native rejects ("Text strings must be rendered within a <Text> component"),
 * silently dropping the label. Each run of adjacent bare string/number
 * children coalesces into one concatenated label handed to the slot's own
 * Text wrapper; element children pass through untouched, order preserved.
 */

import type { ReactNode } from 'react';
import { Children } from 'react';

/** Bare string/number children are legal only inside Text. */
export const isBareTextChild = (child: unknown): child is string | number =>
  typeof child === 'string' || typeof child === 'number';

const coalesceBareTextRuns = (
  children: ReturnType<typeof Children.toArray>,
  renderLabel: (label: string, key: string) => ReactNode,
): ReactNode[] => {
  const out: ReactNode[] = [];
  let run: string | null = null;
  let runIndex = 0;
  const flushRun = () => {
    if (run !== null && run !== '') {
      out.push(renderLabel(run, `lc50-run-${runIndex}`));
      runIndex += 1;
    }
    run = null;
  };
  for (const child of children) {
    if (isBareTextChild(child)) {
      run = (run ?? '') + String(child);
    } else {
      flushRun();
      out.push(child);
    }
  }
  flushRun();
  return out;
};

/**
 * Wrap ALL bare string/number children of a View-rendering slot: singleton
 * strings/numbers and runs inside arrays go through `renderLabel` (the slot's
 * Text wrapper); pure-element children return unchanged.
 */
export const wrapBareTextChildren = (
  children: ReactNode,
  renderLabel: (label: string, key?: string) => ReactNode,
): ReactNode => {
  // oxlint-disable-next-line anti-slop/no-known-value-widening -- shared guard is exported with an `unknown` parameter; its signature must not change
  if (isBareTextChild(children)) {
    return renderLabel(String(children));
  }
  if (Array.isArray(children)) {
    // oxlint-disable-next-line react/no-react-children -- toArray flattens nested arrays and assigns the keys the label runs rely on
    const flattened = Children.toArray(children);
    if (flattened.some(isBareTextChild)) {
      return coalesceBareTextRuns(flattened, renderLabel);
    }
  }
  return children;
};
