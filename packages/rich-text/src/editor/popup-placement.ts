/**
 * Where a suggestion popup goes: under the caret, flipped above it when the
 * menu would run off the bottom and there is room above. Pure, so the geometry
 * is testable without a DOM.
 */

const MENU_GAP = 4;
const VIEWPORT_MARGIN = 8;

interface PlacementInput {
  /** The caret's bounding box, viewport coordinates. */
  rect: { left: number; top: number; bottom: number };
  /** The menu's height, already capped. */
  menuHeight: number;
  viewport: { width: number; height: number };
  popupWidth: number;
}

export const popupPlacement = ({ rect, menuHeight, viewport, popupWidth }: PlacementInput) => {
  const below = rect.bottom + MENU_GAP;
  const above = rect.top - menuHeight - MENU_GAP;
  const flip = below + menuHeight > viewport.height && above > 0;
  return {
    left: Math.min(rect.left, Math.max(VIEWPORT_MARGIN, viewport.width - popupWidth - VIEWPORT_MARGIN)),
    top: flip ? above : below,
  };
};
