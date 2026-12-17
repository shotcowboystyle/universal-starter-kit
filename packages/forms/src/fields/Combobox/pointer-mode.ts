export interface Pointer {
  x: number;
  y: number;
}

/**
 * A pointer move hands the highlight back from the keyboard only when the
 * cursor really moved and the last key step is old enough that the move is not
 * just the list scrolling under a still cursor.
 */
export const resumesPointerMode = (
  last: Pointer | null,
  next: Pointer,
  sinceKeyboardStepMs: number,
  graceMs: number,
): boolean => last !== null && (next.x !== last.x || next.y !== last.y) && sinceKeyboardStepMs >= graceMs;
