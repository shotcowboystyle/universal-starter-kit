/**
 * ContextMenu — catalog action menu on the FloatingPanel overlay stack.
 *
 * Compose DropdownMenu row grammar on FloatingPanel. Web opens
 * on `contextmenu`; native opens on long-press. Same menu. Do not invent a
 * second overlay stack. Do not wrap Card in Tint — elevatedSurface on the
 * panel is the only surface source.
 *
 * Pointer-positioned per layoutTokens.ts: a FREE overlay, not the
 * cover contract. The menu opens at the right-click / long-press point,
 * content-sized, `OVERLAY_ANCHOR_GAP` from the point, and flips toward the
 * start or up where the viewport runs out. A keyboard open opens from the
 * target's bottom start corner. Native tablets (window > 640) open at the
 * long-press point; phones keep the sheet.
 *
 * Rows: 44 tall, padX 13 (`menuRowFrame` $3), selected `$color2` + trailing
 * check, hover `$color3`, label weight 400, keyboard 2px ring offset 0.
 * Sheet at ≤640 via FloatingPanel's overlay family pivot.
 */

import { FloatingPanel } from '@repo/forms';
import { ensureKeyboardModalityTracking } from '@repo/theme';
import { createContext, isValidElement, useContext, useMemo, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { TamaguiElement } from 'tamagui';
import { YStack, isWeb, withStaticProperties } from 'tamagui';

import type { DropdownMenuEntry, DropdownMenuItemSpec } from '../DropdownMenu';
import { MenuLabel, createMenuParts, useMenuListKeyboard, useMenuOpenState } from '../shared/menu-parts';
import type { MenuCheckboxItemProps, MenuItemProps, MenuLabelProps, MenuSeparatorProps } from '../shared/menu-parts';

export type ContextMenuEntry = DropdownMenuEntry;
export type ContextMenuItemSpec = DropdownMenuItemSpec;

export interface ContextMenuProps {
  children?: ReactNode;
  items?: ContextMenuEntry[];
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  maxHeight?: number;
  closeOnSelect?: boolean;
}

interface ContextMenuContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  close: () => void;
  closeOnSelect?: boolean;
  pendingFocusRef: RefObject<'first' | 'last'>;
}

const ContextMenuContext = createContext<ContextMenuContextValue | null>(null);

const useContextMenuContext = (part: string): ContextMenuContextValue => {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    throw new Error(`ContextMenu.${part} must be used inside <ContextMenu>`);
  }
  return ctx;
};

const MENU_ITEM_ATTR = 'data-mp-menu-item';

export type ContextMenuItemProps = MenuItemProps;
export type ContextMenuCheckboxItemProps = MenuCheckboxItemProps;
export type ContextMenuSeparatorProps = MenuSeparatorProps;
export type ContextMenuLabelProps = MenuLabelProps;

const {
  Item: ContextMenuItem,
  CheckboxItem: ContextMenuCheckboxItem,
  Separator: ContextMenuSeparator,
  renderEntry,
} = createMenuParts({ name: 'ContextMenu', itemAttr: MENU_ITEM_ATTR, useMenuContext: useContextMenuContext });

const freeOverlay = {
  widthMode: 'fit-content' as const,
  openOn: 'contextmenu' as const,
};

// oxlint-disable-next-line react/jsx-no-useless-fragment -- `children` is typed ReactNode (may be a Promise), so it can't be returned bare
const ContextMenuTrigger = ({ children }: ContextMenuTriggerProps) => <>{children}</>;

// oxlint-disable-next-line react/jsx-no-useless-fragment -- `children` is typed ReactNode (may be a Promise), so it can't be returned bare
const ContextMenuContent = ({ children }: ContextMenuContentProps) => <>{children}</>;

const listScrollProps = (maxHeight: number) =>
  isWeb ? { maxHeight, style: { overflowY: 'auto' as const } } : { maxHeight };

const ContextMenuList = ({ children, maxHeight }: { children?: ReactNode; maxHeight?: number }) => {
  const ctx = useContextMenuContext('Content');
  const innerRef = useRef<TamaguiElement | null>(null);
  if (isWeb) {
    ensureKeyboardModalityTracking();
  }
  useMenuListKeyboard(ctx, innerRef, MENU_ITEM_ATTR);

  const scrollProps = maxHeight !== undefined && maxHeight !== 0 ? listScrollProps(maxHeight) : undefined;
  return (
    <YStack
      ref={innerRef}
      role="menu"
      width="100%"
      paddingVertical={0}
      {...scrollProps}>
      {children}
    </YStack>
  );
};

export interface ContextMenuTriggerProps {
  children: ReactNode;
  asChild?: boolean;
}

export interface ContextMenuContentProps {
  children?: ReactNode;
  maxHeight?: number;
}

const isNodeArray = (node: ReactNode): node is ReactNode[] => Array.isArray(node);

const pickTrigger = (parts: ReactNode[], fallback: ReactNode): ReactNode => {
  if (parts.length === 0) {
    return fallback;
  }
  return parts.length === 1 ? parts[0] : parts;
};

interface ChildPart {
  slot: 'trigger' | 'content';
  node: ReactNode;
}

interface ScannedChildren {
  trigger: ReactNode;
  body: ReactNode;
}

/** Content/Trigger wrappers contribute their children; anything else is trigger. */
const partOf = (child: ReactNode): ChildPart => {
  if (isValidElement<{ children?: ReactNode }>(child)) {
    if (child.type === ContextMenuContent) {
      return { slot: 'content', node: child.props.children };
    }
    if (child.type === ContextMenuTrigger) {
      return { slot: 'trigger', node: child.props.children };
    }
  }
  return { slot: 'trigger', node: child };
};

const asChildList = (children: ReactNode): ReactNode[] | null => {
  if (isNodeArray(children)) {
    return children;
  }
  return isValidElement(children) ? [children] : null;
};

/** Splits composable children into the trigger parts and the Content body. */
const scanChildren = (children: ReactNode): ScannedChildren => {
  const list = asChildList(children);
  if (!list) {
    return { trigger: children, body: null };
  }
  const parts: Record<ChildPart['slot'], ReactNode[]> = { trigger: [], content: [] };
  for (const child of list) {
    const { slot, node } = partOf(child);
    parts[slot].push(node);
  }
  return {
    trigger: pickTrigger(parts.trigger, children),
    body: parts.content.length > 0 ? parts.content : null,
  };
};

const ContextMenuRoot = (allProps: ContextMenuProps) => {
  const { children, items, open: openProp, defaultOpen = false, onOpenChange, maxHeight, closeOnSelect } = allProps;
  const { open, setOpen, close, pendingFocusRef } = useMenuOpenState({ open: openProp, defaultOpen, onOpenChange });

  const ctx = useMemo<ContextMenuContextValue>(
    () => ({ open, setOpen, close, closeOnSelect, pendingFocusRef }),
    [open, setOpen, close, closeOnSelect, pendingFocusRef],
  );

  const { trigger, body } = items ? { trigger: children, body: items.map(renderEntry) } : scanChildren(children);

  return (
    <ContextMenuContext.Provider value={ctx}>
      <FloatingPanel
        open={open}
        onOpenChange={setOpen}
        trigger={trigger}
        contentPadding="none"
        {...freeOverlay}>
        <ContextMenuList maxHeight={maxHeight}>{body}</ContextMenuList>
      </FloatingPanel>
    </ContextMenuContext.Provider>
  );
};

export const ContextMenu = withStaticProperties(ContextMenuRoot, {
  Trigger: ContextMenuTrigger,
  Content: ContextMenuContent,
  Item: ContextMenuItem,
  CheckboxItem: ContextMenuCheckboxItem,
  Separator: ContextMenuSeparator,
  Label: MenuLabel,
});
