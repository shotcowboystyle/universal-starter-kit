/**
 * DropdownMenu — the canonical house action menu.
 *
 * Trigger + elevated overlay of action rows on the FloatingPanel stack
 * (cover contract: `OVERLAY_ATTACH_GAP=0`, `at-least-trigger`). Do not fork
 * a second overlay. SF-OVERLAY via elevatedSurface, SP-EDGE rows (container
 * owns only its 1px border; items own ALL padding), COMMIT/COMPOSE close classes,
 * and the APG keyboard layer (ArrowUp/Down + Home/End, Enter/Space, Escape,
 * typeahead). Sheet at ≤640 via FloatingPanel's overlay family pivot.
 *
 * Composable parts (DropdownMenu.Trigger/Content/Item/CheckboxItem/
 * Separator/Label) plus a convenience `items=[]` prop. Plain items
 * COMMIT-close; checkable items COMPOSE-stay; `closeOnSelect` opts a
 * radio-style menu into close-on-pick. Checked entries fire BOTH
 * `onCheckedChange` and `onSelect`.
 */

import { FloatingPanel } from '@repo/forms';
import { ensureKeyboardModalityTracking } from '@repo/theme';
import {
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import type { ComponentProps, KeyboardEvent as ReactKeyboardEvent, ReactElement, ReactNode, RefObject } from 'react';
import type { TamaguiElement } from 'tamagui';
import { YStack, isWeb, withStaticProperties } from 'tamagui';

import { MenuLabel, createMenuParts, useMenuListKeyboard, useMenuOpenState } from '../shared/menu-parts';
import type {
  MenuCheckboxItemProps,
  MenuItemProps,
  MenuItemRowProps,
  MenuLabelProps,
  MenuSeparatorProps,
} from '../shared/menu-parts';

// ── Types ─────────────────────────────────────────────────────

export type DropdownMenuPlacement =
  | 'top'
  | 'top-start'
  | 'top-end'
  | 'bottom'
  | 'bottom-start'
  | 'bottom-end'
  | 'left'
  | 'left-start'
  | 'left-end'
  | 'right'
  | 'right-start'
  | 'right-end';

export interface DropdownMenuItemSpec {
  /** Stable key (defaults to index). */
  key?: string;
  label: ReactNode;
  /** Leading icon node (phosphor icons inherit currentColor on web). */
  icon?: ReactNode;
  /** Trailing shortcut hint, e.g. "⌘C". */
  shortcut?: string;
  disabled?: boolean;
  /**
   * Explains why the item is disabled; renders inline under the
   * label (no hover needed). Bare `disabled` DEV-warns `bare-disabled`.
   */
  disabledReason?: string;
  /** Error-intent row (destructive action). */
  destructive?: boolean;
  /** Present ⇒ renders as a checkable item (menuitemcheckbox). */
  checked?: boolean;
  /** Toggle callback for checkable entries (fires with the next checked state). */
  onCheckedChange?: (checked: boolean) => void;
  /**
   * Fires on every activation — checkable entries included (alongside
   * `onCheckedChange`), so single-select "radio-style" menus can navigate
   * from the same entry that carries the check mark.
   */
  onSelect?: () => void;
  /**
   * Close the menu after this entry activates. Defaults per class:
   * plain items close (COMMIT — the pick completes the contract), checkable
   * items stay open (COMPOSE — toggles accumulate). The menu-level
   * `closeOnSelect` overrides the class default; this entry-level value
   * wins over both.
   */
  closeOnSelect?: boolean;
}

export type DropdownMenuEntry = DropdownMenuItemSpec | { separator: true };

export interface DropdownMenuProps {
  /**
   * Composable children (Trigger + Content), or — when `items` is given —
   * the trigger element itself.
   */
  children?: ReactNode;
  /** Convenience declarative items; children become the trigger. */
  items?: DropdownMenuEntry[];
  /** Controlled open state. */
  open?: boolean;
  /** Uncontrolled initial open state. */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  placement?: DropdownMenuPlacement;
  /** Max menu height before the list scrolls (convenience `items` path). */
  maxHeight?: number;
  /**
   * Menu-level close-on-activate default for every item (entry-level
   * `closeOnSelect` wins). Set true on single-select "radio-style" menus —
   * view/board/sort switchers whose checked pick commits and closes
   * (COMMIT) — instead of controlling `open` from the consumer.
   */
  closeOnSelect?: boolean;
}

// ── Context ───────────────────────────────────────────────────

interface DropdownMenuContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  close: () => void;
  /** Menu-level closeOnSelect default (entry-level values win). */
  closeOnSelect?: boolean;
  /** APG: ArrowUp on the trigger focuses the last item on open. */
  pendingFocusRef: RefObject<'first' | 'last'>;
}

const DropdownMenuContext = createContext<DropdownMenuContextValue | null>(null);

const useDropdownMenuContext = (part: string): DropdownMenuContextValue => {
  const ctx = useContext(DropdownMenuContext);
  if (!ctx) {
    throw new Error(`DropdownMenu.${part} must be used inside <DropdownMenu>`);
  }
  return ctx;
};

// ── Styled parts ──────────────────────────────────────────────

const MENU_ITEM_ATTR = 'data-mp1-menu-item';

const coverContract = {
  widthMode: 'at-least-trigger' as const,
  fitContent: false,
};

interface DecoratedTriggerProps {
  onKeyDown?: (e: ReactKeyboardEvent) => void;
  'aria-haspopup'?: 'menu';
  'aria-expanded'?: boolean;
}

const decorateTrigger = (trigger: ReactNode, open: boolean, onArrow: (prefer: 'first' | 'last') => void): ReactNode => {
  if (!isValidElement<DecoratedTriggerProps>(trigger)) {
    return trigger;
  }
  const { props } = trigger;
  // oxlint-disable-next-line react/no-clone-element -- the trigger is a consumer-supplied element; its ARIA state and arrow-key handler can only be injected by cloning it
  return cloneElement(trigger, {
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    onKeyDown: (e: ReactKeyboardEvent) => {
      props.onKeyDown?.(e);
      if (e.repeat) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        onArrow(e.key === 'ArrowUp' ? 'last' : 'first');
      }
    },
  });
};

const DropdownMenuTrigger = ({ children }: DropdownMenuTriggerProps): ReactNode => children;

const DropdownMenuContent = ({ children }: DropdownMenuContentProps): ReactNode => children;

// ── Trigger ───────────────────────────────────────────────────

export interface DropdownMenuTriggerProps {
  children?: ReactNode;
  asChild?: boolean;
}

// ── Content ───────────────────────────────────────────────────

export interface DropdownMenuContentProps {
  children?: ReactNode;
  /** Max height before the item list scrolls. */
  maxHeight?: number;
  /**
   * Max menu width. Callers such as DataTableViewOptions pass a popover
   * cap; FloatingPanel still owns at-least-trigger, this only clips overflow.
   */
  maxWidth?: number;
  /**
   * Minimum menu width. FloatingPanel's at-least-trigger cover contract
   * owns this now — kept so existing callers type-check.
   */
  minWidth?: number;
  /**
   * Fired as the menu closes, before focus would return to the trigger.
   * Call `preventDefault()` to keep the trigger from taking focus back —
   * the rich-text toolbars do exactly that and hand focus to the editor
   * instead, so the user can keep typing after picking a heading or a list.
   */
  onCloseAutoFocus?: (event: DropdownMenuCloseAutoFocusEvent) => void;
  /**
   * Accessible name for the menu. Lands on the `role="menu"` element, which
   * is the node a screen reader announces — a facet menu whose trigger is an
   * icon has no other name. DataTableFacetMenu passes its column label.
   */
  'aria-label'?: string;
}

/**
 * The minimal preventable event `onCloseAutoFocus` receives. Deliberately not
 * a DOM event: the close can originate from a native sheet or a keyboard
 * dismissal where there is no DOM event to forward.
 */
export interface DropdownMenuCloseAutoFocusEvent {
  preventDefault: () => void;
  readonly defaultPrevented: boolean;
}

// ── Item parts ────────────────────────────────────────────────

export type DropdownMenuItemProps = MenuItemProps;
export type DropdownMenuCheckboxItemProps = MenuCheckboxItemProps;
export type DropdownMenuSeparatorProps = MenuSeparatorProps;
export type DropdownMenuLabelProps = MenuLabelProps;

const {
  Item: DropdownMenuItem,
  CheckboxItem: DropdownMenuCheckboxItem,
  Separator: DropdownMenuSeparator,
  renderEntry,
} = createMenuParts({ name: 'DropdownMenu', itemAttr: MENU_ITEM_ATTR, useMenuContext: useDropdownMenuContext });

// ── Item list ─────────────────────────────────────────────────

type MenuListProps = Pick<ComponentProps<typeof YStack>, 'maxHeight' | 'maxWidth' | 'style'> & {
  'aria-label'?: string;
};

const DropdownMenuList = ({
  children,
  maxHeight,
  maxWidth,
  label,
}: {
  children?: ReactNode;
  maxHeight?: number;
  maxWidth?: number;
  label?: string;
}) => {
  const ctx = useDropdownMenuContext('Content');
  const innerRef = useRef<TamaguiElement | null>(null);
  if (isWeb) {
    ensureKeyboardModalityTracking();
  }
  useMenuListKeyboard(ctx, innerRef, MENU_ITEM_ATTR);

  const listProps: MenuListProps = {};
  if (maxHeight !== undefined && maxHeight !== 0) {
    listProps.maxHeight = maxHeight;
    if (isWeb) {
      listProps.style = { overflowY: 'auto' };
    }
  }
  if (maxWidth !== undefined && maxWidth !== 0) {
    listProps.maxWidth = maxWidth;
  }

  return (
    <YStack
      ref={innerRef}
      role="menu"
      aria-label={label === '' ? undefined : label}
      {...listProps}
      data-dismiss-class="commit"
      data-mp-width-mode="at-least-trigger"
      width="100%"
      paddingVertical={0}>
      {children}
    </YStack>
  );
};

// ── Entries (items=[] convenience) ────────────────────────────

const renderEntries = (items: DropdownMenuEntry[]) => items.map(renderEntry);

// ── Root ──────────────────────────────────────────────────────

interface ScannedChildren {
  trigger: ReactNode;
  body: ReactNode;
  maxHeight?: number;
  maxWidth?: number;
  ariaLabel?: string;
  onCloseAutoFocus?: DropdownMenuContentProps['onCloseAutoFocus'];
}

type MenuPart = typeof DropdownMenuTrigger | typeof DropdownMenuContent;

const isElementOfType = <P,>(child: ReactNode, type: MenuPart): child is ReactElement<P> =>
  isValidElement(child) && child.type === type;

const isNodeArray = (node: ReactNode): node is ReactNode[] => Array.isArray(node);

const applyContentOptions = (scanned: ScannedChildren, contentProps: DropdownMenuContentProps) => {
  const { maxHeight, maxWidth, onCloseAutoFocus, 'aria-label': ariaLabel } = contentProps;
  if (maxHeight != null) {
    scanned.maxHeight = maxHeight;
  }
  if (maxWidth != null) {
    scanned.maxWidth = maxWidth;
  }
  if (onCloseAutoFocus) {
    scanned.onCloseAutoFocus = onCloseAutoFocus;
  }
  if (ariaLabel != null) {
    scanned.ariaLabel = ariaLabel;
  }
};

/** Splits composable children into the trigger parts and the Content body + its options. */
const scanChildren = (children: ReactNode, maxHeight: number | undefined): ScannedChildren => {
  const scanned: ScannedChildren = { trigger: children, body: null, maxHeight };
  if (!(isNodeArray(children) || isValidElement(children))) {
    return scanned;
  }
  const list = isNodeArray(children) ? children : [children];
  const triggerParts: ReactNode[] = [];
  const contentParts: ReactNode[] = [];
  for (const child of list) {
    if (isElementOfType<DropdownMenuTriggerProps>(child, DropdownMenuTrigger)) {
      triggerParts.push(child.props.children);
    } else if (isElementOfType<DropdownMenuContentProps>(child, DropdownMenuContent)) {
      const contentProps = child.props;
      contentParts.push(contentProps.children);
      applyContentOptions(scanned, contentProps);
    } else {
      triggerParts.push(child);
    }
  }
  if (triggerParts.length) {
    scanned.trigger = triggerParts.length === 1 ? triggerParts[0] : triggerParts;
  }
  if (contentParts.length) {
    scanned.body = contentParts;
  }
  return scanned;
};

/** Event handed to `onCloseAutoFocus`; `defaultPrevented` reads the live skip flag. */
const createCloseAutoFocusEvent = (skipReturnFocusRef: RefObject<boolean>): DropdownMenuCloseAutoFocusEvent => ({
  preventDefault: () => {
    skipReturnFocusRef.current = true;
  },
  get defaultPrevented() {
    return skipReturnFocusRef.current;
  },
});

/**
 * Fires Content's `onCloseAutoFocus` on the actual open → closed transition,
 * including parent-controlled closes. A rejected controlled close request
 * must not move focus out of an open menu. Returns the skip-return-focus flag.
 */
const useCloseAutoFocus = (open: boolean, onCloseAutoFocus: DropdownMenuContentProps['onCloseAutoFocus']) => {
  // Content's onCloseAutoFocus, synced from the Content child scanned this
  // render. A ref because both close paths (own close and parent-controlled)
  // have to reach the same handler.
  const closeAutoFocusRef = useRef<DropdownMenuContentProps['onCloseAutoFocus'] | null>(null);
  const wasOpenRef = useRef(false);
  const skipReturnFocusRef = useRef(false);

  const fireCloseAutoFocus = useCallback(() => {
    closeAutoFocusRef.current?.(createCloseAutoFocusEvent(skipReturnFocusRef));
  }, []);

  useLayoutEffect(() => {
    closeAutoFocusRef.current = onCloseAutoFocus ?? null;
  });

  useLayoutEffect(() => {
    if (wasOpenRef.current && !open) {
      fireCloseAutoFocus();
    }
    wasOpenRef.current = open;
    if (open) {
      skipReturnFocusRef.current = false;
    }
  }, [open, fireCloseAutoFocus]);

  return skipReturnFocusRef;
};

const DropdownMenuRoot = (allProps: DropdownMenuProps) => {
  const {
    children,
    items,
    open: openProp,
    defaultOpen = false,
    onOpenChange,
    placement = 'bottom-start',
    maxHeight,
    closeOnSelect,
  } = allProps;
  const { open, setOpen, close, pendingFocusRef } = useMenuOpenState({ open: openProp, defaultOpen, onOpenChange });

  const scanned: ScannedChildren =
    items === undefined
      ? scanChildren(children, maxHeight)
      : { trigger: children, body: renderEntries(items), maxHeight };

  const skipReturnFocusRef = useCloseAutoFocus(open, scanned.onCloseAutoFocus);

  const ctx = useMemo<DropdownMenuContextValue>(
    () => ({ open, setOpen, close, closeOnSelect, pendingFocusRef }),
    [open, setOpen, close, closeOnSelect, pendingFocusRef],
  );

  const onArrow = useCallback(
    (prefer: 'first' | 'last') => {
      pendingFocusRef.current = prefer;
      if (!open) {
        setOpen(true);
      }
    },
    [open, setOpen, pendingFocusRef],
  );

  return (
    <DropdownMenuContext.Provider value={ctx}>
      <FloatingPanel
        open={open}
        onOpenChange={setOpen}
        skipReturnFocusRef={skipReturnFocusRef}
        // oxlint-disable-next-line react/refs -- onArrow only writes pendingFocusRef from the trigger's keydown handler; decorateTrigger never calls it during render
        trigger={decorateTrigger(scanned.trigger, open, onArrow)}
        contentPadding="none"
        {...coverContract}
        {...(placement ? { placement } : {})}>
        <DropdownMenuList
          maxHeight={scanned.maxHeight}
          maxWidth={scanned.maxWidth}
          label={scanned.ariaLabel}>
          {scanned.body}
        </DropdownMenuList>
      </FloatingPanel>
    </DropdownMenuContext.Provider>
  );
};

// ── Export ────────────────────────────────────────────────────

export const DropdownMenu = withStaticProperties(DropdownMenuRoot, {
  Trigger: DropdownMenuTrigger,
  Content: DropdownMenuContent,
  Item: DropdownMenuItem,
  CheckboxItem: DropdownMenuCheckboxItem,
  Separator: DropdownMenuSeparator,
  Label: MenuLabel,
});

export type DropdownMenuRowProps = MenuItemRowProps;
