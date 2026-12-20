import { FloatingFocusManager } from '@floating-ui/react';
import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react';
import {
  useTouchSurface,
  ensureKeyboardModalityTracking,
  keyboardFocusRingProps,
  menuRowFrame,
  sizeRecipeForToken,
  useGlyphColor,
  wasKeyboardFocus,
  transitionProps,
} from '@repo/theme';
import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent, RefObject } from 'react';
import { useCallback, useEffect, useRef, useState, memo } from 'react';
// `react-native` aliases to react-native-web on the web, and RNW 0.21 exports
// no ActionSheetIOS at all — a NAMED import of it is a hard SyntaxError that
// kills the whole preview bundle, so every Forms story renders blank. The
// sheet is reached only under shouldUseIosNativeSelect (iOS, never web), so
// read it off the namespace and let it be undefined where it does not exist.
// oxlint-disable-next-line sonarjs/no-wildcard-import -- the namespace import is deliberate: a named ActionSheetIOS import is a hard SyntaxError under react-native-web
import * as ReactNative from 'react-native';
import { Platform, Pressable as RNPressable } from 'react-native';
import type { TamaguiElement, SizeTokens } from 'tamagui';
import { Paragraph, Text, View, YStack, isWeb, styled, useTheme } from 'tamagui';

import type { BaseFieldProps } from '../../BoundFieldLayout';
import { Chip } from '../../Chip';
import type { ChipProps } from '../../Chip';
import { ChoiceFieldShell } from '../../ChoiceFieldShell';
import { useFieldA11y, useFieldDescribedBy } from '../../FieldLayout';
import { FloatingPanel, panelTransition, useViewportGtSm } from '../../FloatingPanel';
import { PanelPortal } from '../../FloatingPanel/PanelPortal';
import { Input as InputParts, FocusContext } from '../../InputParts';
import { formCommonColors, formInputColors, formSelectedColors } from '../../shared/color-ramps';
import { warnSelectTooFewOptions } from '../../shared/dev-warn';
import { flattenStateStyles } from '../../shared/flat-states';
import { ScrollArrow } from '../../shared/floating-list';
import { pickerTriggerContract } from '../../shared/picker-trigger-contract';
import { t } from '../../shared/t';
import { useIsInTableCell } from '../../shared/table-cell-context';
import { getFieldHeight, useFormField, useResolvedValidators } from '../../shared/utils';
import { zIndex } from '../../shared/z-index';
import { Skeleton } from '../../Skeleton';
import { shouldUseIosNativeSelect } from '../native-select';
import { readOnlyLabel } from '../read-only-label';
import type { SelectedOrder } from '../selected-order';

import { openIosSelectSheet } from './ios-action-sheet';
import {
  closesAfterActivate,
  isActivateKey,
  isDownKey,
  isUpKey,
  listKeyAction,
  nextListIndex,
  runItemKey,
} from './select-keys';
import { hasText } from './select-text';
import { selectTriggerBoxProps } from './select-trigger-props';
import type {
  FloatingSelectCoreProps,
  SelectItemHandlers,
  SelectKnobProps,
  SelectOption,
  SelectValue,
} from './select-types';
import { useFloatingSelect } from './use-floating-select';
import type { FloatingSelect } from './use-floating-select';
import { useNativeSelect } from './use-native-select';
import type { NativeSelect } from './use-native-select';

export type { SelectOption } from './select-types';

/** Undefined on web (RNW ships no ActionSheetIOS); real on iOS. */
// SAFETY: react-native-web's namespace has no ActionSheetIOS export, so the member is optional at runtime even though the native typings declare it.
const actionSheetIOS = (ReactNative as { ActionSheetIOS?: typeof ReactNative.ActionSheetIOS }).ActionSheetIOS;

/** Table cells draw no border of their own; elsewhere the box takes the knob border width. */
const boxBorderProps = (inTableCell: boolean, knobProps: SelectKnobProps) =>
  inTableCell ? {} : { borderWidth: knobProps.borderRadius.borderWidth };

// ── Types ─────────────────────────────────────────────────────

export interface SelectProps extends BaseFieldProps {
  value?: string | string[];
  defaultValue?: string | string[];
  /**
   * Canonical change handler, consistent with the rest of the field family.
   * Prefer this over `onValueChange`.
   */
  onChange?: (value: string | string[]) => void;
  /** @deprecated Use `onChange` instead. Kept as an alias for the tamagui/Radix name. */
  onValueChange?: (value: string | string[]) => void;
  onBlur?: (...args: never[]) => void;
  options: SelectOption[];
  placeholder?: string;
  groupLabel?: string;
  multiple?: boolean;
  /**
   * Multi-select list order. `selected-first` (default) pins chosen rows to the
   * top, alphabetically among themselves. `stable` keeps `options` order.
   */
  selectedOrder?: SelectedOrder;
  /** Show dismiss button on badges to remove selected items (only applies when multiple=true) */
  dismissible?: boolean;
  /** When true, renders a skeleton placeholder instead of the select */
  skeleton?: boolean;
  'aria-label'?: string;
  /** When true, uses compact sizing */
  compact?: boolean;
  /**
   * Opt into the OS picker on iOS (ActionSheet). Ignored on web, when
   * `multiple` is set, and on Android (the catalog sheet stays). Default false.
   */
  native?: boolean;
}

// ── Lightweight item row (replaces heavy ListItem-based DropdownItem) ──
// Geometry comes from the shared `menuRowFrame` recipe (theme) — the
// same frame DropdownMenu items and MentionInput suggestions use. Listbox
// concerns stay local: `default` cursor, gap, and the form-input color ramp.

// Tamagui maps `focusVisibleStyle` onto mouse/:focus, so the ring is
// painted from `wasKeyboardFocus()` (inset — overlay overflow clips it).
// Rows stay square; the panel radius cuts the corners.
const selectOutlineRest = {
  outlineWidth: 0,
  outlineStyle: 'solid' as const,
  outlineColor: 'transparent',
};
const selectRowOutlineRest = {
  ...selectOutlineRest,
  borderRadius: 0,
};

// A variant fill replaces the frame's whole `backgroundColor` in v3, hover
// clause included, so each fill restates the row hover.
const ROW_HOVER = `hover:${formInputColors.background.focus}`;

const SelectRow = styled(View, {
  name: 'SelectRow',
  ...flattenStateStyles({
    ...menuRowFrame,
    ...selectRowOutlineRest,
    gap: '2',
    cursor: 'default',
    hoverStyle: {
      backgroundColor: formInputColors.background.focus,
      borderRadius: 0,
    },
  }),
  // Do not put outlineWidth here — Tamagui maps these onto mouse :focus and
  // they beat instance ring props. Rows paint the ring via selectItemRingProps.
  variants: {
    selected: {
      true: { backgroundColor: `${formInputColors.background.base} ${ROW_HOVER}`, borderRadius: 0 },
      false: { backgroundColor: `transparent ${ROW_HOVER}` },
    },
    active: {
      true: { backgroundColor: `${formInputColors.background.focus} ${ROW_HOVER}`, borderRadius: 0 },
      false: {},
    },
    size: styled.dynamic<SizeTokens>((val) => ({ height: val })),
  } as const,
});

const GroupHeader = styled(Text, {
  name: 'SelectGroupHeader',
  paddingHorizontal: '3',
  paddingBottom: '2',
  paddingTop: '3',
  fontWeight: '600',
  fontSize: '2',
  opacity: 0.6,
  numberOfLines: 1,
  userSelect: 'none',
  cursor: 'default',
});

// ── Helper to group options ───────────────────────────────────

interface ThemeToken {
  val?: string;
}

/** The Tamagui theme looked up by token name; entries are resolved Variables carrying `val`. */
const useThemeTokens = (): Readonly<Record<string, ThemeToken | undefined>> => useTheme();

// oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- an open bag of DOM attributes that React Native's View props cannot type
type DomAttributeBag = Record<string, unknown>;

/** Selected-value chips sit one step below the control height they live in. */
const chipSizeForControl = (sizeToken: string): ChipProps['size'] => {
  switch (sizeToken) {
    case '3': {
      return '2';
    }
    case '4': {
      return '3';
    }
    case '5': {
      return '4';
    }
    default: {
      return '3';
    }
  }
};

const isTriggerOpenKey = (event: KeyboardEvent) => isActivateKey(event) || isDownKey(event.key) || isUpKey(event.key);

const hoverBackground = (selected: boolean) =>
  selected ? formInputColors.background.base : formInputColors.background.focus;

const rowBackground = (active: boolean, selected: boolean) => {
  if (active) {
    return formInputColors.background.focus;
  }
  return selected ? formInputColors.background.base : 'transparent';
};

/** Trigger rings on keyboard-origin only; list rows inherit that modality. */
const useSelectKeyboardRing = () => {
  const [kbTrigger, setKbTrigger] = useState(false);
  const [kbNav, setKbNav] = useState(false);
  if (isWeb) {
    ensureKeyboardModalityTracking();
  }
  const onTriggerFocus = useCallback(() => {
    if (wasKeyboardFocus()) {
      setKbTrigger(true);
    }
  }, []);
  const onTriggerBlur = useCallback(() => {
    setKbTrigger(false);
  }, []);
  const onTriggerPointerDown = useCallback(() => {
    setKbTrigger(false);
    setKbNav(false);
  }, []);
  return {
    kbTrigger,
    kbNav,
    setKbNav,
    onTriggerFocus,
    onTriggerBlur,
    onTriggerPointerDown,
  };
};

const selectTriggerRingProps = (kbTrigger: boolean, open: boolean) => {
  if (kbTrigger && !open) {
    return { ...keyboardFocusRingProps, 'data-kb-ring': 'true' as const };
  }
  // Focus modality owns the outline; the control recipe owns trigger shape.
  return { ...selectOutlineRest };
};

const selectItemRingProps = (isActive: boolean, kbNav: boolean) => {
  if (isActive && kbNav) {
    return {
      ...keyboardFocusRingProps,
      'data-kb-ring': 'true' as const,
      // Inline beats Tamagui :focus/:focus-visible classes that otherwise
      // clamp outlineWidth back to 0 (same trap as on Tabs).
      style: {
        outline: '2px solid var(--outlineColor, var(--c-outlineColor, CanvasText))',
        outlineOffset: '-2px',
      },
    };
  }
  return { ...selectRowOutlineRest };
};

/**
 * Resolve the selected-mark token to a real paint.
 *
 * An earlier change put `formSelectedColors.mark` ("accentBackground") on the tick, but a
 * phosphor glyph is NOT a Tamagui styled component: its IconBase writes the
 * prop straight into `<svg fill>`. On web "accentBackground" is not a valid
 * paint, so the declaration is dropped and `fill` falls back to its initial
 * value — an opaque BLACK tick, measured 1.19:1 against the `$color2` selected
 * row. On native the shim can only resolve a token the theme in scope actually
 * carries, and the component sub-themes carry no `accentBackground` at all.
 * Resolve it here, where the value becomes a paint — the same shape as
 * `mutedColor` in Combobox. Keyed off the ramp constant so the token stays
 * declared once in colorRamps, and degrading to `$color` ink rather than black
 * when a narrow sub-theme has no accent step.
 */
const useSelectedMarkColor = (): string => {
  const theme = useThemeTokens();
  const entry = theme[formSelectedColors.mark];
  return entry?.val ?? theme.color?.val ?? 'currentColor';
};

/** Paints the Input.Box ring via FocusContext — keyboard-origin only. */
const SyncKeyboardFocusToBox = ({ active }: { active: boolean }) => {
  const { setFocused } = FocusContext.useStyledContext();
  useEffect(() => {
    setFocused(active);
  }, [active, setFocused]);
  return null;
};

// ── Memoized option row ──────────────────────────────────────

const SelectItem = memo(function SelectItem({
  option,
  index,
  isSelected,
  isActive,
  suppressHover,
  handlers,
  setActiveIndex,
  setControlledScrolling,
  optionCount,
}: {
  option: SelectOption;
  index: number;
  isSelected: boolean;
  isActive?: boolean;
  suppressHover?: boolean;
  handlers: RefObject<SelectItemHandlers>;
  setActiveIndex: (index: number) => void;
  setControlledScrolling: (scrolling: boolean) => void;
  optionCount: number;
}) {
  const ctx = handlers.current;
  return (
    <SelectRow
      ref={(node: TamaguiElement | null) => {
        // oxlint-disable-next-line react/immutability -- ctx.listItemsRef is a ref object owned by the parent; registering the row element is the point of a callback ref
        ctx.listItemsRef.current[index] = node instanceof HTMLElement ? node : null;
      }}
      {...ctx.getItemProps({
        onKeyDown(event: KeyboardEvent) {
          runItemKey(
            event,
            { index, count: optionCount, multiple: ctx.multiple },
            {
              select: () => {
                ctx.handleSelect(index);
              },
              close: () => {
                ctx.setOpen(false);
              },
              markKeyboard: () => {
                ctx.setKbNav(true);
              },
              move: (to) => {
                setActiveIndex(to);
                setControlledScrolling(true);
              },
            },
          );
        },
        onClick(event: MouseEvent) {
          if (ctx.allowSelectRef.current) {
            ctx.handleSelect(index, event);
          }
        },
        onFocus() {
          ctx.setKbNav(wasKeyboardFocus());
        },
        onPointerDown() {
          ctx.setKbNav(false);
          // A press on a mounted row is a new gesture, not the release that
          // opened this covering panel. Arm immediately, regardless of time.
          // oxlint-disable-next-line react/immutability -- ref objects owned by the parent; event handlers flip them to arm selection
          ctx.allowMouseUpRef.current = true;
          ctx.allowSelectRef.current = true;
        },
        onMouseUp() {
          if (!ctx.allowMouseUpRef.current) {
            // oxlint-disable-next-line react/immutability -- ref objects owned by the parent; event handlers flip them to arm selection
            ctx.allowMouseUpRef.current = true;
            ctx.allowSelectRef.current = true;
            return;
          }
          if (!ctx.multiple && ctx.allowSelectRef.current) {
            ctx.handleSelect(index);
          }
          if (ctx.selectTimeoutRef.current !== null) {
            clearTimeout(ctx.selectTimeoutRef.current);
          }
          ctx.selectTimeoutRef.current = setTimeout(() => {
            ctx.allowSelectRef.current = true;
          }, 0);
        },
      })}
      {...selectItemRingProps(Boolean(isActive), ctx.kbNav)}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a styled View row inside a floating listbox; a native <option> cannot be styled or placed outside <select>
      role="option"
      tabIndex={-1}
      selected={isSelected}
      active={isActive}
      aria-selected={isSelected}
      data-state={isSelected ? 'active' : 'inactive'}
      height={ctx.knobProps.control.height}
      // Menu rows re-rhythm with the space knob —
      // horizontal inset from the panelPadding token (SP-EDGE, sidebar-row
      // precedent) over menuRowFrame's static $3; in-row gap rides the gap
      // fragment.
      paddingHorizontal={ctx.knobProps.panelPadding.padding}
      {...ctx.knobProps.gap}
      onMouseEnter={() => {
        setActiveIndex(index);
      }}
      {...flattenStateStyles(
        suppressHover
          ? {
              hoverStyle: {
                backgroundColor: rowBackground(isActive === true, isSelected),
              },
            }
          : {
              hoverStyle: {
                backgroundColor: hoverBackground(isSelected),
              },
            },
      )}
      {...transitionProps(ctx.knobProps.transition)}>
      <Text
        fontFamily={ctx.knobProps.body.fontFamily}
        fontWeight={ctx.knobProps.body.fontWeight}
        color={ctx.textColor}
        numberOfLines={1}
        flex={1}>
        {option.label}
      </Text>
      {isSelected && (
        <CheckIcon
          size={14}
          color={ctx.markColor}
        />
      )}
    </SelectRow>
  );
});

// ── Floating Select Core ─────────────────────────────────────

interface SelectValueSlotProps {
  knobProps: SelectKnobProps;
  selectedValues: string[];
  getLabel: (value: string) => string;
  onDismiss: ((value: string) => void) | undefined;
  selectedOption: SelectOption | undefined;
  placeholder: string;
  noUserSelect?: boolean;
}

/** The trigger's content slot: the chip strip for a multi-select, else the selected label or placeholder. */
const SelectValueSlot = ({
  knobProps,
  selectedValues,
  getLabel,
  onDismiss,
  selectedOption,
  placeholder,
  noUserSelect,
}: SelectValueSlotProps) => {
  const hydrationTouch = useTouchSurface();
  const hasChips = selectedValues.length > 0;
  const chipAlign = hasChips ? 'center' : 'flex-start';
  return (
    <View
      flex={1}
      minWidth={0}
      paddingVertical="2"
      justifyContent={chipAlign}
      alignItems={chipAlign}>
      {hasChips ? (
        <View
          flexDirection="row"
          flexWrap="nowrap"
          gap="1-5"
          alignItems="center"
          maxHeight={getFieldHeight(knobProps.sizeToken, 1, hydrationTouch) * 0.75}
          overflow="hidden"
          overflowX="auto">
          {selectedValues.map((v) => (
            <Chip
              key={v}
              size={chipSizeForControl(knobProps.sizeToken)}
              color="gray"
              onDismiss={
                onDismiss
                  ? () => {
                      onDismiss(v);
                    }
                  : undefined
              }>
              {getLabel(v)}
            </Chip>
          ))}
        </View>
      ) : (
        <Text
          {...knobProps.controlType}
          fontFamily={knobProps.body.fontFamily}
          fontWeight={knobProps.body.fontWeight}
          color={selectedOption ? knobProps.textAccentColor : formCommonColors.muted}
          numberOfLines={1}
          userSelect={noUserSelect ? 'none' : undefined}>
          {selectedOption?.label ?? placeholder}
        </Text>
      )}
    </View>
  );
};

const FloatingSelectTrigger = ({
  props,
  s,
  kb,
}: {
  props: FloatingSelectCoreProps;
  s: FloatingSelect;
  kb: ReturnType<typeof useSelectKeyboardRing>;
}) => {
  const { disabled, id, 'aria-label': ariaLabel, hasLabel, knobProps, placeholder, dismissible } = props;
  const { open, setOpen, model, panel, active, interactions } = s;
  const inTableCell = useIsInTableCell();
  const glyphColor = useGlyphColor();

  const referenceProps = interactions.getReferenceProps({
    ref: panel.setReferenceRef,
    onKeyDown(event: KeyboardEvent) {
      if (isTriggerOpenKey(event)) {
        event.preventDefault();
        kb.setKbNav(true);
        setOpen(true);
        active.setActiveIndex(Math.max(model.selectedIndex, 0));
      }
    },
  });
  // SAFETY: getReferenceProps returns plain DOM event handlers; the three below are the only ones the trigger wraps.
  const referenceHandlers = referenceProps as {
    onFocus?: (e: FocusEvent<HTMLDivElement>) => void;
    onBlur?: (e: FocusEvent<HTMLDivElement>) => void;
    onPointerDown?: (e: PointerEvent<HTMLDivElement>) => void;
  };
  const boxEventProps = selectTriggerBoxProps({
    referenceProps,
    disabled,
    open,
    id,
    ariaLabel,
    hasLabel,
    placeholder,
    describedBy: s.describedBy,
  });
  const captureFocusProps = { onFocusCapture: kb.onTriggerFocus };

  return (
    <InputParts.Box
      {...boxEventProps}
      {...selectTriggerRingProps(kb.kbTrigger, open)}
      onFocus={(e: FocusEvent<HTMLDivElement>) => {
        referenceHandlers.onFocus?.(e);
        kb.onTriggerFocus();
      }}
      // XGroup types omit capture-phase handlers; forwarded to the DOM node at
      // runtime (same pattern as AdaptivePopup/FloatingPanel onClickCapture).
      {...captureFocusProps}
      onBlur={(e: FocusEvent<HTMLDivElement>) => {
        referenceHandlers.onBlur?.(e);
        kb.onTriggerBlur();
      }}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        referenceHandlers.onPointerDown?.(e);
        kb.onTriggerPointerDown();
      }}
      data-testid="select-trigger"
      cursor="pointer"
      disabled={disabled}
      // One surface owner (OVERLAY_ANCHOR_GAP rule): the open listbox
      // covers this trigger exactly, so the trigger's outer focus ring
      // must not paint — it would ghost around the panel's corners.
      suppressFocusRing={open}
      size={knobProps.sizeToken}
      {...pickerTriggerContract(knobProps.control.height)}
      paddingHorizontal={knobProps.panelPadding.padding}
      // Chromeless in cells.
      {...boxBorderProps(inTableCell, knobProps)}>
      <SyncKeyboardFocusToBox active={kb.kbTrigger && !open} />
      <SelectValueSlot
        knobProps={knobProps}
        selectedValues={model.selectedValues}
        getLabel={model.getLabel}
        onDismiss={dismissible && !disabled ? model.handleDismiss : undefined}
        selectedOption={model.selectedOption}
        placeholder={placeholder}
        noUserSelect
      />
      <View
        flexShrink={0}
        alignSelf="center">
        <CaretDownIcon
          size={16}
          color={glyphColor}
        />
      </View>
    </InputParts.Box>
  );
};

interface SelectRowsProps {
  s: FloatingSelect;
  handlers: RefObject<SelectItemHandlers>;
  groupLabel: string | undefined;
  headerColor: SelectKnobProps['textAccentColor'];
  paddingHorizontal: SelectKnobProps['panelPadding']['padding'];
  multiple: boolean | undefined;
}

/** The option rows: the display-ordered flat list for multi-select, grouped with headers otherwise. */
const SelectRows = ({ s, handlers, groupLabel, headerColor, paddingHorizontal, multiple }: SelectRowsProps) => {
  const { model, active } = s;
  const rowProps = {
    handlers,
    suppressHover: active.activeIndex != null,
    setActiveIndex: active.setActiveIndex,
    setControlledScrolling: active.setControlledScrolling,
  };
  const multipleOptions = model.readSortedOptions();
  return (
    <>
      {hasText(groupLabel) && (
        <GroupHeader
          color={headerColor}
          paddingHorizontal={paddingHorizontal}>
          {groupLabel}
        </GroupHeader>
      )}
      {multiple
        ? multipleOptions.map((option, i) => (
            <SelectItem
              key={option.value}
              option={option}
              index={i}
              isSelected={model.isSelected(option.value)}
              isActive={i === active.activeIndex}
              optionCount={multipleOptions.length}
              {...rowProps}
            />
          ))
        : model.groupedItems.map((item) =>
            item.type === 'header' ? (
              <GroupHeader
                key={`header-${item.label}`}
                color={headerColor}
                paddingHorizontal={paddingHorizontal}>
                {item.label}
              </GroupHeader>
            ) : (
              <SelectItem
                key={item.option.value}
                option={item.option}
                index={item.flatIndex}
                isSelected={model.isSelected(item.option.value)}
                isActive={item.flatIndex === active.activeIndex}
                optionCount={model.flatOptions.length}
                {...rowProps}
              />
            ),
          )}
    </>
  );
};

const FloatingSelectDropdown = ({
  props,
  s,
  kb,
}: {
  props: FloatingSelectCoreProps;
  s: FloatingSelect;
  kb: ReturnType<typeof useSelectKeyboardRing>;
}) => {
  const { knobProps, groupLabel, multiple } = props;
  const { setOpen, model, panel, active, interactions, commit, pressGuard, listItemsRef, dragProps, overlayStyle } = s;
  const textColor = knobProps.textAccentColor;
  const markColor = useSelectedMarkColor();

  // SAFETY: the empty bag is replaced with the full handler set on the next line, before any row can read it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- placeholder until the assignment below
  const handlersRef = useRef({} as SelectItemHandlers);
  // oxlint-disable-next-line react/refs -- rows read the latest handlers during their own render, so the bag must be current before they render
  handlersRef.current = {
    getItemProps: interactions.getItemProps,
    handleSelect: commit.handleSelect,
    setOpen,
    knobProps,
    textColor,
    markColor,
    allowSelectRef: pressGuard.allowSelectRef,
    allowMouseUpRef: pressGuard.allowMouseUpRef,
    selectTimeoutRef: pressGuard.selectTimeoutRef,
    isTypingRef: interactions.stateRef,
    listItemsRef,
    multiple,
    kbNav: kb.kbNav,
    setKbNav: kb.setKbNav,
  };

  const activateActiveRow = (e: KeyboardEvent) => {
    if (active.activeIndex == null) {
      return;
    }
    const option = model.flatOptions[active.activeIndex];
    if (option != null) {
      commit.handleSelectByOption(option);
    }
    if (closesAfterActivate(e, multiple)) {
      setOpen(false);
    }
  };

  const handleListKeyDown = (e: KeyboardEvent) => {
    active.setControlledScrolling(true);
    const count = model.flatOptions.length;
    const action = count === 0 ? null : listKeyAction(e);
    if (action === null) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (action === 'activate') {
      activateActiveRow(e);
      return;
    }
    kb.setKbNav(true);
    active.setActiveIndex((prev) => nextListIndex(prev, action === 'down', count));
  };

  const pinnedOverlay = overlayStyle.current;
  const pinnedMaxHeightStyle = pinnedOverlay === null ? undefined : { maxHeight: pinnedOverlay.maxHeight };

  return (
    <PanelPortal anchor={panel.triggerRef.current}>
      <FloatingFocusManager
        context={panel.context}
        modal={false}
        initialFocus={-1}>
        <YStack
          outlineWidth={0}
          pointerEvents={panel.visible ? 'auto' : 'none'}
          {...interactions.getFloatingProps({
            ref: panel.refs.setFloating,
            style: {
              position: panel.strategy,
              top: pinnedOverlay?.top ?? panel.y ?? 0,
              left: panel.x ?? 0,
              scrollbarWidth: 'none',
              zIndex: zIndex.dropdown,
              overflow: 'auto',
              ...panel.floatingStyleRef.current,
              ...pinnedMaxHeightStyle,
              boxShadow: '0px 8px 28px rgba(0,0,0,0.12), 0px 2px 6px rgba(0,0,0,0.04)',
              opacity: panel.visible ? 1 : 0,
              transform: panel.visible ? 'scale(1)' : 'scale(0.96)',
              transition: panelTransition,
              transformOrigin: panel.placement.startsWith('top') ? 'bottom left' : 'top left',
              ...dragProps.style,
            },
            onPointerDown: dragProps.onPointerDown,
            onKeyDown: handleListKeyDown,
            onContextMenu(event: MouseEvent) {
              event.preventDefault();
            },
            onScroll: s.handleScroll,
          })}
          backgroundColor="background"
          borderRadius={panel.dropdownRadius}
          borderWidth={panel.hasBorder ? knobProps.borderRadius.borderWidth : 0}
          borderColor={panel.hasBorder ? formInputColors.border.focus : 'transparent'}
          paddingVertical={0}
          data-testid="select-dropdown">
          <ScrollArrow
            direction="up"
            scrollRef={panel.refs.floating}
            visible={panel.arrowUp}
            arrowScrollDirRef={panel.arrowScrollDirRef}
          />
          <SelectRows
            s={s}
            handlers={handlersRef}
            groupLabel={groupLabel}
            headerColor={textColor}
            paddingHorizontal={knobProps.panelPadding.padding}
            multiple={multiple}
          />
          <ScrollArrow
            direction="down"
            scrollRef={panel.refs.floating}
            visible={panel.arrowDown}
            arrowScrollDirRef={panel.arrowScrollDirRef}
          />
        </YStack>
      </FloatingFocusManager>
    </PanelPortal>
  );
};

const FloatingSelectCore = (props: FloatingSelectCoreProps) => {
  const s = useFloatingSelect(props);
  const kb = useSelectKeyboardRing();
  return (
    <>
      <FloatingSelectTrigger
        props={props}
        s={s}
        kb={kb}
      />
      {s.panel.mounted && (
        <FloatingSelectDropdown
          props={props}
          s={s}
          kb={kb}
        />
      )}
    </>
  );
};

// ── Native Select (Sheet-based for iOS/Android) ──────────────

type SelectKeyboard = ReturnType<typeof useSelectKeyboardRing>;

interface NativeViewProps {
  props: FloatingSelectCoreProps;
  n: NativeSelect;
}

/** The trigger's text: the chosen labels joined for multi-select, else the chosen label, else the placeholder. */
const nativeTriggerText = ({ props, n }: NativeViewProps): string => {
  const { multiple, placeholder } = props;
  if (multiple) {
    return n.selectedValues.length > 0 ? n.selectedValues.map(n.getLabel).join(', ') : placeholder;
  }
  return n.selectedOption?.label ?? placeholder;
};

interface NativeRowProps extends NativeViewProps {
  kb: SelectKeyboard;
  option: SelectOption;
  index: number;
  optionId: string;
  markColor: string;
}

const NativeOptionRow = ({ props, n, kb, option, index, optionId, markColor }: NativeRowProps) => {
  const { knobProps } = props;
  const selected = n.isSelected(option.value);
  const active = index === n.activeIndex;
  const row = (
    <View
      key={isWeb ? option.value : undefined}
      {...(isWeb ? { id: optionId, role: 'option' as const, 'aria-selected': selected } : undefined)}
      flexDirection="row"
      alignItems="center"
      borderRadius={0}
      // Sheet rows ride the space knob like the floating
      // menu rows — panelPadding inset + gap fragment.
      {...knobProps.gap}
      paddingHorizontal={knobProps.panelPadding.padding}
      height={knobProps.control.height}
      onPress={
        isWeb
          ? () => {
              n.handleSelect(option.value);
            }
          : undefined
      }
      onMouseEnter={() => {
        n.setActiveIndex(index);
      }}
      onPointerDown={
        isWeb
          ? () => {
              kb.setKbNav(false);
            }
          : undefined
      }
      {...(isWeb ? selectItemRingProps(active, kb.kbNav) : undefined)}
      {...flattenStateStyles({
        hoverStyle: {
          backgroundColor: n.activeIndex == null ? hoverBackground(selected) : rowBackground(active, selected),
        },
        backgroundColor: rowBackground(active, selected),
        pressStyle: { backgroundColor: formInputColors.background.focus },
      })}
      // Native: parent RNPressable owns the hit; disable child stealing.
      pointerEvents={isWeb ? undefined : 'none'}>
      <Text
        fontFamily={knobProps.body.fontFamily}
        fontWeight={knobProps.body.fontWeight}
        color={knobProps.textAccentColor}
        numberOfLines={1}
        flex={1}>
        {option.label}
      </Text>
      {selected && (
        <CheckIcon
          size={14}
          color={markColor}
        />
      )}
    </View>
  );
  if (isWeb) {
    return row;
  }
  // Fabric: Tamagui View onPress does not fire — core Pressable commits.
  return (
    <RNPressable
      onPress={() => {
        n.handleSelect(option.value);
      }}
      accessibilityRole="button"
      accessibilityLabel={option.label}
      accessibilityState={{ selected }}>
      {row}
    </RNPressable>
  );
};

interface NativeListProps extends NativeViewProps {
  kb: SelectKeyboard;
  listboxId: string;
}

/** The option list inside the sheet. Native sheet path: no flex={1} — inside FloatingPanel's RNScrollView (flexGrow:0) it collapses every row but a fragment of the selected one. */
const NativeListContent = ({ props, n, kb, listboxId }: NativeListProps) => {
  const { 'aria-label': ariaLabel, placeholder, multiple, knobProps, groupLabel } = props;
  const fieldA11y = useFieldA11y();
  const markColor = useSelectedMarkColor();
  const { listRef, displayOptions } = n;
  const activeOption = n.activeIndex == null ? undefined : n.displayOptions[n.activeIndex];
  const optionId = (index: number) => `${listboxId}-option-${index}`;
  const listboxDomProps = {
    id: listboxId,
    role: 'listbox' as const,
    'aria-label': ariaLabel ?? fieldA11y?.label ?? placeholder,
    'aria-multiselectable': multiple === true ? true : undefined,
    'aria-hidden': !n.open,
    'aria-activedescendant': activeOption == null ? undefined : optionId(n.activeIndex ?? 0),
    tabIndex: n.open ? 0 : -1,
    onKeyDown: n.handleListKeyDown,
    onFocus: n.handleListFocus,
  };
  // SAFETY: these are DOM-only listbox attributes; the bag is only spread when isWeb, where View renders a div that accepts them.
  // oxlint-disable-next-line anti-slop/no-known-value-widening -- RN's Role type omits listbox, so the typed props would not compile on View
  const webListboxProps = isWeb ? (listboxDomProps as DomAttributeBag) : undefined;
  return (
    // tabIndex/onKeyDown are web-only: on iOS tabIndex makes the container an
    // accessibility element, which merges every option into one unactionable
    // VoiceOver blob.
    <View
      ref={listRef}
      // React Native's Role type omits listbox; these are DOM-only attributes.
      {...webListboxProps}
      outlineStyle="none">
      {hasText(groupLabel) && (
        <Text
          paddingHorizontal={knobProps.panelPadding.padding}
          paddingVertical="2"
          fontFamily={knobProps.body.fontFamily}
          fontWeight="700"
          color={knobProps.textAccentColor}
          opacity={0.5}
          numberOfLines={1}>
          {groupLabel}
        </Text>
      )}
      {displayOptions.map((option, i) => (
        <NativeOptionRow
          key={option.value}
          props={props}
          n={n}
          kb={kb}
          option={option}
          index={i}
          optionId={optionId(i)}
          markColor={markColor}
        />
      ))}
    </View>
  );
};

/** iOS opt-in: the OS action sheet instead of the catalog sheet. */
const IosActionSheetSelect = ({ props, n }: NativeViewProps) => {
  const { options, disabled, id, 'aria-label': ariaLabel, knobProps, onBlur } = props;
  const fieldA11y = useFieldA11y();
  const inTableCell = useIsInTableCell();
  const openNative = () => {
    openIosSelectSheet(actionSheetIOS, {
      options,
      cancelLabel: t('Cancel'),
      disabled,
      onSelect: n.handleSelect,
      onBlur,
    });
  };
  return (
    <RNPressable
      onPress={openNative}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, expanded: false }}
      accessibilityLabel={ariaLabel ?? fieldA11y?.label}
      accessibilityValue={{ text: nativeTriggerText({ props, n }) }}
      style={{ width: '100%' }}>
      <InputParts.Box
        disabled={disabled}
        size={knobProps.sizeToken}
        {...pickerTriggerContract(knobProps.control.height)}
        paddingHorizontal={knobProps.panelPadding.padding}
        pointerEvents="none"
        {...boxBorderProps(inTableCell, knobProps)}
        data-testid="select-trigger"
        id={id}>
        <View
          flex={1}
          minWidth={0}
          paddingVertical="2"
          justifyContent="flex-start"
          alignItems="flex-start">
          <Text
            {...knobProps.controlType}
            fontFamily={knobProps.body.fontFamily}
            fontWeight={knobProps.body.fontWeight}
            color={n.selectedOption ? formCommonColors.text : formCommonColors.muted}
            numberOfLines={1}>
            {nativeTriggerText({ props, n })}
          </Text>
        </View>
        <View
          flexShrink={0}
          alignSelf="center">
          <CaretDownIcon size={16} />
        </View>
      </InputParts.Box>
    </RNPressable>
  );
};

/** Web: the box is the combobox control (ARIA + keyboard). Native: FloatingPanel's trigger Pressable (triggerA11y) is the single accessible node, so the box is excluded from the tree. */
const sheetTriggerA11yProps = (
  props: FloatingSelectCoreProps,
  n: NativeSelect,
  listboxId: string,
  describedBy: string | undefined,
) => {
  if (!isWeb) {
    return { importantForAccessibility: 'no' as const };
  }
  const { 'aria-label': ariaLabel, hasLabel, placeholder, disabled } = props;
  return {
    role: 'combobox' as const,
    'aria-haspopup': 'listbox',
    'aria-expanded': n.open,
    'aria-controls': n.open ? listboxId : undefined,
    'aria-autocomplete': 'none',
    // Standalone (no label): fall back to placeholder so the
    // trigger still has a name (axe button-name). Labeled: the
    // sibling Label wires `aria-labelledby` onto this id itself —
    // naming it here too doubles the spoken name.
    'aria-label': ariaLabel ?? (hasLabel ? undefined : placeholder),
    'aria-describedby': describedBy,
    tabIndex: disabled ? -1 : 0,
  };
};

/** Web-only trigger handlers: the sheet shares the press gesture with FloatingPanel's capture opener, so both open idempotently; native owns its own press. */
const sheetTriggerWebHandlers = (props: FloatingSelectCoreProps, n: NativeSelect, kb: SelectKeyboard) =>
  isWeb
    ? {
        onPress: props.disabled
          ? undefined
          : () => {
              n.setOpen(true);
            },
        onFocus: kb.onTriggerFocus,
        onBlur: kb.onTriggerBlur,
        onPointerDown: kb.onTriggerPointerDown,
        ...selectTriggerRingProps(kb.kbTrigger, n.open),
      }
    : undefined;

const SheetSelect = ({ props, n }: NativeViewProps) => {
  const { id, knobProps, placeholder, disabled, dismissible, onBlur } = props;
  const describedBy = useFieldDescribedBy();
  const fieldA11y = useFieldA11y();
  const inTableCell = useIsInTableCell();
  const glyphColor = useGlyphColor();
  const kb = useSelectKeyboardRing();
  const listboxId = `${id}-listbox`;
  const sheetTransition = knobProps.transition ?? 'medium';
  const triggerValueText = nativeTriggerText({ props, n });
  const { setKbNav } = kb;
  return (
    <FloatingPanel
      open={n.open}
      onOpenChange={(val) => {
        n.setOpen(val);
        if (!val) {
          onBlur?.();
        }
      }}
      sheet
      triggerA11y={{
        label: props['aria-label'] ?? fieldA11y?.label,
        value: triggerValueText,
        hint: fieldA11y?.description,
      }}
      trigger={
        <InputParts.Box
          disabled={disabled}
          size={knobProps.sizeToken}
          {...pickerTriggerContract(knobProps.control.height)}
          paddingHorizontal={knobProps.panelPadding.padding}
          {...boxBorderProps(inTableCell, knobProps)}
          data-testid="select-trigger"
          id={id}
          {...sheetTriggerA11yProps(props, n, listboxId, describedBy)}
          {...sheetTriggerWebHandlers(props, n, kb)}
          onKeyDown={(e: KeyboardEvent) => {
            if (['Enter', ' ', 'ArrowDown', 'ArrowUp', 'j', 'k'].includes(e.key) || e.code === 'Space') {
              e.preventDefault();
              setKbNav(true);
              if (!n.open) {
                n.setOpen(true);
              }
            }
          }}>
          <SyncKeyboardFocusToBox active={kb.kbTrigger && !n.open} />
          <SelectValueSlot
            knobProps={knobProps}
            selectedValues={n.selectedValues}
            getLabel={n.getLabel}
            onDismiss={dismissible && !disabled ? n.handleDismiss : undefined}
            selectedOption={n.selectedOption}
            placeholder={placeholder}
          />
          <View
            flexShrink={0}
            alignSelf="center">
            <CaretDownIcon
              size={16}
              color={glyphColor}
            />
          </View>
        </InputParts.Box>
      }
      scrollable={n.displayOptions.length > 6}
      disabled={disabled}
      contentPadding="none"
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- TransitionProp also admits animation-config objects, which FloatingPanel's string-only transition cannot take
      transition={typeof sheetTransition === 'string' ? sheetTransition : 'medium'}>
      <NativeListContent
        props={props}
        n={n}
        kb={kb}
        listboxId={listboxId}
      />
    </FloatingPanel>
  );
};

const NativeSelectCore = (props: FloatingSelectCoreProps) => {
  const kb = useSelectKeyboardRing();
  const n = useNativeSelect(props, kb);
  if (shouldUseIosNativeSelect({ native: props.native, multiple: props.multiple, isWeb, os: Platform.OS })) {
    return (
      <IosActionSheetSelect
        props={props}
        n={n}
      />
    );
  }
  return (
    <SheetSelect
      props={props}
      n={n}
    />
  );
};

const ReadOnlySelect = ({ knobProps, text, multi }: { knobProps: SelectKnobProps; text: string; multi: boolean }) => (
  <Paragraph
    fontSize={knobProps.sizeToken}
    color={knobProps.textAccentColor}
    paddingVertical="2"
    paddingHorizontal={knobProps.panelPadding.padding}
    fontFamily={knobProps.body.fontFamily}
    fontWeight={knobProps.body.fontWeight}
    {...(multi
      ? undefined
      : {
          borderRadius: knobProps.borderRadius.borderRadius,
          borderWidth: knobProps.borderRadius.borderWidth,
          ...(knobProps.outlined ? { backgroundColor: 'transparent' } : undefined),
        })}
    aria-readonly="true">
    {text}
  </Paragraph>
);

// ── Select (public API) ──────────────────────────────────────

export const Select = (props: SelectProps) => {
  const {
    name,
    form: formProp,
    validators,
    label,
    labelProps,
    helperText,
    error,
    required,
    disabled,
    readOnly,
    size: sizeProp,
    id: idProp,
    value,
    defaultValue,
    onChange,
    // oxlint-disable-next-line typescript/no-deprecated -- the deprecated alias is still honored; both callbacks fire from emitValueChange
    onValueChange,
    onBlur,
    options,
    placeholder = t('Select an option'),
    groupLabel,
    multiple,
    selectedOrder,
    dismissible,
    skeleton,
    compact,
    native,
    'aria-label': ariaLabel,
    ...rest
  } = props;
  // Canonical `onChange` and the alias `onValueChange` both fire from the
  // single emit site in renderSelectContent (same reconciliation as Switch).
  const emitValueChange = (val: string | string[]) => {
    onChange?.(val);
    onValueChange?.(val);
  };
  const { resolvedForm, knobProps, id } = useFormField({
    form: formProp,
    id: idProp,
    compact,
    size: sizeProp,
  });
  const resolvedValidators = useResolvedValidators(required, validators, label, name);
  // Uncontrolled (no `value` prop, no form) still must reflect selections in
  // the trigger — callbacks alone leave the display frozen on the placeholder.
  const [uncontrolledValue, setUncontrolledValue] = useState<SelectValue>(defaultValue);
  const isControlled = value !== undefined;
  const hasLabel = Boolean(label);
  const resolvedSize = sizeProp ?? knobProps.sizeToken;

  // Short single-select lists prefer RadioGroup.
  warnSelectTooFewOptions({
    count: options?.length ?? 0,
    multiple,
    component: 'Select',
    id,
  });
  const viewportGtSm = useViewportGtSm();
  // Sheet on native and below `$sm` (viewport < 640, OVERLAY_BREAKPOINT).
  // Floating from `$sm` up.
  const effectiveGtSm = typeof window === 'undefined' ? false : viewportGtSm;
  const shouldUseSheet = !isWeb || !effectiveGtSm;

  // Render skeleton placeholder
  if (skeleton) {
    return (
      <InputParts size={resolvedSize}>
        {hasLabel && (
          <Skeleton
            variant="text"
            width="30%"
            // Label bone tracks the recipe type channel (skeleton mirrors anatomy).
            height={sizeRecipeForToken(String(resolvedSize)).fontSize}
          />
        )}
        <Skeleton
          variant="rounded"
          width="100%"
          height={knobProps.sizeToken}
        />
      </InputParts>
    );
  }

  const renderSelectContent = (
    selectValue: string | string[] | undefined,
    handleValueChange?: (val: string | string[]) => void,
    handleBlur?: (...args: never[]) => void,
  ) => {
    if (readOnly) {
      return (
        <ReadOnlySelect
          knobProps={knobProps}
          text={readOnlyLabel({ value: selectValue, multiple, options })}
          multi={multiple === true && Array.isArray(selectValue)}
        />
      );
    }
    const SelectCore = shouldUseSheet ? NativeSelectCore : FloatingSelectCore;
    return (
      <SelectCore
        options={options}
        value={selectValue}
        onValueChange={(val) => {
          if (disabled) {
            return;
          }
          handleValueChange?.(val);
          emitValueChange(val);
        }}
        onBlur={handleBlur}
        placeholder={placeholder}
        disabled={disabled}
        id={id}
        aria-label={ariaLabel}
        hasLabel={hasLabel}
        knobProps={knobProps}
        groupLabel={groupLabel}
        multiple={multiple}
        selectedOrder={selectedOrder}
        dismissible={dismissible}
        native={native}
      />
    );
  };

  return (
    <ChoiceFieldShell
      form={resolvedForm}
      name={name}
      defaultValue={defaultValue}
      validators={resolvedValidators}
      id={id}
      label={label}
      labelProps={labelProps}
      error={error}
      helperText={helperText}
      required={required}
      size={sizeProp}
      knobProps={knobProps}
      disabled={disabled}
      onBlur={onBlur}
      inputSize={resolvedSize}
      standaloneValue={value ?? uncontrolledValue}
      standaloneChange={isControlled ? undefined : setUncontrolledValue}
      renderControl={renderSelectContent}
      {...rest}
    />
  );
};
