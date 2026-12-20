import { Surface, useResolvedKnobs } from '@repo/theme';
import { createChangeEventDetails } from '@tamagui/core';
import type { ReactNode } from 'react';
import { forwardRef, useEffect, useLayoutEffect, useRef } from 'react';
import { AlertDialog, Dialog, isWeb, Popover, Sheet, useDialogContext, View } from 'tamagui';
import type {
  DialogContentProps as TamaguiDialogContentProps,
  DialogOverlayProps as TamaguiDialogOverlayProps,
  TamaguiElement,
  ViewProps,
} from 'tamagui';

import { DialogRegionContext } from './dialog-region-context';
import type { DialogRegionContextValue } from './dialog-region-context';
import { NestedScale } from './NestedScale';

export { Card, CardFooter, CardHeader } from './Card';
export type { CardFooterProps, CardHeaderProps, CardProps, SurfaceTier } from './Card';

/**
 * Knob-aware surface wrappers.
 *
 * These apply the knob surface-tier recipes (`cardSurface`,
 * `elevatedSurface`, `featureSurface`) plus `gap` / `panelPadding` by
 * default so consumers don't need to manually spread knob props for the
 * common cases.  All applied props can be overridden via the usual
 * Tamagui prop spread.
 *
 * Every house component consumes knobs, so these carry the plain names
 * (`Card`, `Panel`, ...). They shadow the raw tamagui primitives in the
 * package export; the unthemed originals stay reachable via the
 * `tamagui` import path.
 */

// ── Overlay frame focus ──────────────────────────────────────────────────
// Radix Dialog.Content / Primer Dialog are tabIndex=-1 and auto-focused on
// open. The frame is not a control: UA :focus-visible must not ring the
// panel. Inner controls ring on keyboard-origin focus.

const overlayFrameFocus = {
  outlineWidth: '0px focus:0px focus-visible:0px',
  outlineStyle: 'none focus:none focus-visible:none',
} as const;

// ── Overlay open focus ───────────────────────────────────────────────────
// Tamagui's FocusScope decides "focus is not inside yet", waits for
// idle (up to 200 ms), then focuses the first tabbable that does not
// already hold focus: a click into a field during that wait had focus
// moved to another control, so the typing that followed went there. The
// house handler checks and focuses in one step, then cancels the details.
// With no tabbable yet, tamagui's deferred path still runs. v3 hands the
// handler change details with no event target, so the container comes from
// the caller (dialog content id / popover ref). Dialog content sits in a native
// <dialog> whose show() puts focus inside before the check in browsers,
// so there FocusScope never calls the handler; useDialogShowFocus does
// when show() left focus on something that is not a tab stop.

const isTabbableWithin = (node: HTMLElement, container: HTMLElement): boolean => {
  if (node.tabIndex < 0 || node.hidden !== false || node.tagName === 'A') {
    return false;
  }
  if ('disabled' in node && node.disabled === true) {
    return false;
  }
  if (node instanceof HTMLInputElement && node.type === 'hidden') {
    return false;
  }
  if (getComputedStyle(node).visibility === 'hidden') {
    return false;
  }
  for (let el: HTMLElement | null = node; el && el !== container; el = el.parentElement) {
    if (getComputedStyle(el).display === 'none') {
      return false;
    }
  }
  return true;
};

/** Focuses the container's first tab stop; false when there is none (yet). */
const focusFirstTabbableIn = (container: Element | TamaguiElement | null): boolean => {
  if (typeof HTMLElement === 'undefined' || !(container instanceof HTMLElement)) {
    return false;
  }
  const first = [...container.querySelectorAll<HTMLElement>('*')].find((node) => isTabbableWithin(node, container));
  if (!first) {
    return false;
  }
  first.focus({ preventScroll: true });
  if (first instanceof HTMLInputElement) {
    first.select();
  }
  return true;
};

type OpenAutoFocus = NonNullable<TamaguiDialogContentProps['onOpenAutoFocus']>;

/** The caller's handler runs first; its `details.cancel()` skips the house open focus. */
const withHouseOpenFocus =
  (onOpenAutoFocus: OpenAutoFocus | undefined, getContainer: () => Element | TamaguiElement | null): OpenAutoFocus =>
  (details) => {
    onOpenAutoFocus?.(details);
    if (!details.isCanceled && focusFirstTabbableIn(getContainer())) {
      details.cancel();
    }
  };

const dialogContentById = (contentId: string | undefined): Element | null =>
  contentId === undefined || contentId === '' || typeof document === 'undefined'
    ? null
    : document.querySelector(`[id="${contentId}"]`);

/** The house open focus bound to the current dialog's content element. */
const useDialogHouseOpenFocus = (onOpenAutoFocus: OpenAutoFocus | undefined): OpenAutoFocus => {
  const { contentId } = useDialogContext();
  return withHouseOpenFocus(onOpenAutoFocus, () => dialogContentById(contentId));
};

const DIALOG_SHOW_FOCUS_EVENT = 'mp.dialogShowFocus';

/** The dialog content when `show()` left focus inside it on something that is not a tab stop. */
const findContentWithStrandedFocus = (open: boolean, contentId: string | undefined): Element | null => {
  const hasContentId = contentId !== undefined && contentId !== '';
  if (!open || !hasContentId || !isWeb || typeof document === 'undefined') {
    return null;
  }
  const content = dialogContentById(contentId);
  const focused = document.activeElement;
  if (!content || !(focused instanceof HTMLElement)) {
    return null;
  }
  return content.contains(focused) && focused.tabIndex < 0 ? content : null;
};

/**
 * Chromium and WebKit's `<dialog>.show()` focuses the first focusable
 * descendant, so a tabIndex -1 frame (the house Input's group frame, a
 * tabIndex -1 panel) takes focus; Firefox and the HTML spec take the first
 * tab stop. When focus sits on something that is not a tab stop, run
 * `onOpenAutoFocus` against the content the way FocusScope would. The
 * content is found by its id because FocusScope clones it with its own ref,
 * so a ref passed to `Dialog.Content` never attaches on web. Passive effects
 * run after the portal's layout-effect `show()`. Mirror of the forms hook.
 */
const useDialogShowFocus = (onOpenAutoFocus: OpenAutoFocus): void => {
  const { open, contentId } = useDialogContext();
  // Latest handler without re-running the effect: the house handler is rebuilt every render.
  const onOpenAutoFocusRef = useRef(onOpenAutoFocus);
  useLayoutEffect(() => {
    onOpenAutoFocusRef.current = onOpenAutoFocus;
  });
  useEffect(() => {
    const content = findContentWithStrandedFocus(open, contentId);
    const handler = (event: Event) => {
      onOpenAutoFocusRef.current(createChangeEventDetails('trigger-focus', event));
    };
    if (content !== null) {
      content.addEventListener(DIALOG_SHOW_FOCUS_EVENT, handler, { once: true });
      content.dispatchEvent(new CustomEvent(DIALOG_SHOW_FOCUS_EVENT, { cancelable: true }));
    }
    return () => {
      content?.removeEventListener(DIALOG_SHOW_FOCUS_EVENT, handler);
    };
  }, [open, contentId]);
};

/**
 * The house open focus for a raw `Dialog.Content`, which `DialogContent` and
 * `AlertDialogContent` already run: render it inside the content. When
 * `<dialog>.show()` left focus off a tab stop, the caller's `onOpenAutoFocus`
 * runs, then the first tabbable takes focus.
 */
export const DialogShowFocus = ({ onOpenAutoFocus }: { onOpenAutoFocus?: OpenAutoFocus }): null => {
  useDialogShowFocus(useDialogHouseOpenFocus(onOpenAutoFocus));
  return null;
};

// Card frame lives in ./Card (NestedScale only; no Tint); the parts
// live in ./CardHeader and ./CardFooter and are re-exported through ./Card.

// ── Dialog region context ───────────────────────────────────────────────

export { DialogRegionContext, useDialogRegionContext, useIsInDialogRegion } from './dialog-region-context';
export type { DialogRegionContextValue } from './dialog-region-context';

const IN_DIALOG_REGION: DialogRegionContextValue = { inDialogRegion: true };

// ── DialogContent ────────────────────────────────────────────────────────

const overlayEnterExit = {
  opacity: 'enter:0 exit:0',
  y: 'enter:-4px exit:-4px',
  scale: 'enter:0.97 exit:0.97',
} as const;

const DialogContentInner = forwardRef<TamaguiElement, TamaguiDialogContentProps & { children?: ReactNode }>(
  function DialogContentInner({ children, onOpenAutoFocus, ...props }, ref) {
    const { knobProps } = useResolvedKnobs({ component: 'DialogContent' });
    const openFocus = useDialogHouseOpenFocus(onOpenAutoFocus);
    useDialogShowFocus(openFocus);
    // ThemeableStack unstyled:false defaults `elevate: true`, which paints
    // getElevation(size) — `$true` is a control stop. `elevate={false}` leaves
    // the overlay ladder in `elevatedSurface` as the only shadow.
    // Geometry (panelPadding 18, containerRadius 9, border 1px) stays on the
    // recipe fragments below.
    return (
      <Dialog.Content
        ref={ref}
        {...knobProps.elevatedSurface}
        {...knobProps.containerRadius}
        {...knobProps.panelPadding}
        {...knobProps.gap}
        elevate={false}
        transition={knobProps.transition}
        {...overlayEnterExit}
        {...overlayFrameFocus}
        onOpenAutoFocus={openFocus}
        {...props}>
        <DialogRegionContext.Provider value={IN_DIALOG_REGION}>
          <NestedScale density={knobProps.density}>{children}</NestedScale>
        </DialogRegionContext.Provider>
      </Dialog.Content>
    );
  },
);

export const DialogContent = forwardRef<TamaguiElement, TamaguiDialogContentProps & { children?: ReactNode }>(
  function DialogContent({ children, ...props }, ref) {
    return (
      <Surface size="md">
        <DialogContentInner
          ref={ref}
          {...props}>
          {children}
        </DialogContentInner>
      </Surface>
    );
  },
);

// ── DialogOverlay ────────────────────────────────────────────────────────

// A scrim only fades — sliding or scaling a full-bleed backdrop reads as a
// glitch, so this stays opacity-only rather than reusing `overlayEnterExit`.
const scrimFade = { opacity: 'enter:0 exit:0' } as const;

/**
 * Knob-aware dialog scrim. Bare `Dialog.Overlay` carries no transition, so
 * the backdrop popped in and out while the content faded (enter/exit
 * styles without a resolved token are dead code on the css driver). Pairs
 * with `DialogContent`; `transition` drops to undefined at `animation=none`
 * and under `prefers-reduced-motion`, which is the instant path.
 */
export const DialogOverlay = forwardRef<TamaguiElement, TamaguiDialogOverlayProps & { children?: ReactNode }>(
  function DialogOverlay({ children, ...props }, ref) {
    const { knobProps } = useResolvedKnobs();
    return (
      <Dialog.Overlay
        ref={ref}
        backgroundColor="shadow6"
        transition={knobProps.transition}
        {...scrimFade}
        {...props}>
        {children}
      </Dialog.Overlay>
    );
  },
);

// ── AlertDialogContent ───────────────────────────────────────────────────
// Tamagui's AlertDialog.Content is Dialog.Content under a different name:
// the styled frame bakes `elevate: true` (plus bg/border/radius/padding).
// The knob fragments below override that chrome; `elevate={false}` drops the shadow.

const AlertDialogContentInner = forwardRef<TamaguiElement, TamaguiDialogContentProps & { children?: ReactNode }>(
  function AlertDialogContentInner({ children, ...props }, ref) {
    const { knobProps } = useResolvedKnobs({ component: 'AlertDialogContent' });
    useDialogShowFocus(useDialogHouseOpenFocus(props.onOpenAutoFocus));
    return (
      <AlertDialog.Content
        ref={ref}
        {...knobProps.elevatedSurface}
        {...knobProps.containerRadius}
        {...knobProps.panelPadding}
        {...knobProps.gap}
        elevate={false}
        transition={knobProps.transition}
        {...overlayEnterExit}
        {...overlayFrameFocus}
        {...props}>
        <DialogRegionContext.Provider value={IN_DIALOG_REGION}>
          <NestedScale density={knobProps.density}>{children}</NestedScale>
        </DialogRegionContext.Provider>
      </AlertDialog.Content>
    );
  },
);

export const AlertDialogOverlay = forwardRef<TamaguiElement, TamaguiDialogOverlayProps & { children?: ReactNode }>(
  function AlertDialogOverlay({ children, ...props }, ref) {
    const { knobProps } = useResolvedKnobs();
    return (
      <AlertDialog.Overlay
        ref={ref}
        backgroundColor="shadow6"
        transition={knobProps.transition}
        {...scrimFade}
        {...props}>
        {children}
      </AlertDialog.Overlay>
    );
  },
);

export const AlertDialogContent = forwardRef<TamaguiElement, TamaguiDialogContentProps & { children?: ReactNode }>(
  function AlertDialogContent({ children, ...props }, ref) {
    return (
      <Surface size="md">
        <AlertDialogContentInner
          ref={ref}
          {...props}>
          {children}
        </AlertDialogContentInner>
      </Surface>
    );
  },
);

// ── PopoverContent ───────────────────────────────────────────────────────
// OVERLAY_ANCHOR_GAP rule (theme/layoutTokens): free popovers size to
// content, start-aligned to their anchor with the shared gap (the caller's
// tamagui <Popover offset={OVERLAY_ANCHOR_GAP}>), flipping/shifting at
// viewport edges. This frame is the overlay's single surface owner —
// border comes from the elevatedSurface recipe and radius from the
// containerRadius cap spread over it; children must not draw their own
// outer border.

type PopoverContentProps = ViewProps & {
  children?: ReactNode;
  /** Runs first; `details.cancel()` skips the house open focus. */
  onOpenAutoFocus?: OpenAutoFocus;
};

export const PopoverContent = forwardRef<TamaguiElement, PopoverContentProps>(function PopoverContent(
  { children, onOpenAutoFocus, ...props },
  ref,
) {
  const { knobProps } = useResolvedKnobs({ component: 'PopoverContent' });
  const contentRef = useRef<TamaguiElement | null>(null);
  return (
    <Popover.Content
      ref={(node: TamaguiElement | null) => {
        contentRef.current = node;
        // oxlint-disable-next-line anti-slop/no-runtime-typeof -- a forwarded ref is a callback or an object ref; typeof is how React tells them apart
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      }}
      {...knobProps.elevatedSurface}
      {...knobProps.containerRadius}
      transition={knobProps.transition}
      {...overlayEnterExit}
      {...overlayFrameFocus}
      // oxlint-disable-next-line react/refs -- the getter runs inside the focus handler after mount, never during render
      onOpenAutoFocus={withHouseOpenFocus(onOpenAutoFocus, () => contentRef.current)}
      {...props}>
      <NestedScale density={knobProps.density}>{children}</NestedScale>
    </Popover.Content>
  );
});

// ── SheetFrame ───────────────────────────────────────────────────────────
// Overlay chrome (SF-OVERLAY / E-OVERLAY): elevatedSurface binds border +
// elevation even at `none`. The modal scrim is not a substitute. Fill is
// `$background` (scheme token — never an invented hex, and not the shared
// recipe's `$color1`) so the sheet tracks the page. Motion driver lives on
// the Frame; SheetModal also drives the Sheet root.

export const SheetFrame = forwardRef<TamaguiElement, ViewProps & { children?: ReactNode }>(function SheetFrame(
  { children, ...props },
  ref,
) {
  const { knobProps } = useResolvedKnobs({ component: 'SheetFrame' });
  const frameProps = {
    ref,
    ...knobProps.elevatedSurface,
    ...knobProps.containerRadius,
    backgroundColor: 'background',
    ...knobProps.panelPadding,
    transition: knobProps.transition,
    ...overlayFrameFocus,
    ...props,
  };
  return (
    <Sheet.Container {...frameProps}>
      <Sheet.Background />
      <NestedScale density={knobProps.density}>{children}</NestedScale>
    </Sheet.Container>
  );
});

// ── SheetModal ───────────────────────────────────────────────────────────
// Modal bottom-sheet presentation: tamagui Sheet on web, RN Modal on native
// (raw `Sheet modal` cannot (re)present from a trigger tap on device — the
// FloatingPanel-proven workaround). Lives in ./SheetModal (platform pair).

// Exported from ./SheetModal directly (index.ts) — SheetModal imports this module, so re-exporting would form a cycle.

// ── Panel ────────────────────────────────────────────────────────────────
// Polaris Card / Primer Box: bordered elevated frame. Spec class SF-OVERLAY
// (`elevatedSurface` + cap + padding + gap). Nested chrome steps down once.

export const Panel = forwardRef<TamaguiElement, ViewProps & { children?: ReactNode }>(function Panel(
  { children, ...props },
  ref,
) {
  const { knobProps } = useResolvedKnobs({ component: 'Panel' });
  const viewProps = {
    ref,
    ...knobProps.elevatedSurface,
    ...knobProps.containerRadius,
    ...knobProps.panelPadding,
    ...knobProps.gap,
    ...props,
  };
  return (
    <View {...viewProps}>
      <NestedScale density={knobProps.density}>{children}</NestedScale>
    </View>
  );
});

// ── Deprecated Knob* aliases ─────────────────────────────────────────────
// The Knob prefix was a tautology (every house component is knob driven).
// These aliases keep old imports working; a later sweep removes them.

/** @deprecated Use `DialogContent` instead. */
export const KnobDialogContent = DialogContent;
/** @deprecated Use `PopoverContent` instead. */
export const KnobPopoverContent = PopoverContent;
/** @deprecated Use `SheetFrame` instead. */
export const KnobSheetFrame = SheetFrame;
/** @deprecated Use `Panel` instead. */
export const KnobPanel = Panel;
