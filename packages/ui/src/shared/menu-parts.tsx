/**
 * Menu parts shared by DropdownMenu and ContextMenu: the item row grammar
 * (SP-EDGE rows, COMMIT/COMPOSE close classes, keyboard ring vs pointer
 * highlight), the separator and label, the APG keyboard layer for the item
 * list, and the `items=[]` entry renderer. Each menu owns its context, its
 * styled-part names and its row attribute; `createMenuParts` binds them.
 */

import { CheckIcon } from '@phosphor-icons/react';
import {
  hairline,
  keyboardFocusRingProps,
  menuRowFrame,
  useResolvedKnobs,
  warnBareDisabled,
  wasKeyboardFocus,
} from '@repo/theme';
import { forwardRef, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { GetProps, TamaguiElement } from 'tamagui';
import { Text, View, XStack, YStack, isWeb, styled, useTheme } from 'tamagui';

import { componentColors } from '../component-colors';
import type { DropdownMenuEntry } from '../DropdownMenu';

// SP-EDGE geometry comes from the shared `menuRowFrame` recipe (theme):
// full-width row, own horizontal padding, flat corners, no focus outline —
// the same frame Select options and MentionInput suggestions use. Menu-only
// concerns stay local: cursor, gap, and the interactive color ramp.
const HOVER_FILL = '$color3';
const SELECTED_FILL = '$color2';

const makeItemRow = (name: string) =>
  styled(XStack, {
    name: `${name}Item`,
    ...menuRowFrame,
    gap: '$2.5',
    cursor: 'pointer',
    // CONTAINER-CLIP: rows stay square; the overlay clips outer corners.
    // Rest and pointer-origin focus paint no ring. Keyboard ring is
    // applied per-row via keyboardFocusRingProps (offset 0 — design-law menu
    // grammar) when wasKeyboardFocus().
    outlineWidth: 0,
    hoverStyle: { backgroundColor: HOVER_FILL },
    pressStyle: { backgroundColor: HOVER_FILL },
    focusStyle: {
      backgroundColor: HOVER_FILL,
      outlineWidth: 0,
    },
    focusVisibleStyle: {
      backgroundColor: HOVER_FILL,
      outlineWidth: 0,
    },
    variants: {
      selected: {
        true: { backgroundColor: SELECTED_FILL },
      },
      disabled: {
        true: {
          cursor: 'default',
          opacity: 0.5,
          hoverStyle: { backgroundColor: 'transparent' },
          pressStyle: { backgroundColor: 'transparent' },
          focusStyle: { backgroundColor: 'transparent' },
        },
      },
    } as const,
  });

const makeSeparatorLine = (name: string) =>
  styled(View, {
    name: `${name}Separator`,
    height: 1,
    width: '100%',
    backgroundColor: componentColors.divider,
    marginVertical: '$1.5',
  });

export type MenuItemRowProps = GetProps<ReturnType<typeof makeItemRow>>;
export type MenuSeparatorProps = GetProps<ReturnType<typeof makeSeparatorLine>>;

export interface MenuItemProps extends Omit<MenuItemRowProps, 'children' | 'onSelect'> {
  children: ReactNode;
  /** Leading icon node. */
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
  onSelect?: () => void;
  /**
   * Close the menu after selecting. Class default when unset: Item closes
   * (COMMIT), CheckboxItem stays open (COMPOSE); a menu-level
   * `closeOnSelect` on the root overrides the class default.
   */
  closeOnSelect?: boolean;
}

interface ItemBodyProps extends MenuItemProps {
  trailing?: ReactNode;
  /** Close-class default applied when neither entry nor menu set a value. */
  closeOnSelectDefault?: boolean;
  selected?: boolean;
}

export interface MenuCheckboxItemProps extends Omit<MenuItemProps, 'destructive' | 'icon'> {
  checked: boolean;
  /** Toggle callback (fires with the next checked state on every activation). */
  onCheckedChange?: (checked: boolean) => void;
}

export interface MenuLabelProps extends GetProps<typeof Text> {
  children: ReactNode;
}

/** What the item parts and the list keyboard need from a menu's context. */
export interface MenuContextLike {
  open: boolean;
  close: () => void;
  /** Menu-level closeOnSelect default (entry-level values win). */
  closeOnSelect?: boolean;
  /** APG: ArrowUp on the trigger focuses the last item on open. */
  pendingFocusRef: RefObject<'first' | 'last'>;
}

/** Web-only focus/pointer wiring: keyboard ring vs pointer highlight, tracked per row. */
const useWebRowProps = (disabled: boolean, itemAttr: string) => {
  const [kbRing, setKbRing] = useState(false);
  const [highlighted, setHighlighted] = useState(false);
  const pointerIntentRef = useRef(false);

  const webProps = {
    tabIndex: -1,
    [itemAttr]: '',
    onFocus: () => {
      setHighlighted(true);
      setKbRing(wasKeyboardFocus() && !pointerIntentRef.current);
      pointerIntentRef.current = false;
    },
    onBlur: () => {
      setHighlighted(false);
      setKbRing(false);
    },
    onPointerMove: (e: { pointerType?: string; currentTarget: unknown }) => {
      if (disabled) {
        return;
      }
      const pointerType = e.pointerType ?? '';
      if (pointerType !== '' && pointerType !== 'mouse') {
        return;
      }
      const node = e.currentTarget;
      if (!(node instanceof HTMLElement) || document.activeElement === node) {
        return;
      }
      pointerIntentRef.current = true;
      node.focus();
    },
    ...(highlighted ? { 'data-highlighted': 'true' } : undefined),
    ...(kbRing ? { 'data-mp-kb-ring': 'true' } : undefined),
  };
  return { kbRing, webProps: isWeb ? webProps : undefined };
};

interface ItemLabelProps {
  children: ReactNode;
  disabledReason?: string;
  explained: boolean;
  textColor: string;
}

const ItemLabel = ({ children, disabledReason, explained, textColor }: ItemLabelProps) => {
  const { knobProps } = useResolvedKnobs();
  if (explained) {
    return (
      <YStack
        flexGrow={1}
        flexShrink={1}
        gap="$0.5">
        <Text
          {...knobProps.body}
          color={textColor}
          fontSize="$3"
          fontWeight="400"
          numberOfLines={1}>
          {children}
        </Text>
        <Text
          {...knobProps.body}
          color={knobProps.textAccentColor}
          fontSize="$1"
          data-mp-disabled-reason="true">
          {disabledReason}
        </Text>
      </YStack>
    );
  }
  return (
    <Text
      {...knobProps.body}
      color={textColor}
      fontSize="$3"
      fontWeight="400"
      numberOfLines={1}
      flexGrow={1}
      flexShrink={1}>
      {children}
    </Text>
  );
};

interface ItemIconProps {
  icon: ReactNode;
  destructive: boolean;
}

const ItemIcon = ({ icon, destructive }: ItemIconProps) => {
  const theme = useTheme();
  const colorToken = destructive ? theme.red11 : theme.color12;
  const iconColor = colorToken == null ? undefined : String(colorToken.get());
  const hasIcon = Boolean(icon);
  if (!hasIcon) {
    return null;
  }
  return (
    <View
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
      width={18}
      {...(isWeb ? { style: { color: iconColor } } : undefined)}>
      {icon}
    </View>
  );
};

const ItemShortcut = ({ shortcut }: { shortcut?: string }) => {
  const { knobProps } = useResolvedKnobs();
  if (shortcut === undefined || shortcut === '') {
    return null;
  }
  return (
    <Text
      {...knobProps.body}
      color={knobProps.textAccentColor}
      fontSize="$1"
      flexShrink={0}
      paddingInlineStart="$4"
      opacity={0.9}>
      {shortcut}
    </Text>
  );
};

const getRowFills = (destructive: boolean, disabled: boolean, selected: boolean, kbRing: boolean) => {
  const redIntent = destructive && !disabled;
  const highlightFill = redIntent
    ? {
        hoverStyle: { backgroundColor: '$red3' },
        pressStyle: { backgroundColor: '$red4' },
      }
    : undefined;
  const focusFill = redIntent
    ? { backgroundColor: '$red3' as const }
    : { backgroundColor: selected ? SELECTED_FILL : HOVER_FILL };
  const ring = kbRing ? { ...keyboardFocusRingProps, outlineOffset: 0 } : { outlineWidth: 0 as const };
  return { highlightFill, ring, focusStyle: { ...focusFill, ...ring } };
};

const toHTMLElement = (node: TamaguiElement | null): HTMLElement | null =>
  isWeb && node instanceof HTMLElement ? node : null;

/**
 * APG keyboard layer for a menu's item list (web): focuses the first/last item
 * on open, then ArrowUp/Down, Home/End, Enter/Space, Escape, Tab and typeahead.
 * Items are found by their `itemAttr` marker and skipped when `aria-disabled`.
 */
export const useMenuListKeyboard = (
  ctx: MenuContextLike,
  listRef: RefObject<TamaguiElement | null>,
  itemAttr: string,
) => {
  const { open, close, pendingFocusRef } = ctx;
  const typeahead = useRef({ buffer: '', at: 0 });

  const getItems = useCallback((): HTMLElement[] => {
    const node = toHTMLElement(listRef.current);
    if (!node) {
      return [];
    }
    return [...node.querySelectorAll<HTMLElement>(`[${itemAttr}]:not([aria-disabled="true"])`)];
  }, [listRef, itemAttr]);

  const focusItem = useCallback((el: HTMLElement | undefined) => {
    el?.focus();
  }, []);

  useEffect(() => {
    if (!isWeb || !open) {
      return;
    }
    const prefer = pendingFocusRef.current;
    pendingFocusRef.current = 'first';
    requestAnimationFrame(() => {
      const items = getItems();
      focusItem(prefer === 'last' ? items.at(-1) : items[0]);
    });
  }, [open, pendingFocusRef, focusItem, getItems]);

  useEffect(() => {
    const node = toHTMLElement(listRef.current);
    if (!node) {
      return () => {
        // nothing was attached on native or before mount
      };
    }
    const handler = (event: globalThis.KeyboardEvent) => {
      const items = getItems();
      if (!items.length) {
        return;
      }
      const active = document.activeElement;
      const index = active instanceof HTMLElement ? items.indexOf(active) : -1;
      switch (event.key) {
        case 'ArrowDown': {
          event.preventDefault();
          focusItem(items[(index + 1) % items.length]);
          break;
        }
        case 'ArrowUp': {
          event.preventDefault();
          focusItem(items[(index - 1 + items.length) % items.length]);
          break;
        }
        case 'Home': {
          event.preventDefault();
          focusItem(items[0]);
          break;
        }
        case 'End': {
          event.preventDefault();
          focusItem(items.at(-1));
          break;
        }
        case 'Enter':
        case ' ': {
          if (index !== -1) {
            event.preventDefault();
            items[index].click();
          }
          break;
        }
        case 'Escape': {
          event.preventDefault();
          event.stopPropagation();
          close();
          break;
        }
        case 'Tab': {
          close();
          break;
        }
        default: {
          if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            const now = Date.now();
            const state = typeahead.current;
            state.buffer = now - state.at > 600 ? event.key : state.buffer + event.key;
            state.at = now;
            const query = state.buffer.toLowerCase();
            const start = index === -1 ? 0 : index;
            const ordered = [...items.slice(start + 1), ...items.slice(0, start + 1)];
            const match = ordered.find((el) => (el.textContent ?? '').trim().toLowerCase().startsWith(query));
            if (match) {
              focusItem(match);
            }
          }
        }
      }
    };
    node.addEventListener('keydown', handler);
    return () => {
      node.removeEventListener('keydown', handler);
    };
  }, [close, focusItem, getItems, listRef]);
};

const isSeparatorEntry = (entry: DropdownMenuEntry): entry is { separator: true } =>
  'separator' in entry && entry.separator;

// Entries carry no identity beyond an optional `key`; position is the documented fallback.
const positionalKey = (key: string | undefined, position: number): string | number => key ?? position;

const separatorKey = (position: number): string => `separator-${position}`;

interface CreateMenuPartsOptions {
  /** Styled-part and DEV-warning prefix: `DropdownMenu` or `ContextMenu`. */
  name: string;
  /** Data attribute that marks a row as a keyboard-reachable item. */
  itemAttr: string;
  useMenuContext: (part: string) => MenuContextLike;
}

export const MenuLabel = ({ children, ...props }: MenuLabelProps) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <Text
      {...knobProps.body}
      fontWeight="600"
      fontSize="$1"
      color={knobProps.textAccentColor}
      paddingHorizontal="$3"
      paddingVertical="$1.5"
      userSelect="none"
      {...props}>
      {children}
    </Text>
  );
};

// oxlint-disable-next-line react-doctor/only-export-components -- this module is a hook and component factory, not a component file
export const createMenuParts = ({ name, itemAttr, useMenuContext }: CreateMenuPartsOptions) => {
  const ItemRow = makeItemRow(name);
  const SeparatorLine = makeSeparatorLine(name);

  const ItemBody = forwardRef<TamaguiElement, ItemBodyProps>(function MenuItemBody(
    {
      children,
      icon,
      shortcut,
      disabled = false,
      disabledReason,
      destructive = false,
      onSelect,
      closeOnSelect,
      closeOnSelectDefault = true,
      role = 'menuitem',
      trailing,
      selected = false,
      ...props
    },
    forwardedRef,
  ) {
    const ctx = useMenuContext('Item');
    const { knobProps } = useResolvedKnobs();
    const { kbRing, webProps } = useWebRowProps(disabled, itemAttr);
    warnBareDisabled({
      component: `${name}.Item`,
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- children is an arbitrary ReactNode; only a plain string label can serve as the warning id
      id: typeof children === 'string' ? children : undefined,
      disabled,
      disabledReason,
    });
    const explainedDisable = disabled && Boolean(disabledReason?.trim());
    const shouldCloseOnSelect = closeOnSelect ?? ctx.closeOnSelect ?? closeOnSelectDefault;

    const handleSelect = () => {
      if (disabled) {
        return;
      }
      onSelect?.();
      if (shouldCloseOnSelect) {
        ctx.close();
      }
    };

    const textColor = destructive ? '$red11' : componentColors.text.primary;
    const { highlightFill, ring, focusStyle } = getRowFills(destructive, disabled, selected, kbRing);
    const rowHeight = knobProps.sizeToken === '$4' ? '44' : knobProps.sizeToken;

    return (
      <ItemRow
        ref={forwardedRef}
        role={role}
        disabled={disabled}
        selected={selected}
        aria-disabled={disabled || undefined}
        minHeight={knobProps.sizeToken}
        transition={knobProps.transition}
        onPress={handleSelect}
        data-mp-hover-fill={HOVER_FILL}
        data-mp-selected-fill={selected ? SELECTED_FILL : undefined}
        data-mp-pad-x="13"
        data-mp-row-height={rowHeight}
        data-mp-font-weight="400"
        data-mp-ring-offset="0"
        {...highlightFill}
        {...(explainedDisable ? { paddingVertical: '$1.5' } : {})}
        {...props}
        {...webProps}
        {...ring}
        focusStyle={focusStyle}
        focusVisibleStyle={focusStyle}>
        <ItemIcon
          icon={icon}
          destructive={destructive}
        />
        <ItemLabel
          disabledReason={disabledReason}
          explained={explainedDisable}
          textColor={textColor}>
          {children}
        </ItemLabel>
        <ItemShortcut shortcut={shortcut} />
        {trailing}
      </ItemRow>
    );
  });

  const Item = forwardRef<TamaguiElement, MenuItemProps>(function MenuItem(props, ref) {
    return (
      <ItemBody
        ref={ref}
        {...props}
      />
    );
  });

  const CheckboxItem = forwardRef<TamaguiElement, MenuCheckboxItemProps>(function MenuCheckboxItem(
    { checked, onCheckedChange, onSelect, ...props },
    ref,
  ) {
    return (
      <ItemBody
        ref={ref}
        // SAFETY: Role omits 'menuitemcheckbox' although it is a valid ARIA role; ItemRow forwards role to the DOM unchanged
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the widened ItemRow Role type lacks this valid ARIA role
        role={'menuitemcheckbox' as 'menuitem'}
        aria-checked={checked}
        selected={checked}
        closeOnSelectDefault={false}
        onSelect={() => {
          onCheckedChange?.(!checked);
          onSelect?.();
        }}
        trailing={
          <View
            width={18}
            flexShrink={0}
            alignItems="center"
            justifyContent="center"
            opacity={checked ? 1 : 0}
            data-mp-check="trailing">
            <CheckIcon
              size={14}
              weight="bold"
            />
          </View>
        }
        {...props}
      />
    );
  });

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- captures the factory-scoped parts through JSX references, which the scoping rule does not count
  const Separator = (props: MenuSeparatorProps) => (
    <SeparatorLine
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SeparatorLine is a styled View (hairline height, themed color); an <hr> would change the rendered element and its default styles
      role="separator"
      {...hairline.height}
      {...props}
    />
  );

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- captures the factory-scoped parts through JSX references, which the scoping rule does not count
  const renderEntry = (entry: DropdownMenuEntry, position: number): ReactNode => {
    if (isSeparatorEntry(entry)) {
      return <Separator key={separatorKey(position)} />;
    }
    const handleSelect = entry.onSelect;
    const handleCheckedChange = entry.onCheckedChange;
    if (entry.checked !== undefined) {
      return (
        <CheckboxItem
          key={positionalKey(entry.key, position)}
          checked={entry.checked}
          onCheckedChange={handleCheckedChange}
          onSelect={handleSelect}
          closeOnSelect={entry.closeOnSelect}
          disabled={entry.disabled}
          disabledReason={entry.disabledReason}
          shortcut={entry.shortcut}>
          {entry.label}
        </CheckboxItem>
      );
    }
    return (
      <Item
        key={positionalKey(entry.key, position)}
        icon={entry.icon}
        shortcut={entry.shortcut}
        disabled={entry.disabled}
        disabledReason={entry.disabledReason}
        destructive={entry.destructive}
        closeOnSelect={entry.closeOnSelect}
        onSelect={handleSelect}>
        {entry.label}
      </Item>
    );
  };

  return { Item, CheckboxItem, Separator, renderEntry };
};
