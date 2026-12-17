interface NestedControl {
  px: number;
  hitSlop: { top: number; bottom: number; left: number; right: number };
  width: number;
  height: number;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
}

/** Splits the resolved `nestedControl` knob into its pixel size, hit slop and the box props. */
export const splitNestedControl = (nested: NestedControl) => {
  const { px, hitSlop, ...box } = nested;
  return { px, hitSlop, box };
};
