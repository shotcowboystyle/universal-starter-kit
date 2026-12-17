import { panelViewportPadding } from '../../FloatingPanel';
import { growPanelBox } from '../../FloatingPanel/panel-grow';
import type { PanelGrowRefs } from '../../FloatingPanel/panel-grow';
import { verticalBorderHeight } from '../vertical-border-height';

import { alignRowOverTrigger, idealOverlayTop, pinnedExtent } from './select-overlay';
import type { OverlayStyle } from './select-types';

interface PlaceSelectOverlayInput {
  dropdown: HTMLElement;
  trigger: HTMLElement;
  selectedItem: HTMLElement;
  selectedIndex: number;
  isDropup: boolean;
  growRefs: PanelGrowRefs;
  overlayStyle: { current: OverlayStyle | null };
  /** Counts scrolls this pass causes, so the scroll handler can tell them from the user's. */
  programmaticScroll: { current: number };
}

/** Writes the pinned box to the panel element unless it already holds exactly that box. */
const writePinnedBox = (el: HTMLElement, cache: { current: OverlayStyle | null }, box: OverlayStyle) => {
  const cached = cache.current;
  if (cached && cached.top === box.top && cached.maxHeight === box.maxHeight) {
    return;
  }
  el.style.top = `${box.top}px`;
  el.style.maxHeight = `${box.maxHeight}px`;
  el.style.height = '';
  cache.current = box;
  void el.offsetHeight;
};

/** Pins the panel over its trigger with the selected row aligned on it, growing it when the user scrolled past an edge. */
export const placeSelectOverlay = ({
  dropdown,
  trigger,
  selectedItem,
  selectedIndex,
  isDropup,
  growRefs,
  overlayStyle,
  programmaticScroll,
}: PlaceSelectOverlayInput) => {
  if (growRefs.pinnedTopRef.current === 0 && growRefs.pinnedHeightRef.current === 0) {
    programmaticScroll.current += 1;
    dropdown.scrollTop = 0;
  }

  const triggerBounds = trigger.getBoundingClientRect();
  const viewportHeight = window.innerHeight;
  const totalContentHeight = dropdown.scrollHeight + verticalBorderHeight(getComputedStyle(dropdown));

  const { pinnedTop, pinnedHeight } = pinnedExtent({
    idealTop: idealOverlayTop({
      hasSelection: selectedIndex >= 0,
      isDropup,
      triggerTop: triggerBounds.top,
      triggerBottom: triggerBounds.bottom,
      itemOffsetTop: selectedItem.offsetTop,
      totalContentHeight,
    }),
    totalContentHeight,
    viewportHeight,
    viewportPadding: panelViewportPadding,
  });
  const { top, height } = growPanelBox(growRefs, {
    pinnedTop,
    pinnedHeight,
    viewportHeight,
    totalContentHeight,
    isDropup,
  });
  writePinnedBox(dropdown, overlayStyle, { top, maxHeight: height });

  const grown = growRefs.grownRef.current || growRefs.growUpOnlyRef.current || growRefs.growDownOnlyRef.current;
  if (grown || selectedIndex < 0) {
    return;
  }
  const alignment = alignRowOverTrigger({
    top,
    itemOffsetTop: selectedItem.offsetTop,
    triggerTop: triggerBounds.top,
    scrollTop: dropdown.scrollTop,
    maxScrollTop: dropdown.scrollHeight - dropdown.clientHeight,
    totalContentHeight,
    viewportHeight,
    viewportPadding: panelViewportPadding,
  });
  if (alignment.scrollTo !== null) {
    programmaticScroll.current += 1;
    dropdown.scrollTop = alignment.scrollTo;
  }
  if (alignment.adjusted) {
    dropdown.style.top = `${alignment.adjusted.top}px`;
    dropdown.style.maxHeight = `${alignment.adjusted.maxHeight}px`;
    overlayStyle.current = alignment.adjusted;
  }
};
