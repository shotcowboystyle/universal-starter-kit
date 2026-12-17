/* oxlint-disable react-doctor/only-export-components -- FloatingPanel parts module: the web panel imports these helpers and the surface component from here */
import type { useInteractions } from '@floating-ui/react';
import { useLayoutEffect } from 'react';
import type { ReactNode, Ref, RefObject, UIEvent } from 'react';
import { View, YStack } from 'tamagui';
import type { TamaguiElement } from 'tamagui';

import { ScrollArrow } from '../shared/floating-list';
import { zIndex } from '../shared/z-index';

import { isNestedPanelAction } from './nested-action';
import type { PanelActionEvent } from './nested-action';
import { panelTransformOrigin, pointPlacementName } from './overlay-layout';
import type { OverlayStyle, PointPlacementState } from './overlay-layout';
import { panelTransition } from './use-floating-panel';
import type { UseFloatingPanelReturn } from './use-floating-panel';

export const noop = () => {
  // intentionally empty
};

/** Inner stops a keyboard-open should land on. House Button is a
 *  `div[role=button][tabindex=0]`, so `[tabindex]` covers it. */
export const PANEL_FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The panel/sheet frame is not a control. Auto-focus on open must
 *  not paint a ring on the chrome; the first inner control rings only when
 *  the open was keyboard-origin. */
export const panelChromeFocus = {
  outlineWidth: 0,
  focusStyle: { outlineWidth: 0 },
  focusVisibleStyle: { outlineWidth: 0 },
} as const;

export type PointerOpenEvent = PanelActionEvent & { button?: number; target?: EventTarget | null };

type Interactions = ReturnType<typeof useInteractions>;

const isEventHandler = (value: unknown): value is (event: PanelActionEvent) => void => typeof value === 'function';

/**
 * Matching the trigger width can rewrap content after the panel's first
 * height measurement. Observe the content, not the clamped viewport, so a
 * later open or result change uses its actual height without a resize loop.
 */
export const useContentResizeReposition = (
  active: boolean,
  contentRef: RefObject<HTMLElement | null>,
  reposition: () => void,
) => {
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!active || !content || typeof ResizeObserver === 'undefined') {
      return noop;
    }
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (frame) {
        cancelAnimationFrame(frame);
      }
      frame = requestAnimationFrame(() => {
        frame = 0;
        reposition();
      });
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
      if (frame) {
        cancelAnimationFrame(frame);
      }
    };
  }, [active, contentRef, reposition]);
};

interface PointerOpenGate {
  open: boolean;
  disabled: boolean | undefined;
  isContextMenu: boolean;
}

const isPrimaryPointerOpen = ({ open, disabled, isContextMenu }: PointerOpenGate, event: PointerOpenEvent) =>
  !open && !disabled && !isContextMenu && event.button === 0;

/** The control the user pressed, when it sits inside the reference; else the reference's first focusable. */
const focusableWithin = (reference: HTMLElement, target: EventTarget | null | undefined): HTMLElement | null => {
  const pressed = target instanceof Element ? target.closest<HTMLElement>(PANEL_FOCUSABLE) : null;
  return pressed && reference.contains(pressed) ? pressed : reference.querySelector<HTMLElement>(PANEL_FOCUSABLE);
};

/**
 * useClick's mousedown opener calls preventDefault, so a pointer open never
 * focuses the trigger the way a pressed button is focused. The render that
 * opens the panel then captures whatever held focus before, often <body> or
 * another trigger, and Escape returns there. Focus the pressed
 * control first so the capture is the trigger, as for a keyboard open.
 */
export const focusTriggerOnPointerOpen = (
  gate: PointerOpenGate,
  event: PointerOpenEvent,
  reference: HTMLElement | null,
) => {
  if (!reference || !isPrimaryPointerOpen(gate, event)) {
    return;
  }
  // SAFETY: focusVisible is a real FocusOptions member in browsers; the TS DOM lib predates it.
  focusableWithin(reference, event.target)?.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
};

const REFERENCE_OPENERS = ['onMouseDown', 'onClick', 'onKeyDown', 'onKeyUp'] as const;

/**
 * Guard the composed floating-ui openers, after hook handlers are merged.
 * Declining leaves each action's own events and focus defaults intact.
 */
export const guardReferenceOpeners = (
  referenceProps: ReturnType<Interactions['getReferenceProps']>,
  onMouseDown: (event: PointerOpenEvent) => void,
) => {
  for (const name of REFERENCE_OPENERS) {
    const handler = referenceProps[name];
    if (isEventHandler(handler)) {
      referenceProps[name] = (event: PointerOpenEvent) => {
        if (isNestedPanelAction(event)) {
          return;
        }
        if (name === 'onMouseDown') {
          onMouseDown(event);
        }
        handler(event);
      };
    }
  }
};

const onSizeTransitionEnd =
  (updateArrows: (element: HTMLElement) => void) =>
  (event: { target: EventTarget; currentTarget: HTMLElement; propertyName: string }) => {
    if (
      event.target === event.currentTarget &&
      (event.propertyName === 'height' || event.propertyName === 'max-height')
    ) {
      updateArrows(event.currentTarget);
    }
  };

interface PanelSurfaceProps {
  panel: UseFloatingPanelReturn;
  getFloatingProps: Interactions['getFloatingProps'];
  overlayStyle: OverlayStyle | null;
  pointPlacement: PointPlacementState | null;
  floatingStyle: Record<string, number>;
  onScroll: (event: UIEvent) => void;
  contentRef: RefObject<HTMLElement | null>;
  contentPadding: 'none' | 'default';
  children: ReactNode;
}

/** The positioned, scrollable viewport of the web panel and its scroll arrows. */
export const PanelSurface = ({
  panel,
  getFloatingProps,
  overlayStyle,
  pointPlacement,
  floatingStyle,
  onScroll,
  contentRef,
  contentPadding,
  children,
}: PanelSurfaceProps) => {
  const { knobProps } = panel;
  // animation=none → no CSS tween (same contract as knobProps.transition === undefined)
  const webTransition = knobProps.transition === undefined ? 'none' : panelTransition;
  // `elevatedSurface` carries a web-only `style: { boxShadow }`.
  // Two `style` props on one element do NOT merge — the later
  // spread replaces the earlier — so spreading the complete fragment after the
  // positioning style silently dropped `position: fixed`, `top`, `left`,
  // `zIndex` and `overflow`, and every web FloatingPanel rendered in normal
  // flow, pushing the page down instead of floating over it.
  // The complete fragment still goes on the element (AGENTS.md) — its style
  // is folded into the positioning style rather than competing with it.
  const { style: elevatedSurfaceStyle, ...elevatedSurfaceProps } = knobProps.elevatedSurface;
  const placementName = pointPlacement ? pointPlacementName(pointPlacement) : panel.placement;
  const padded = contentPadding !== 'none';

  return (
    <YStack
      {...getFloatingProps({
        ref: panel.refs.setFloating,
        style: {
          ...elevatedSurfaceStyle,
          position: panel.strategy,
          top: overlayStyle?.top ?? panel.y,
          left: overlayStyle?.left ?? panel.x,
          scrollbarWidth: 'none',
          zIndex: zIndex.dropdown,
          overflow: 'auto',
          ...floatingStyle,
          maxHeight: overlayStyle?.maxHeight,
          opacity: panel.visible ? 1 : 0,
          // `none`, not scale(1): any transform makes this panel the
          // containing block of a nested panel's `position: fixed`, which
          // then positions against this box and is clipped by its scroll.
          transform: panel.visible ? 'none' : 'scale(0.96)',
          transition: webTransition,
          transformOrigin: panelTransformOrigin(placementName),
        },
        onScroll,
        onTransitionEnd: onSizeTransitionEnd(panel.updateArrows),
      })}
      data-testid="floating-panel-viewport"
      data-fp-panel=""
      {...panelChromeFocus}
      pointerEvents={panel.visible ? 'auto' : 'none'}
      {...elevatedSurfaceProps}
      // Complete elevatedSurface fragment above is the ONLY surface source
      // (SF-OVERLAY "including border and elevation", Round 2 docket).
      // The one layered exception is anatomy, not surface: the dropdown
      // radius clamp (same shape as Card's containerRadius over
      // elevatedSurface) keeps list rows unclipped at large radius knobs.
      borderRadius={panel.dropdownRadius}
      paddingVertical={0}>
      <ScrollArrow
        direction="up"
        scrollRef={panel.refs.floating}
        visible={panel.arrowUp}
        arrowScrollDirRef={panel.arrowScrollDirRef}
      />
      <View
        // SAFETY: web-only panel, so Tamagui's View resolves to an HTMLElement.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- RefObject<HTMLElement | null> narrows Ref<TamaguiElement>
        ref={contentRef as Ref<TamaguiElement>}
        {...(padded ? knobProps.panelPadding : undefined)}
        {...(padded ? knobProps.gapLg : undefined)}>
        {children}
      </View>
      <ScrollArrow
        direction="down"
        scrollRef={panel.refs.floating}
        visible={panel.arrowDown}
        arrowScrollDirRef={panel.arrowScrollDirRef}
      />
    </YStack>
  );
};
