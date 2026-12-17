import { TamaguiRoot, useThemeName } from '@tamagui/web';
import type { CSSProperties, FocusEvent, ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { panelPortalAttribute, registerPanelPortal } from '../shared/panel-portal';

export interface PanelPortalProps {
  /** The element the panel opened from: the trigger it attaches to. */
  anchor: HTMLElement | null;
  children: ReactNode;
}

const layerRootSelector = '[role="dialog"], [aria-modal="true"]';

const tabbableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const focusGuardAttribute = 'data-fp-focus-guard';

const focusGuardStyle: CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
  border: 0,
};

/**
 * Where a web panel mounts: the nearest modal layer around its trigger, else
 * the body. Staying inside a dialog keeps that dialog's focus trap and
 * outside-press test treating the panel as its own content; every scroll
 * view between the trigger and that layer is escaped either way.
 */
// oxlint-disable-next-line react-doctor/only-export-components -- host resolver is shared with tests and non-component callers
export const panelPortalHost = (anchor: Element | null): HTMLElement | null => {
  if (typeof document === 'undefined') {
    return null;
  }
  return anchor?.closest<HTMLElement>(layerRootSelector) ?? document.body;
};

const isTabbable = (element: HTMLElement): boolean => {
  if (element.hasAttribute(focusGuardAttribute) || element.tabIndex < 0) {
    return false;
  }
  if (element.closest('[inert]')) {
    return false;
  }
  return element.getClientRects().length > 0;
};

const hasPosition = (from: Node, to: Node, flag: number): boolean =>
  // oxlint-disable-next-line no-bitwise -- compareDocumentPosition returns a bit mask
  (from.compareDocumentPosition(to) & flag) !== 0;

const tabbablesIn = (root: Element | null): HTMLElement[] => {
  if (!root) {
    return [];
  }
  return [...root.querySelectorAll<HTMLElement>(tabbableSelector)].filter(isTabbable);
};

/** The last tabbable in (or the whole of) the anchor, for tabbing backward out of the panel. */
const tabStopInsideAnchor = (anchor: HTMLElement): HTMLElement | undefined => {
  const inAnchor = tabbablesIn(anchor);
  if (isTabbable(anchor)) {
    inAnchor.unshift(anchor);
  }
  return inAnchor.at(-1);
};

/** True for a page tabbable on the wanted side of the anchor that is not part of another panel. */
const isPageStopBesideAnchor = (anchor: HTMLElement, element: HTMLElement, edge: number): boolean => {
  if (anchor.contains(element) || !hasPosition(anchor, element, edge)) {
    return false;
  }
  const portal = element.closest(`[${panelPortalAttribute}]`);
  return portal === null || portal.contains(anchor);
};

const tabStopOnPage = (anchor: HTMLElement, side: 'before' | 'after'): HTMLElement | undefined => {
  const edge = side === 'before' ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const page = tabbablesIn(document.body).filter((element) => isPageStopBesideAnchor(anchor, element, edge));
  return side === 'before' ? page.at(-1) : page.at(0);
};

/** Tab order resumes beside the trigger, not at the end of the portal host. */
const focusBesideAnchor = (anchor: HTMLElement | null, side: 'before' | 'after') => {
  if (!anchor) {
    return;
  }
  const own = side === 'before' ? tabStopInsideAnchor(anchor) : undefined;
  (own ?? tabStopOnPage(anchor, side))?.focus();
};

/** A focus guard entered from before it (or from outside the document) is tabbing forward. */
const isEnteredForward = (guard: Element, from: EventTarget | null): boolean =>
  !(from instanceof Node) || hasPosition(guard, from, Node.DOCUMENT_POSITION_PRECEDING);

/**
 * Web: renders a floating panel outside every scroll view between its trigger
 * and the page. react-native-web's ScrollView sets
 * `transform: translateZ(0)`, which makes it the containing block of a
 * `position: fixed` descendant, so a panel left in place is clipped by the
 * scroller. The portal carries the trigger's theme across (knobs are React
 * context and follow on their own). Hidden focus guards keep the panel in Tab
 * order right after the trigger, where it sat before it moved.
 */
export const PanelPortal = ({ anchor, children }: PanelPortalProps) => {
  const themeName = useThemeName();
  const portalRef = useRef<HTMLSpanElement | null>(null);
  const host = panelPortalHost(anchor);
  const direction = anchor?.closest('[dir]')?.getAttribute('dir') ?? undefined;

  useLayoutEffect(() => {
    const portal = portalRef.current;
    return portal != null && anchor != null ? registerPanelPortal(portal, anchor) : undefined;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- host re-keys the portal element, so the registration must re-run
  }, [anchor, host]);

  if (!host) {
    return null;
  }
  // Stands where the panel used to be in tab order: right after the trigger.
  const enterPanel = (event: FocusEvent<HTMLSpanElement>) => {
    const forward = isEnteredForward(event.currentTarget, event.relatedTarget);
    const inside = tabbablesIn(portalRef.current);
    const target = forward ? inside.at(0) : inside.at(-1);
    if (target == null) {
      focusBesideAnchor(anchor, forward ? 'after' : 'before');
    } else {
      target.focus();
    }
  };
  const portal = createPortal(
    <span
      ref={portalRef}
      {...{ [panelPortalAttribute]: '' }}
      dir={direction}
      style={{ display: 'contents' }}>
      <span
        {...{ [focusGuardAttribute]: '' }}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focus guard must be a tab stop to hand focus into/out of the portal
        tabIndex={0}
        style={focusGuardStyle}
        onFocus={() => {
          focusBesideAnchor(anchor, 'before');
        }}
      />
      <TamaguiRoot theme={themeName}>{children}</TamaguiRoot>
      <span
        {...{ [focusGuardAttribute]: '' }}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focus guard must be a tab stop to hand focus into/out of the portal
        tabIndex={0}
        style={focusGuardStyle}
        onFocus={() => {
          focusBesideAnchor(anchor, 'after');
        }}
      />
    </span>,
    host,
  );
  return (
    <>
      <span
        {...{ [focusGuardAttribute]: '' }}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focus guard must be a tab stop to hand focus into/out of the portal
        tabIndex={0}
        style={focusGuardStyle}
        onFocus={enterPanel}
      />
      {portal}
    </>
  );
};
