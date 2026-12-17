const ARROW_KEY_DELTAS = new Map([
  ['ArrowLeft', -1],
  ['ArrowRight', 1],
  ['ArrowUp', -7],
  ['ArrowDown', 7],
]);

/** Days to move the focused calendar cell for an arrow key; 0 for any other key. */
export const arrowKeyDelta = (key?: string): number => ARROW_KEY_DELTAS.get(key ?? '') ?? 0;
