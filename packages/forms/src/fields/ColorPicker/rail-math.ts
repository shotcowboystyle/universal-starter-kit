// Pure pointer/keyboard math for the color rails and preset swatch grid.

export interface Measurable {
  getBoundingClientRect?: () => DOMRect;
  measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void;
}

type GeometryApply = (x: number, y: number, width: number, height: number) => void;

/** Web: pointer offset inside the node's bounding rect; native: measureInWindow. */
export const readPointerGeometry = (
  node: Measurable | null,
  clientX: number,
  clientY: number,
  apply: GeometryApply,
): void => {
  const rect = node?.getBoundingClientRect?.();
  if (rect) {
    apply(clientX - rect.left, clientY - rect.top, rect.width, rect.height);
    return;
  }
  node?.measureInWindow?.((left, top, width, height) => {
    apply(clientX - left, clientY - top, width, height);
  });
};

/** Ratio (0..1) of a pointer position along a rail span; null for a collapsed span. */
export const ratioAlongSpan = (pos: number, span: number, wrap = false): number | null => {
  if (span <= 0) {
    return null;
  }
  const next = Math.max(0, Math.min(pos, span)) / span;
  return wrap ? next % 1 : next;
};

type RailKeyTarget = (ratio: number, step: number, wrap?: boolean) => number;

const RAIL_KEY_TARGETS = new Map<string, RailKeyTarget>([
  ['ArrowRight', (ratio, step) => ratio + step],
  ['ArrowDown', (ratio, step) => ratio + step],
  ['ArrowLeft', (ratio, step) => ratio - step],
  ['ArrowUp', (ratio, step) => ratio - step],
  ['Home', () => 0],
  ['End', (_ratio, _step, wrap) => (wrap ? 0 : 1)],
]);

/** Next rail ratio for a key press (Shift = 10 steps); null when the key is not a rail key. */
export const nextRatioForKey = (
  key: string,
  shiftKey: boolean,
  ratio: number,
  valueMax: number,
  wrap = false,
): number | null => {
  const target = RAIL_KEY_TARGETS.get(key)?.(ratio, (shiftKey ? 10 : 1) / valueMax, wrap);
  if (target === undefined) {
    return null;
  }
  return wrap ? ((target % 1) + 1) % 1 : Math.max(0, Math.min(1, target));
};

type PresetKeyTarget = (index: number, cols: number, count: number) => number;

const PRESET_KEY_TARGETS = new Map<string, PresetKeyTarget>([
  ['ArrowRight', (index) => index + 1],
  ['ArrowLeft', (index) => index - 1],
  ['ArrowDown', (index, cols) => index + cols],
  ['ArrowUp', (index, cols) => index - cols],
  ['Home', () => 0],
  ['End', (_index, _cols, count) => count - 1],
]);

/** Swatch index a key press moves to (unclamped); null when the key is not a grid key. */
export const presetTargetIndex = (key: string, index: number, cols: number, count: number): number | null =>
  PRESET_KEY_TARGETS.get(key)?.(index, cols, count) ?? null;
