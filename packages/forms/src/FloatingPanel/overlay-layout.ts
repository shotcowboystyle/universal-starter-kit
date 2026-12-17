import { OVERLAY_ANCHOR_GAP, OVERLAY_ATTACH_GAP } from '@repo/theme';
import type { RefObject } from 'react';
import { isWeb } from 'tamagui';

import { growPanelBox } from './panel-grow';
import type { PanelGrowRefs } from './panel-grow';
import { pointOpensUp, pointPanelLeft, referenceCornerPoint } from './point-anchor';
import type { PanelPoint } from './point-anchor';
import { parsePx, panelViewportPadding } from './use-floating-panel';

const willChangeCaptures = /transform|perspective|filter/u;
const containCaptures = /paint|layout|strict|content/u;

const isSet = (value: string | undefined, initial: string): boolean =>
  value !== undefined && value !== '' && value !== initial;

const capturesFixedChildren = (cs: CSSStyleDeclaration): boolean => {
  const styled = [
    [cs.transform, 'none'],
    [cs.perspective, 'none'],
    [cs.filter, 'none'],
    [cs.backdropFilter, 'none'],
    [cs.containerType, 'normal'],
  ] as const;
  return (
    styled.some(([value, initial]) => isSet(value, initial)) ||
    willChangeCaptures.test(cs.willChange) ||
    containCaptures.test(cs.contain)
  );
};

/**
 * Viewport origin of the box a `position: fixed` panel is laid out against.
 * The top/left math is in viewport coordinates, which is only right while that
 * box is the viewport. An ancestor with a transform, filter, perspective,
 * paint containment or container query becomes the containing block instead.
 * PanelPortal lifts the panel out of scroll views, but a panel hosted in a
 * transformed dialog still lays out against that dialog. A `display: contents`
 * node has no box, so its computed `contain` (Tamagui's theme span) is ignored.
 */
const fixedContainingBlockOrigin = (element: HTMLElement) => {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const cs = getComputedStyle(node);
    if (cs.display === 'contents') {
      continue;
    }
    if (capturesFixedChildren(cs)) {
      const rect = node.getBoundingClientRect();
      return {
        top: rect.top + node.clientTop - node.scrollTop,
        left: rect.left + node.clientLeft - node.scrollLeft,
      };
    }
  }
  return { top: 0, left: 0 };
};

export const isRtl = (): boolean =>
  isWeb && typeof document !== 'undefined' && document.documentElement.getAttribute('dir') === 'rtl';

export interface PointPlacementState {
  dropup: boolean;
  alignEnd: boolean;
}

export interface OverlayStyle {
  top: number;
  left?: number;
  maxHeight: number;
}

export const pointPlacementName = ({ dropup, alignEnd }: PointPlacementState): string => {
  const vertical = dropup ? 'top' : 'bottom';
  const horizontal = alignEnd ? 'end' : 'start';
  return `${vertical}-${horizontal}`;
};

export const panelTransformOrigin = (placement: string): string => {
  const rtl = isRtl();
  const atStart = !placement.endsWith('end');
  const originX = atStart === !rtl ? 'left' : 'right';
  const originY = placement.startsWith('top') ? 'bottom' : 'top';
  return `${originY} ${originX}`;
};

/** Refs the overlay layout pass reads and records into. */
export interface OverlayRefs {
  overlayStyleRef: RefObject<OverlayStyle | null>;
  pointPlacementRef: RefObject<PointPlacementState | null>;
  anchorPointRef: RefObject<PanelPoint | null>;
  initializingRef: RefObject<boolean>;
  growRefs: PanelGrowRefs;
}

const measureTotalContentHeight = (element: HTMLElement): number => {
  const cs = getComputedStyle(element);
  const borders = (parsePx(cs.borderTopWidth) || 0) + (parsePx(cs.borderBottomWidth) || 0);
  return element.scrollHeight + borders;
};

/** Lays a context-menu panel out at its point: start edge on the pointer, flipping at the viewport edges. */
const placeAtPoint = ({
  element,
  point,
  containingBlock,
  totalContentHeight,
  pointPlacementRef,
}: {
  element: HTMLElement;
  point: PanelPoint;
  containingBlock: { top: number; left: number };
  totalContentHeight: number;
  pointPlacementRef: RefObject<PointPlacementState | null>;
}) => {
  const bounds = {
    top: panelViewportPadding,
    left: panelViewportPadding,
    right: (document.documentElement.clientWidth || window.innerWidth) - panelViewportPadding,
    bottom: window.innerHeight - panelViewportPadding,
  };
  // Measured at the viewport's left edge: a fixed box near the right edge
  // shrinks to the room left of it, and that is not the menu's width.
  // offsetWidth, not the client rect: the opening frame is scaled 0.96.
  element.style.left = `${-containingBlock.left}px`;
  const { left, alignEnd } = pointPanelLeft(point, element.offsetWidth, bounds, isRtl());
  const cssLeft = left - containingBlock.left;
  element.style.left = `${cssLeft}px`;
  const dropup =
    pointPlacementRef.current?.dropup ?? pointOpensUp(point, totalContentHeight, bounds, OVERLAY_ANCHOR_GAP);
  pointPlacementRef.current = { dropup, alignEnd };
  return { cssLeft, isDropup: dropup };
};

interface BoxInput {
  isDropup: boolean;
  aboveBottom: number;
  belowTop: number;
  viewportHeight: number;
  totalContentHeight: number;
}

/** Fill mode: the largest box the viewport allows, never below a 120px floor. */
const fillBox = ({ isDropup, aboveBottom, belowTop, viewportHeight, totalContentHeight }: BoxInput) => {
  const available = isDropup ? aboveBottom - panelViewportPadding : viewportHeight - belowTop - panelViewportPadding;
  let fillHeight = Math.min(totalContentHeight, Math.max(0, available));
  fillHeight = Math.max(Math.min(120, Math.max(0, available)), fillHeight);
  return { top: isDropup ? aboveBottom - fillHeight : belowTop, height: fillHeight };
};

/** Grow mode: pin to the trigger-side edge, then let scrolling grow the box. */
const growBox = (
  growRefs: PanelGrowRefs,
  { isDropup, aboveBottom, belowTop, viewportHeight, totalContentHeight }: BoxInput,
) => {
  const idealTop = isDropup ? aboveBottom - totalContentHeight : belowTop;
  const idealBottom = idealTop + totalContentHeight;
  const pinnedTop = Math.max(panelViewportPadding, idealTop);
  const pinnedBottom = Math.min(viewportHeight - panelViewportPadding, idealBottom);
  return growPanelBox(growRefs, {
    pinnedTop,
    pinnedHeight: Math.max(120, pinnedBottom - pinnedTop),
    viewportHeight,
    totalContentHeight,
    isDropup,
  });
};

const commitOverlayStyle = (
  element: HTMLElement,
  next: OverlayStyle,
  overlayStyleRef: RefObject<OverlayStyle | null>,
) => {
  const cached = overlayStyleRef.current;
  if (cached && cached.top === next.top && cached.left === next.left && cached.maxHeight === next.maxHeight) {
    return;
  }
  element.style.top = `${next.top}px`;
  element.style.maxHeight = `${next.maxHeight}px`;
  element.style.height = '';
  overlayStyleRef.current = next;
  void element.offsetHeight;
};

export interface RepositionInput {
  element: HTMLElement;
  trigger: HTMLElement;
  refs: OverlayRefs;
  isFill: boolean;
  isContextMenu: boolean;
  placement: string;
  /** CSS transition restored once the first layout pass has landed. */
  liveTransition: string;
  updateArrows: (element: HTMLElement) => void;
}

/** One layout pass over the shared overlay refs (fill and grow modes). */
export const repositionOverlayElement = ({
  element,
  trigger,
  refs,
  isFill,
  isContextMenu,
  placement,
  liveTransition,
  updateArrows,
}: RepositionInput) => {
  const { growRefs, initializingRef } = refs;
  const isInitial = initializingRef.current;
  if (isInitial) {
    element.style.transition = 'none';
  }
  if (growRefs.pinnedTopRef.current === 0 && growRefs.pinnedHeightRef.current === 0) {
    element.scrollTop = 0;
  }

  const point = isContextMenu ? (refs.anchorPointRef.current ?? referenceCornerPoint(trigger, isRtl())) : null;
  const triggerBounds = point === null ? trigger.getBoundingClientRect() : { top: point.y, bottom: point.y };
  const totalContentHeight = measureTotalContentHeight(element);
  const containingBlock = fixedContainingBlockOrigin(element);
  const placed: { cssLeft?: number; isDropup: boolean } =
    point === null
      ? { isDropup: placement.startsWith('top') }
      : placeAtPoint({
          element,
          point,
          containingBlock,
          totalContentHeight,
          pointPlacementRef: refs.pointPlacementRef,
        });
  // Cover ruling: the panel ATTACHES to the trigger it was opened
  // from. `OVERLAY_ATTACH_GAP` is 0, so the panel's top edge coincides with
  // the trigger's bottom edge (and its bottom with the trigger's top when
  // dropping up) instead of floating 4px clear of it. A context menu opened
  // at a point is a FREE overlay and keeps `OVERLAY_ANCHOR_GAP` from it.
  const gap = point === null ? OVERLAY_ATTACH_GAP : OVERLAY_ANCHOR_GAP;
  const boxInput: BoxInput = {
    isDropup: placed.isDropup,
    aboveBottom: triggerBounds.top - gap,
    belowTop: triggerBounds.bottom + gap,
    viewportHeight: window.innerHeight,
    totalContentHeight,
  };
  const box = isFill ? fillBox(boxInput) : growBox(growRefs, boxInput);

  commitOverlayStyle(
    element,
    { top: box.top - containingBlock.top, left: placed.cssLeft, maxHeight: box.height },
    refs.overlayStyleRef,
  );

  initializingRef.current = false;
  void element.offsetHeight;
  if (isInitial) {
    element.style.transition = liveTransition;
  }
  requestAnimationFrame(() => {
    updateArrows(element);
    requestAnimationFrame(() => {
      updateArrows(element);
    });
  });
};
