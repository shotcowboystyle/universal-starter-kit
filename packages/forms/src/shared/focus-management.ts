/**
 * Overlay focus management.
 *
 * Programmatically-opened overlays (ConfirmDialog-style `open` props, sheets,
 * floating panels) get no focus restore from the Tamagui focus scope — it
 * only remembers a `Dialog.Trigger` mounted inside the Dialog. These hooks
 * close that gap:
 *
 * - `useReturnFocusOnClose(open)` — capture the focused element when `open`
 *   flips true; when it flips false, return focus to it IF focus was dropped
 *   (on body, or stranded inside a hidden/removed overlay). Never steals
 *   focus the user deliberately moved elsewhere (outside-click onto another
 *   control).
 * - `useSheetModalFocus(open, frameRef)` — sheet-mode complement: also moves
 *   focus INTO the sheet frame on open, keeps Tab cycling within it while
 *   open (Tamagui Sheet has no focus scope), and treats focus left inside
 *   the closed (offscreen-parked, still-mounted) frame as dropped.
 * - `useDialogShowFocus(onOpenAutoFocus)` — runs a dialog's open focus when
 *   the browser's `<dialog>.show()` left focus on an element that is not a
 *   tab stop.
 *
 * Capture happens during RENDER, not in an effect: child effects (the Dialog
 * focus scope) run before parent effects, so an effect-time capture would
 * read an element already inside the overlay. Reading document.activeElement
 * in render is a side-effect-free read (StrictMode-safe: the double render
 * sees the same value).
 *
 * NOT a duplicate of `hooks/use-focus-management` (ErrorSummary's invalid-field
 * focuser): that hook captures on MOUNT and restores on UNMOUNT via a
 * containerRef. Overlay components here stay mounted while `open` flips (and
 * tamagui Sheet parks its frame offscreen instead of unmounting), so the
 * open-prop TRANSITION is the only usable boundary.
 *
 * Web-only; both are no-ops on native.
 */

import { wasKeyboardFocus } from '@repo/theme';
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { isWeb, useDialogContext } from 'tamagui';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const canUseDom = () => isWeb && typeof document !== 'undefined';

const focusIsDropped = (insideEl?: HTMLElement | null): boolean => {
  const ae = document.activeElement;
  if (!ae || ae === document.body || ae === document.documentElement) {
    return true;
  }
  // Focus stranded inside a closed-but-mounted overlay (tamagui Sheet parks
  // its frame offscreen instead of unmounting) counts as dropped.
  if (insideEl?.contains(ae)) {
    return true;
  }
  return false;
};

/** Render-phase capture of the element focused just before `open` flipped true. */
const captureOpenTransition = (
  open: boolean,
  prevRef: RefObject<HTMLElement | null>,
  wasOpenRef: RefObject<boolean>,
  generationRef: RefObject<number>,
) => {
  if (!canUseDom()) {
    return;
  }
  if (open !== wasOpenRef.current) {
    generationRef.current += 1;
  }
  if (open && !wasOpenRef.current) {
    const active = document.activeElement;
    prevRef.current = active instanceof HTMLElement ? active : null;
  }
  wasOpenRef.current = open;
};

const useCaptureOnOpen = (open: boolean) => {
  const prevRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const generationRef = useRef(0);
  // oxlint-disable-next-line react/refs -- render-phase capture is the documented contract of this hook (see the module header); the refs are only mutated, never rendered
  captureOpenTransition(open, prevRef, wasOpenRef, generationRef);
  return { prevRef, generationRef };
};

/** `focusVisible` is a real browser option that lib.dom's FocusOptions does not declare yet. */
interface FocusVisibleOptions extends FocusOptions {
  focusVisible?: boolean;
}

const restoreLater = (
  prevRef: RefObject<HTMLElement | null>,
  generationRef: RefObject<number>,
  insideRef?: RefObject<HTMLElement | null>,
  skipReturnFocusRef?: RefObject<boolean>,
) => {
  const generation = generationRef.current;
  const restore = () => {
    // Fires from the unmount path, so the document can be gone by now (a test
    // environment torn down inside the retry window). `isConnected` stays
    // stale-true on a detached node, so it does not cover this.
    if (!canUseDom()) {
      return;
    }
    if (skipReturnFocusRef?.current || generationRef.current !== generation) {
      return;
    }
    const target = prevRef.current;
    if (!target || !target.isConnected) {
      return;
    }
    if (focusIsDropped(insideRef?.current ?? null)) {
      const options: FocusVisibleOptions = { preventScroll: true, focusVisible: wasKeyboardFocus() };
      target.focus(options);
    }
  };
  // Exit animations unmount / park the overlay a few frames later; retry
  // after the typical exit window. All calls are idempotent.
  requestAnimationFrame(() => {
    requestAnimationFrame(restore);
  });
  setTimeout(restore, 320);
};

/** Restore focus to the element focused at open time, on close (web only). */
export const useReturnFocusOnClose = (open: boolean, skipReturnFocusRef?: RefObject<boolean>) => {
  const { prevRef, generationRef } = useCaptureOnOpen(open);
  useEffect(
    () => () => {
      if (canUseDom() && open) {
        restoreLater(prevRef, generationRef, undefined, skipReturnFocusRef);
      }
    },
    [open, prevRef, generationRef, skipReturnFocusRef],
  );
};

/** Moves focus into the sheet frame and cycles Tab inside it; returns the detach function. */
export const trapSheetFocus = (frame: HTMLElement): (() => void) => {
  // Focus moves in once the sheet has mounted its frame (spring start).
  const focusIn = () => {
    if (!canUseDom()) {
      return;
    }
    if (frame.contains(document.activeElement)) {
      return;
    }
    const first = frame.querySelector<HTMLElement>(FOCUSABLE);
    const options: FocusVisibleOptions = { preventScroll: true, focusVisible: false };
    (first ?? frame).focus(options);
  };
  // Both frames are tracked: cancelling only the outer one leaves the inner
  // callback live once the outer has already run.
  let innerRaf = 0;
  const raf = requestAnimationFrame(() => {
    innerRaf = requestAnimationFrame(focusIn);
  });

  // Light Tab trap: cycle within the frame (modal sheet owns focus).
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') {
      return;
    }
    const focusables = [...frame.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetWidth > 0 || el.offsetHeight > 0,
    );
    if (!focusables.length) {
      e.preventDefault();
      return;
    }
    const [first] = focusables;
    const last = focusables.at(-1);
    const current = document.activeElement;
    if (e.shiftKey && (current === first || current === frame)) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && current === last) {
      e.preventDefault();
      first.focus();
    }
  };
  frame.addEventListener('keydown', onKeyDown);
  return () => {
    cancelAnimationFrame(raf);
    cancelAnimationFrame(innerRaf);
    frame.removeEventListener('keydown', onKeyDown);
  };
};

/**
 * Sheet-mode modal focus: on open, move focus into the frame (frame itself is
 * the target — it must carry `tabIndex={-1}`); while open, trap Tab inside;
 * on close, return focus (focus left inside the parked frame counts as
 * dropped).
 */
export const useSheetModalFocus = (
  open: boolean,
  frameRef: RefObject<HTMLElement | null>,
  skipReturnFocusRef?: RefObject<boolean>,
) => {
  const { prevRef, generationRef } = useCaptureOnOpen(open);
  useEffect(() => {
    const active = canUseDom() && open;
    const frame = active ? frameRef.current : null;
    const detach = frame instanceof EventTarget ? trapSheetFocus(frame) : undefined;
    return () => {
      detach?.();
      if (active) {
        restoreLater(prevRef, generationRef, frameRef, skipReturnFocusRef);
      }
    };
  }, [open, frameRef, prevRef, generationRef, skipReturnFocusRef]);
};

const DIALOG_SHOW_FOCUS_EVENT = 'mp.dialogShowFocus';

/**
 * Open auto-focus for a Dialog's content. v3's FocusScope hands
 * `onOpenAutoFocus` change details with no event, so a handler can no longer
 * reach the content through `currentTarget`; this hook runs `onOpenAutoFocus`
 * against the content itself, as a DOM event whose `currentTarget` is the
 * content. It also covers Chromium and WebKit's `<dialog>.show()`, which
 * focuses the first focusable descendant (a tabIndex -1 surface or field
 * frame) before FocusScope checks. It runs unless focus already sits on a tab
 * stop inside. Child effects run before FocusScope's, so focus placed here
 * makes FocusScope skip its own first-tabbable focus; a handler that places
 * nothing leaves that default in place. Call it inside the Dialog. The
 * content is found by its id because FocusScope clones it with its own ref.
 * Passive effects run after the portal's layout-effect `show()`, which is why
 * this is not a layout effect.
 */
export const useDialogShowFocus = (onOpenAutoFocus: (event: Event) => void) => {
  const { open, contentId } = useDialogContext();
  useEffect(() => {
    const content = open && contentId && canUseDom() ? document.querySelector(`[id="${contentId}"]`) : null;
    const focused = content === null ? null : document.activeElement;
    const focusedOnTabStop =
      focused instanceof HTMLElement && content?.contains(focused) === true && focused.tabIndex >= 0;
    const shouldRun = content !== null && !focusedOnTabStop;
    if (shouldRun) {
      content.addEventListener(DIALOG_SHOW_FOCUS_EVENT, onOpenAutoFocus, { once: true });
      content.dispatchEvent(new CustomEvent(DIALOG_SHOW_FOCUS_EVENT, { cancelable: true }));
    }
    return () => {
      content?.removeEventListener(DIALOG_SHOW_FOCUS_EVENT, onOpenAutoFocus);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- onOpenAutoFocus is read once at open; re-running on a new callback identity would refocus an already-open dialog
  }, [open, contentId]);
};

/** `useDialogShowFocus` for a caller that renders the Dialog itself. */
// oxlint-disable-next-line sonarjs/function-name -- exported component name; this module is .ts so the PascalCase allowance for .tsx does not apply, and renaming would change the export
export const DialogShowFocus = ({ onOpenAutoFocus }: { onOpenAutoFocus: (event: Event) => void }): null => {
  useDialogShowFocus(onOpenAutoFocus);
  return null;
};
