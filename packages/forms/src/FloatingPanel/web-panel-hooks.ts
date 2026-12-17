import { useClick, useDismiss, useInteractions } from '@floating-ui/react';
import type { UIEvent } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import { isNestedPanelAction } from './nested-action';
import type { PanelActionEvent } from './nested-action';
import { isRtl, repositionOverlayElement } from './overlay-layout';
import type { OverlayStyle, PointPlacementState } from './overlay-layout';
import { applyPanelScroll, resetPanelGrow, usePanelGrowRefs } from './panel-grow';
import { contextMenuPoint } from './point-anchor';
import type { ContextMenuEventLike, PanelPoint } from './point-anchor';
import { panelTransition } from './use-floating-panel';
import type { UseFloatingPanelReturn } from './use-floating-panel';
import { focusTriggerOnPointerOpen, guardReferenceOpeners, useContentResizeReposition } from './web-panel-parts';

/** The mutable positioning state the web panel shares between its layout pass and its handlers. */
export const useOverlayRefs = (open: boolean) => {
  const overlayStyleRef = useRef<OverlayStyle | null>(null);
  const growRefs = usePanelGrowRefs();
  const keyboardOpenRef = useRef(false);
  const contentRef = useRef<HTMLElement | null>(null);
  const anchorPointRef = useRef<PanelPoint | null>(null);
  const pointPlacementRef = useRef<PointPlacementState | null>(null);
  const repositionFnRef = useRef<(() => void) | null>(null);

  const resetPosition = () => {
    overlayStyleRef.current = null;
    resetPanelGrow(growRefs);
    pointPlacementRef.current = null;
  };

  useEffect(() => {
    if (open) {
      return;
    }
    keyboardOpenRef.current = false;
    anchorPointRef.current = null;
  }, [open]);

  return {
    overlayStyleRef,
    growRefs,
    keyboardOpenRef,
    contentRef,
    anchorPointRef,
    pointPlacementRef,
    repositionFnRef,
    resetPosition,
  };
};

export type OverlayRefs = ReturnType<typeof useOverlayRefs>;

interface RepositionInput {
  panel: UseFloatingPanelReturn;
  refs: OverlayRefs;
  isFill: boolean;
  isContextMenu: boolean;
  open: boolean;
}

/** The imperative placer, kept current in `repositionFnRef` and re-run whenever the panel moves or its content resizes. */
export const useRepositionOverlay = ({ panel, refs, isFill, isContextMenu, open }: RepositionInput) => {
  const { refs: panelRefs, triggerRef, initializingRef, updateArrows, placement, knobProps } = panel;
  const { overlayStyleRef, pointPlacementRef, anchorPointRef, growRefs, repositionFnRef, contentRef } = refs;

  const repositionOverlay = useCallback(() => {
    const element = panelRefs.floating.current;
    const trig = triggerRef.current;
    if (!element || !trig) {
      return;
    }
    repositionOverlayElement({
      element,
      trigger: trig,
      refs: { overlayStyleRef, pointPlacementRef, anchorPointRef, initializingRef, growRefs },
      isFill,
      isContextMenu,
      placement,
      liveTransition: knobProps.transition === undefined ? 'none' : panelTransition,
      updateArrows,
    });
    // oxlint-disable-next-line react/preserve-manual-memoization -- the other inputs are refs, which are stable and read only when the callback runs
  }, [
    isFill,
    isContextMenu,
    placement,
    panelRefs,
    triggerRef,
    initializingRef,
    updateArrows,
    knobProps.transition,
    growRefs,
    overlayStyleRef,
    pointPlacementRef,
    anchorPointRef,
  ]);

  useLayoutEffect(() => {
    repositionFnRef.current = repositionOverlay;
  }, [repositionOverlay, repositionFnRef]);

  useLayoutEffect(() => {
    if (!open || !panel.mounted) {
      return;
    }
    repositionOverlay();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- panel.y changes when floating-ui moves the panel, which must trigger a re-measure
  }, [open, panel.mounted, repositionOverlay, panel.y]);

  useContentResizeReposition(open && panel.mounted && isFill, contentRef, repositionOverlay);

  return repositionOverlay;
};

/** Scroll handler for the panel list: arrow state, then grow-on-scroll. */
export const usePanelScrollHandler = (panel: UseFloatingPanelReturn, refs: OverlayRefs, isFill: boolean) => {
  const { updateArrows, initializingRef, arrowScrollDirRef } = panel;
  const { growRefs, repositionFnRef } = refs;
  return useCallback(
    (event: UIEvent) => {
      const el = event.target;
      if (!(el instanceof HTMLElement)) {
        return;
      }
      updateArrows(el);
      applyPanelScroll({
        element: el,
        isFill,
        initializing: initializingRef.current,
        arrowScrollDirRef,
        refs: growRefs,
        reposition: () => repositionFnRef.current?.(),
      });
    },
    [isFill, updateArrows, initializingRef, arrowScrollDirRef, growRefs, repositionFnRef],
  );
};

interface ReferenceInput {
  panel: UseFloatingPanelReturn;
  refs: OverlayRefs;
  open: boolean;
  disabled: boolean | undefined;
  isContextMenu: boolean;
  onOpenChange: (open: boolean) => void;
  repositionOverlay: () => void;
}

type ContextMenuEvent = ContextMenuEventLike & {
  preventDefault: () => void;
  nativeEvent?: ContextMenuEventLike;
};

/** Trigger props (click, dismiss, synthesized-click and context-menu openers) plus the floating props getter. */
export const usePanelInteractions = ({
  panel,
  refs,
  open,
  disabled,
  isContextMenu,
  onOpenChange,
  repositionOverlay,
}: ReferenceInput) => {
  const { keyboardOpenRef, anchorPointRef, resetPosition } = refs;
  const { initializingRef } = panel;
  const click = useClick(panel.context, {
    event: 'mousedown',
    enabled: !isContextMenu,
  });
  const dismiss = useDismiss(panel.context, {
    // Use 'click' instead of default 'pointerdown' so scrolling to the bottom
    // (e.g. via wheel/trackpad or scroll arrow hover) doesn't trigger outside-press.
    outsidePressEvent: 'click',
    // Disable ancestor scroll dismissal - we handle scroll locking ourselves
    // and don't want internal scroll at boundaries to close the panel.
    ancestorScroll: false,
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);

  // Same slot problem as the sheet branch, but only half of it lands here. The
  // POINTER path survives, because `useClick(..., { event: "mousedown" })`
  // listens on mousedown and Tamagui only stops the click. The KEYBOARD path
  // did not: activation arrives as the click Button synthesizes for Enter/Space,
  // which is swallowed at the Button, while floating-ui's own keydown
  // handler stands down on a button target expecting exactly that click.
  //
  // Gated to SYNTHESIZED clicks. A real pointer click must keep falling through
  // to floating-ui's mousedown toggle, or pressing an open panel's trigger
  // would re-open what the mousedown just closed. `detail` is the
  // discriminator, measured rather than assumed: a pointer click carries the click
  // count, `element.click()` and native keyboard activation carry 0.
  const openFromSynthesizedClick = useCallback(
    (event: { detail: number } & PanelActionEvent) => {
      if (disabled || isContextMenu || event.detail !== 0 || isNestedPanelAction(event)) {
        return;
      }
      // detail 0 is keyboard/programmatic activation. Count it as
      // keyboard-origin so the first inner control rings.
      keyboardOpenRef.current = true;
      onOpenChange(true);
    },
    [disabled, isContextMenu, onOpenChange, keyboardOpenRef],
  );

  const openFromContextMenu = (event: ContextMenuEvent) => {
    event.preventDefault();
    if (disabled) {
      return;
    }
    anchorPointRef.current = contextMenuPoint(event.nativeEvent ?? event, panel.triggerRef.current, isRtl());
    if (!open) {
      onOpenChange(true);
      return;
    }
    resetPosition();
    initializingRef.current = true;
    repositionOverlay();
  };

  const referenceInput: Parameters<typeof getReferenceProps>[0] = {
    ref: panel.setReferenceRef,
    onClickCapture: openFromSynthesizedClick,
  };
  if (isContextMenu) {
    referenceInput.onContextMenu = openFromContextMenu;
  }
  // oxlint-disable-next-line react/refs -- referenceInput carries the reference ref callback, which floating-ui merges into the props
  const referenceProps = getReferenceProps(referenceInput);
  guardReferenceOpeners(referenceProps, (event) => {
    focusTriggerOnPointerOpen({ open, disabled, isContextMenu }, event, panel.triggerRef.current);
  });
  return { referenceProps, getFloatingProps };
};
