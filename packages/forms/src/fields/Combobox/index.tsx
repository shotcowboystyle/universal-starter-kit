import { FloatingFocusManager } from '@floating-ui/react';
import { CaretDownIcon, CheckIcon, MagnifyingGlassIcon, PlusIcon, XIcon } from '@phosphor-icons/react';
import {
  useTouchSurface,
  ensureFocusVisibleRing,
  ensureKeyboardModalityTracking,
  keyboardFocusRingProps,
  menuRowFrame,
  useGlyphColor,
  transitionProps,
} from '@repo/theme';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { Fragment, useMemo, useRef, useState, memo } from 'react';
import { Pressable as RNPressable } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import type { ColorTokens, LabelProps, SizeTokens, TamaguiElement } from 'tamagui';
import { Text, View, XStack, YStack, isWeb, styled, useTheme } from 'tamagui';
// v2 `unstyled` Input = the unstyled behavior primitive (tamagui's Input adds the skin).
import { Input as TInput } from 'tamagui/unstyled';

import { Button } from '../../Button';
import { Chip } from '../../Chip';
import type { ChipProps } from '../../Chip';
import { ChoiceFieldShell } from '../../ChoiceFieldShell';
import { useFieldA11y, useFieldDescribedBy } from '../../FieldLayout';
import { FloatingPanel, panelTransition, useViewportGtSm } from '../../FloatingPanel';
import { PanelPortal } from '../../FloatingPanel/PanelPortal';
import { Input as InputParts } from '../../InputParts';
import { searchRowBoxProps } from '../../InputParts/search-row-props';
import { formCommonColors, formInputColors, formSelectedColors } from '../../shared/color-ramps';
import { flattenStateStyles } from '../../shared/flat-states';
import { SyncFocusToOpen, ScrollArrow } from '../../shared/floating-list';
import { useTranslation } from '../../shared/i18n';
import type { SelectionValue } from '../../shared/multi-value';
import { pickerTriggerContract } from '../../shared/picker-trigger-contract';
import { useIsInTableCell } from '../../shared/table-cell-context';
import { getFieldHeight, useFormField, useResolvedValidators } from '../../shared/utils';
import { zIndex } from '../../shared/z-index';
import { Skeleton } from '../../Skeleton';
import { Spinner } from '../../Spinner';
import type { AnyFormApi } from '../../types';
import { readOnlyLabel } from '../read-only-label';
import type { SelectedOrder } from '../selected-order';

import { shellPassthroughProps } from './combobox-props';
import { comboboxTriggerBoxProps } from './combobox-trigger-props';
import type { TriggerBoxProps } from './combobox-trigger-props';
import type {
  ComboboxItemHandlers,
  ComboboxOption,
  CreateHandler,
  FloatingComboboxCoreProps,
  KnobProps,
  SearchHandler,
  TriggerRender,
} from './combobox-types';
import { canLoadMore, nativeLoadMoreDue } from './load-more';
import { useFloatingCombobox } from './use-floating-combobox';
import type { ComboboxModel, FloatingCombobox } from './use-floating-combobox';
import { useNativeCombobox } from './use-native-combobox';
import type { NativeCombobox } from './use-native-combobox';

export type { ComboboxOption } from './combobox-types';

const hasText = (text: string | undefined): text is string => text !== undefined && text !== '';

/** Row fill: the active row wins over the selected row; otherwise `fallback`. */
const rowBackground = (isActive: boolean, isSelected: boolean, fallback?: string) => {
  if (isActive) {
    return formInputColors.background.focus;
  }
  return isSelected ? formInputColors.background.base : fallback;
};

const chipSizeFor = (sizeToken: string): ChipProps['size'] => {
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

const withCreatedOption = (previous: ComboboxOption[], created: ComboboxOption): ComboboxOption[] =>
  previous.some((option) => option.value === created.value) ? previous : [...previous, created];

/** Tamagui types `ref` as Ref<TamaguiElement>; these web-only panels hold DOM refs. */
const asTamaguiRef = <Element extends HTMLElement>(
  ref: React.RefObject<Element | null> | undefined,
): React.Ref<TamaguiElement> | undefined =>
  // SAFETY: the web panel renders DOM elements, so the ref only ever receives HTMLElements.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TamaguiElement also admits native views, which never reach these web-only refs
  ref as React.Ref<TamaguiElement> | undefined;

const toColorToken = (color: string): ColorTokens =>
  // SAFETY: Tamagui resolves raw color strings and `$token` names alike at runtime; the union only models the token form.
  // SAFETY: ColorTokens is narrower than string by typing only
  color as ColorTokens;

const floatingPanelStyle = {
  position: 'fixed',
  top: 0,
  left: 0,
  zIndex: zIndex.dropdown,
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: '0px 8px 28px rgba(0,0,0,0.12), 0px 2px 6px rgba(0,0,0,0.04)',
  transition: panelTransition,
  boxSizing: 'border-box',
} satisfies React.CSSProperties;

const triggerOpenKeys = new Set(['Enter', ' ', 'ArrowDown', 'ArrowUp', 'j', 'k']);

// ── Styled row ───────────────────────────────────────────────

// Menu-row frame: fill (selected/active) and ring are orthogonal.
// Virtual list navigation never DOM-focuses the row, so the keyboard ring is
// painted from `keyboardFocusRingProps` on the active option (activedescendant),
// same as TreeView. focusVisibleStyle remains for the rare real-focus path.
// A variant fill replaces the frame's whole `backgroundColor` in v3, hover
// clause included, so each fill restates the row hover.
const ROW_HOVER = `hover:${formInputColors.background.focus}`;

const ComboboxRow = styled(View, {
  name: 'ComboboxRow',
  ...flattenStateStyles({
    ...menuRowFrame,
    gap: '2',
    cursor: 'default',
    hoverStyle: { backgroundColor: formInputColors.background.focus },
    focusVisibleStyle: ensureFocusVisibleRing({ outlineOffset: -2 }),
  }),
  variants: {
    selected: {
      true: { backgroundColor: `${formInputColors.background.base} ${ROW_HOVER}` },
      false: { backgroundColor: `transparent ${ROW_HOVER}` },
    },
    active: {
      true: { backgroundColor: `${formInputColors.background.focus} ${ROW_HOVER}` },
      false: {},
    },
    size: styled.dynamic<SizeTokens>((val: SizeTokens) => ({ height: val })),
  } as const,
});

const comboboxOptionId = (baseId: string | undefined, index: number) => `${baseId ?? 'combobox'}-opt-${index}`;

const comboboxListboxId = (baseId: string | undefined) => `${baseId ?? 'combobox'}-listbox`;

const listItemRingProps = (keyboardRing: boolean) =>
  keyboardRing ? keyboardFocusRingProps : { outlineWidth: 0 as const };

interface ThemeToken {
  val?: string;
}

/** The Tamagui theme looked up by token name; entries are resolved Variables carrying `val`. */
const useThemeTokens = (): Readonly<Record<string, ThemeToken | undefined>> => useTheme();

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
 * `mutedColor` for the search glyph. Keyed off the ramp constant so the token
 * stays declared once in colorRamps, and degrading to `$color` ink rather than
 * black when a narrow sub-theme has no accent step.
 */
const useSelectedMarkColor = (): string => {
  const theme = useThemeTokens();
  const entry = theme[formSelectedColors.mark];
  return entry?.val ?? theme.color?.val ?? 'currentColor';
};

const GroupHeader = styled(Text, {
  name: 'ComboboxGroupHeader',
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

// ── Types ─────────────────────────────────────────────────────

export interface ComboboxProps {
  options: ComboboxOption[];
  value?: string | string[];
  defaultValue?: string | string[];
  /**
   * Canonical change handler, consistent with the rest of the field family.
   * Prefer this over `onValueChange`.
   */
  onChange?: (value: string | string[]) => void;
  /** @deprecated Use `onChange` instead. */
  onValueChange?: (value: string | string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  onSearch?: SearchHandler;
  loading?: boolean;
  /**
   * Honest async-search failure surface: when set, the dropdown list area
   * shows this message (error-colored) instead of options / empty state.
   */
  searchError?: string;
  /**
   * Label to display for the current single-select value when it is not in
   * `options` (async combobox: show the selected doc's title before any
   * options have loaded). Purely additive — without it the placeholder shows.
   */
  valueLabel?: string;
  /** Single-select: show a clear (×) affordance in the trigger when a value is set. */
  clearable?: boolean;
  /** Called when the user scrolls near the bottom of the list. Use for cursor-based pagination. */
  onLoadMore?: () => void;
  /** Whether more pages are available. Shows a spinner at the bottom when loading more. */
  hasMore?: boolean;
  trigger?: TriggerRender;
  /** Custom triggers stretch by default; content hugs a composite-field adornment. */
  triggerSizing?: 'stretch' | 'content';
  name?: string;
  form?: AnyFormApi;
  validators?: Parameters<typeof useResolvedValidators>[1];
  label?: ReactNode;
  labelProps?: Omit<LabelProps, 'htmlFor' | 'ref'>;
  helperText?: string;
  error?: string | boolean;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  size?: SizeTokens;
  id?: string;
  onBlur?: (...args: never[]) => void;
  popoverWidth?: number;
  tabIndex?: number;
  multiple?: boolean;
  /**
   * Multi-select list order. `selected-first` (default) pins chosen rows to the
   * top, alphabetically among themselves. `stable` keeps `options` order.
   */
  selectedOrder?: SelectedOrder;
  /** Show dismiss button on badges to remove selected items (only applies when multiple=true) */
  dismissible?: boolean;
  /** When true, renders a skeleton placeholder instead of the combobox */
  skeleton?: boolean;
  /** When true, uses compact sizing */
  compact?: boolean;
  /** Allow creating new options when search doesn't match existing options */
  creatable?: boolean;
  /**
   * Called with the typed text. Return an option to select it; the Combobox
   * keeps it listed until `options` carries it. Return nothing to handle
   * creation yourself (a single-value panel still closes).
   */
  onCreate?: CreateHandler;
  /** Label template for the create option. Use {value} as placeholder. Default: 'Create "{value}"' */
  createLabel?: string;
  /** Hide the search input (useful for @mentions where search is provided externally) */
  hideSearch?: boolean;
  /** External search value (used when hideSearch is true) */
  searchValue?: string;
  /** Controlled open state (for external control like @mentions) */
  open?: boolean;
  /** Callback when open state changes */
  onOpenChange?: (open: boolean) => void;
  'aria-label'?: string;
}

const ComboboxItem = memo(function ComboboxItem({
  option,
  index,
  isSelected,
  isActive,
  keyboardRing,
  optionId,
  suppressHover,
  handlers,
}: {
  option: ComboboxOption;
  index: number;
  isSelected: boolean;
  isActive: boolean;
  /** Inset ring on the activedescendant row during keyboard nav only. */
  keyboardRing?: boolean;
  optionId?: string;
  /** When true, disable hoverStyle so only isActive drives the highlight (avoids ghost highlight from stale hover) */
  suppressHover?: boolean;
  handlers: React.RefObject<ComboboxItemHandlers | null>;
}) {
  const ctx = handlers.current;
  if (ctx === null) {
    throw new Error('ComboboxItem rendered before its handlers were set');
  }
  const itemProps = ctx.getItemProps({
    onClick(event: React.MouseEvent) {
      ctx.onSelect(option, index, event);
    },
  });
  // SAFETY: floating-ui's item props are an untyped bag; its `onKeyDown` is a React keyboard handler when present.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the bag is Record<string, unknown> by floating-ui's contract
  const defaultOnKeyDown = itemProps.onKeyDown as ((e: React.KeyboardEvent) => void) | undefined;
  return (
    <ComboboxRow
      ref={(node: TamaguiElement | null) => {
        // SAFETY: option rows render as DOM nodes on the web panel, the only consumer of listItemsRef.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion, react/immutability -- TamaguiElement also admits native views, which never reach this web-only list; the ref callback registers the row in floating-ui's listRef by design
        ctx.listItemsRef.current[index] = node as HTMLElement | null;
      }}
      {...itemProps}
      id={optionId}
      data-combobox-index={index}
      data-active={isActive}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (['j', 'k'].includes(e.key)) {
          ctx.onItemKeyDown?.(e, index);
        } else {
          defaultOnKeyDown?.(e);
        }
      }}
      {...(ctx.onItemHover ? { onMouseEnter: ctx.onItemHover } : {})}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- listbox row on a Tamagui element; native <option> is only valid inside <select>
      role="option"
      tabIndex={-1}
      selected={isSelected}
      active={isActive}
      aria-selected={isSelected}
      data-state={isSelected ? 'active' : 'inactive'}
      height={ctx.knobProps.control.height}
      {...listItemRingProps(Boolean(keyboardRing))}
      {...flattenStateStyles(
        suppressHover
          ? {
              hoverStyle: {
                backgroundColor: rowBackground(isActive, isSelected, 'transparent'),
              },
              backgroundColor: rowBackground(isActive, isSelected),
            }
          : {
              hoverStyle: {
                backgroundColor: isSelected ? formInputColors.background.base : formInputColors.background.focus,
              },
            },
      )}
      // Two-line rows need to grow past the size-variant height.
      {...(hasText(option.description) ? { height: 'auto', paddingVertical: '2' } : undefined)}
      {...transitionProps(ctx.knobProps.transition)}>
      {hasText(option.description) ? (
        <YStack
          flex={1}
          minWidth={0}>
          <Text
            fontFamily={ctx.knobProps.body.fontFamily}
            fontWeight={ctx.knobProps.body.fontWeight}
            color={ctx.textColor}
            numberOfLines={1}>
            {option.label}
          </Text>
          <Text
            fontFamily={ctx.knobProps.body.fontFamily}
            fontSize="2"
            color={formCommonColors.muted}
            numberOfLines={1}>
            {option.description}
          </Text>
        </YStack>
      ) : (
        <Text
          fontFamily={ctx.knobProps.body.fontFamily}
          fontWeight={ctx.knobProps.body.fontWeight}
          color={ctx.textColor}
          numberOfLines={1}
          flex={1}>
          {option.label}
        </Text>
      )}
      {isSelected && (
        <CheckIcon
          size={14}
          color={ctx.markColor}
        />
      )}
    </ComboboxRow>
  );
});

// ── Floating Combobox Core ────────────────────────────────────

interface ComboboxTriggerValueProps {
  showChips: boolean;
  selectedValues: string[];
  getLabel: (value: string) => string;
  handleDismiss: (value: string) => void;
  dismissible?: boolean;
  disabled?: boolean;
  knobProps: KnobProps;
  hydrationTouch: boolean;
  selectedOption?: ComboboxOption;
  showsValueLabel: boolean;
  textColor: string;
  valueLabel?: string;
  placeholder: string;
  userSelect?: 'none';
}

/** The value area of the default trigger: dismissible chips in multi mode, otherwise the label text. */
const ComboboxTriggerValue = (props: ComboboxTriggerValueProps) => {
  const {
    showChips,
    selectedValues,
    getLabel,
    handleDismiss,
    dismissible,
    disabled,
    knobProps,
    hydrationTouch,
    selectedOption,
    showsValueLabel,
    textColor,
    valueLabel,
    placeholder,
    userSelect,
  } = props;
  const chipAlign = showChips ? 'center' : 'flex-start';
  return (
    <View
      flex={1}
      paddingHorizontal="3"
      paddingVertical="2"
      justifyContent={chipAlign}
      alignItems={chipAlign}>
      {showChips ? (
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
              size={chipSizeFor(knobProps.sizeToken)}
              color="gray"
              onDismiss={
                dismissible && !disabled
                  ? () => {
                      handleDismiss(v);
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
          color={selectedOption !== undefined || showsValueLabel ? textColor : formCommonColors.muted}
          numberOfLines={1}
          userSelect={userSelect}>
          {selectedOption?.label ?? (showsValueLabel ? valueLabel : placeholder)}
        </Text>
      )}
    </View>
  );
};

interface ListStatusInput {
  searchError?: string;
  optionCount: number;
  showCreateOption: boolean;
  loading?: boolean;
}

/** Which single status the option list shows: the options, a create row, a loading row, or the empty message. */
const deriveListStatus = ({ searchError, optionCount, showCreateOption, loading }: ListStatusInput) => {
  const hasSearchError = hasText(searchError);
  const showOptionList = !hasSearchError && optionCount > 0;
  const showCreateOnly = !hasSearchError && !showOptionList && showCreateOption;
  const showLoadingRow = !hasSearchError && !showOptionList && !showCreateOnly && loading === true;
  const showEmptyMessage = !hasSearchError && !showOptionList && !showCreateOnly && loading !== true;
  return { hasSearchError, showOptionList, showCreateOnly, showLoadingRow, showEmptyMessage };
};

interface ListStatusRowsProps {
  showLoadingRow: boolean;
  showEmptyMessage: boolean;
  showLoadMore: boolean;
  emptyMessage: string;
  knobProps: KnobProps;
}

/** Loading, empty and load-more rows under the option list. */
const ListStatusRows = ({
  showLoadingRow,
  showEmptyMessage,
  showLoadMore,
  emptyMessage,
  knobProps,
}: ListStatusRowsProps) => (
  <>
    {showLoadingRow && (
      // Async search in flight with nothing loaded yet: a bounded loading
      // row — never a premature "no results".
      <View
        {...knobProps.panelPadding}
        alignItems="center">
        <Spinner size="small" />
      </View>
    )}
    {showEmptyMessage && (
      <View
        {...knobProps.panelPadding}
        alignItems="center">
        <Text
          color={formCommonColors.muted}
          fontSize={knobProps.sizeToken}
          fontFamily={knobProps.body.fontFamily}
          fontWeight={knobProps.body.fontWeight}>
          {emptyMessage}
        </Text>
      </View>
    )}
    {showLoadMore && (
      <View
        padding="2"
        alignItems="center">
        <Spinner size="small" />
      </View>
    )}
  </>
);

interface TriggerStateInput {
  multiple?: boolean;
  value: SelectionValue;
  valueLabel?: string;
  clearable?: boolean;
  disabled?: boolean;
  selectedValues: string[];
  inTableCell: boolean;
  knobProps: KnobProps;
}

/** Flags that decide what the default trigger shows: label vs chips, the clear button, table-cell chrome. */
const deriveTriggerState = ({
  multiple,
  value,
  valueLabel,
  clearable,
  disabled,
  selectedValues,
  inTableCell,
  knobProps,
}: TriggerStateInput) => {
  const canClear = clearable === true && !multiple && !disabled;
  return {
    showsValueLabel: !multiple && value !== undefined && value !== '' && hasText(valueLabel),
    showClear: canClear && !Array.isArray(value) && hasText(value),
    showChips: multiple === true && selectedValues.length > 0,
    tableCellProps: inTableCell ? {} : { borderWidth: knobProps.borderRadius.borderWidth },
  };
};

/** Icon + label shared by every "Create ..." row. */
const CreateRowContent = ({ knobProps, label }: { knobProps: KnobProps; label: string }) => (
  <>
    <PlusIcon
      size={14}
      color={knobProps.textAccentColor}
    />
    <Text
      fontFamily={knobProps.body.fontFamily}
      fontWeight={knobProps.body.fontWeight}
      color={knobProps.textAccentColor}
      numberOfLines={1}
      flex={1}>
      {label}
    </Text>
  </>
);

/** Touch surface, translation and field context both cores read before anything else. */
const useComboboxEnv = () => {
  const hydrationTouch = useTouchSurface();
  if (isWeb) {
    ensureKeyboardModalityTracking();
  }
  const { t } = useTranslation();
  const inTableCell = useIsInTableCell();
  const describedBy = useFieldDescribedBy();
  const glyphColor = useGlyphColor();
  return { hydrationTouch, t, inTableCell, describedBy, glyphColor };
};

interface FloatingViewProps {
  props: FloatingComboboxCoreProps;
  c: FloatingCombobox;
}

/** The id of the highlighted option while the list is open, for `aria-activedescendant`. */
const comboboxActiveDescendant = (open: boolean, activeIndex: number | null, id: string | undefined) =>
  open && activeIndex != null && activeIndex >= 0 ? comboboxOptionId(id, activeIndex) : undefined;

type TriggerEnv = ReturnType<typeof useComboboxEnv>;

interface FloatingTriggerProps extends FloatingViewProps {
  boxProps: TriggerBoxProps;
  env: TriggerEnv;
}

const FloatingCustomTrigger = ({ props, c, boxProps }: FloatingTriggerProps) => {
  const { trigger: triggerRender, triggerSizing = 'stretch', multiple } = props;
  const { selectedOptions, selectedOption, open } = c.model;
  return (
    // Stretch so custom triggers (e.g. Awesomebar) can own their height
    // instead of collapsing inside a shrink-wrapped View (SB-M-1703).
    <View
      {...boxProps}
      data-testid="combobox-trigger"
      width={triggerSizing === 'content' ? 'auto' : '100%'}
      alignSelf="stretch"
      flexShrink={0}
      {...flattenStateStyles({
        outlineWidth: 0,
        focusVisibleStyle: ensureFocusVisibleRing({ outlineOffset: -2 }),
      })}
      style={{
        display: 'flex',
        alignItems: 'stretch',
        width: triggerSizing === 'content' ? 'auto' : '100%',
      }}>
      {triggerRender?.(multiple ? selectedOptions : selectedOption, open)}
    </View>
  );
};

interface ClearValueButtonProps {
  knobProps: KnobProps;
  label: string;
  onClear: () => void;
}

const ClearValueButton = ({ knobProps, label, onClear }: ClearValueButtonProps) => (
  <Button
    size={knobProps.control.height}
    chromeless
    {...pickerTriggerContract(knobProps.control.height)}
    icon=<XIcon size={14} />
    alignSelf="center"
    cursor="pointer"
    tabIndex={-1}
    aria-label={label}
    opacity="0.6 hover:1"
    // useClick opens on mousedown at the trigger — swallow it so
    // clearing never toggles the dropdown.
    onMouseDown={(e: Pick<Event, 'stopPropagation' | 'preventDefault'>) => {
      e.stopPropagation();
      e.preventDefault();
    }}
    onPress={(e: Partial<Pick<Event, 'stopPropagation'>>) => {
      e.stopPropagation?.();
      onClear();
    }}
  />
);

const FloatingDefaultTrigger = ({ props, c, boxProps, env }: FloatingTriggerProps) => {
  const { knobProps, disabled, multiple, dismissible, placeholder, valueLabel, clearable, value, onValueChange } =
    props;
  const { open, selectedValues, selectedOption, getLabel, handleDismiss } = c.model;
  const { showsValueLabel, showClear, showChips, tableCellProps } = deriveTriggerState({
    multiple,
    value,
    valueLabel,
    clearable,
    disabled,
    selectedValues,
    inTableCell: env.inTableCell,
    knobProps,
  });
  return (
    <InputParts.Box
      {...boxProps}
      data-testid="combobox-trigger"
      // Box washes its own chrome when disabled — no opacity dim here
      // (it stacked with the wash and pushed the value text below AA).
      cursor={disabled ? 'not-allowed' : 'pointer'}
      disabled={disabled}
      size={knobProps.sizeToken}
      // One surface owner: a single-value panel COVERS this trigger (panel
      // top = trigger top), so the trigger's outer focus ring must not paint
      // — it would ghost around the panel's corners. A multi-select panel
      // attaches below instead, leaving the trigger on screen and
      // focusable, so it keeps its ring.
      suppressFocusRing={open && !multiple}
      {...pickerTriggerContract(knobProps.control.height)}
      // Chromeless in cells.
      {...tableCellProps}>
      <SyncFocusToOpen open={open} />
      <ComboboxTriggerValue
        showChips={showChips}
        selectedValues={selectedValues}
        getLabel={getLabel}
        handleDismiss={handleDismiss}
        dismissible={dismissible}
        disabled={disabled}
        knobProps={knobProps}
        hydrationTouch={env.hydrationTouch}
        selectedOption={selectedOption}
        showsValueLabel={showsValueLabel}
        textColor={knobProps.textAccentColor}
        valueLabel={valueLabel}
        placeholder={placeholder}
        userSelect="none"
      />
      {showClear && (
        <ClearValueButton
          knobProps={knobProps}
          label={env.t('Clear')}
          onClear={() => {
            onValueChange?.('');
          }}
        />
      )}
      <View
        paddingInlineEnd="2"
        alignSelf="center">
        <CaretDownIcon
          size={16}
          color={env.glyphColor}
        />
      </View>
    </InputParts.Box>
  );
};

const FloatingTrigger = ({ props, c }: FloatingViewProps) => {
  const { id, disabled, tabIndexOverride, hideSearch, 'aria-label': ariaLabel, hasLabel, placeholder } = props;
  const { model, panel, active, keyboard, interactions } = c;
  const env = useComboboxEnv();
  const listboxId = comboboxListboxId(id);
  const referenceProps = interactions.getReferenceProps({
    ref: panel.panel.setReferenceRef,
    onKeyDown(event: KeyboardEvent) {
      if (triggerOpenKeys.has(event.key) || event.code === 'Space') {
        event.preventDefault();
        keyboard.setKeyboardNav(true);
        model.setOpen(true);
        active.setActiveIndex(0);
      }
    },
  });
  const boxProps = comboboxTriggerBoxProps({
    referenceProps,
    disabled,
    tabIndexOverride,
    open: model.open,
    listboxId,
    hideSearch,
    activeDescendant: comboboxActiveDescendant(model.open, active.activeIndex, id),
    id,
    ariaLabel,
    hasLabel,
    placeholder,
    describedBy: env.describedBy,
  });
  const TriggerView = props.trigger ? FloatingCustomTrigger : FloatingDefaultTrigger;
  return (
    <TriggerView
      props={props}
      c={c}
      boxProps={boxProps}
      env={env}
    />
  );
};

interface SearchBarProps {
  props: FloatingComboboxCoreProps;
  model: ComboboxModel;
  inputRef: RefObject<HTMLInputElement | null>;
  onKeyDown: (event: KeyboardEvent) => void;
  listboxId: string;
  activeDescendant: string | undefined;
}

const FloatingSearchBar = ({ props, model, inputRef, onKeyDown, listboxId, activeDescendant }: SearchBarProps) => {
  const { knobProps, searchPlaceholder, loading } = props;
  const { filter, open, setInternalFilter } = model;
  return (
    <InputParts size={knobProps.sizeToken}>
      <InputParts.Box {...searchRowBoxProps}>
        <InputParts.Section>
          <InputParts.Icon adornment="leading">
            <MagnifyingGlassIcon />
          </InputParts.Icon>
        </InputParts.Section>
        <InputParts.Section>
          <InputParts.Area
            ref={asTamaguiRef(inputRef)}
            defaultValue=""
            onChangeText={(text: string) => {
              setInternalFilter(text);
            }}
            placeholder={searchPlaceholder}
            onKeyDown={onKeyDown}
            aria-autocomplete="list"
            aria-controls={listboxId}
            aria-activedescendant={activeDescendant}
            aria-expanded={open}
          />
        </InputParts.Section>
        {loading && (
          <InputParts.Section>
            <InputParts.Icon adornment="trailing">
              <Spinner size="small" />
            </InputParts.Icon>
          </InputParts.Section>
        )}
        {!loading && filter !== '' && (
          <InputParts.Section>
            <InputParts.Button
              onPress={() => {
                setInternalFilter('');
              }}>
              <InputParts.Icon>
                <XIcon />
              </InputParts.Icon>
            </InputParts.Button>
          </InputParts.Section>
        )}
      </InputParts.Box>
    </InputParts>
  );
};

interface CreateOptionRowProps {
  /** `inline` follows the option rows; `solo` stands alone when nothing else matched. */
  variant: 'inline' | 'solo';
  id: string;
  index: number;
  activeIndex: number | null;
  keyboardRing: boolean;
  knobProps: KnobProps;
  label: string;
  onPress: () => void;
}

const CreateOptionRow = ({
  variant,
  id,
  index,
  activeIndex,
  keyboardRing,
  knobProps,
  label,
  onPress,
}: CreateOptionRowProps) => {
  const solo = variant === 'solo';
  const isActive = index === activeIndex;
  const activeFill = isActive ? formInputColors.background.focus : 'transparent';
  let hoverStyle: { backgroundColor: string } | undefined;
  if (activeIndex != null) {
    hoverStyle = { backgroundColor: activeFill };
  } else if (solo) {
    hoverStyle = { backgroundColor: formInputColors.background.focus };
  }
  return (
    <ComboboxRow
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- listbox row on a Tamagui element; native <option> is only valid inside <select>
      role="option"
      aria-selected={false}
      tabIndex={-1}
      id={id}
      selected={false}
      active={isActive}
      height={knobProps.control.height}
      data-combobox-index={index}
      data-active={isActive}
      {...listItemRingProps(isActive && keyboardRing)}
      {...flattenStateStyles({
        backgroundColor: isActive || solo ? activeFill : undefined,
        hoverStyle,
        pressStyle: solo ? { backgroundColor: formInputColors.background.focus } : undefined,
      })}
      onPress={onPress}
      {...transitionProps(knobProps.transition)}>
      <CreateRowContent
        knobProps={knobProps}
        label={label}
      />
    </ComboboxRow>
  );
};

interface OptionListProps extends FloatingViewProps {
  handlers: RefObject<ComboboxItemHandlers | null>;
}

/** Everything inside the scrolling list: the error, the options (or a lone create row), and the status rows. */
const FloatingOptionList = ({ props, c, handlers }: OptionListProps) => {
  const { id, knobProps, createLabel = 'Create "{value}"', searchError, loading, hasMore, emptyMessage } = props;
  const { model, active, keyboard } = c;
  const { filter, groupedItems, navigableOptions, showCreateOption, isSelected, handleCreate } = model;
  const { hasSearchError, showOptionList, showCreateOnly, showLoadingRow, showEmptyMessage } = deriveListStatus({
    searchError,
    optionCount: navigableOptions.length,
    showCreateOption,
    loading,
  });
  const createRow = (variant: CreateOptionRowProps['variant']) => {
    const index = showCreateOption ? navigableOptions.length : -1;
    return (
      <CreateOptionRow
        variant={variant}
        id={comboboxOptionId(id, index)}
        index={index}
        activeIndex={active.activeIndex}
        keyboardRing={keyboard.listKeyboardRing}
        knobProps={knobProps}
        label={createLabel.replace('{value}', filter.trim())}
        onPress={handleCreate}
      />
    );
  };
  return (
    <>
      {hasSearchError && (
        <View
          {...knobProps.panelPadding}
          alignItems="center">
          <Text
            color={formCommonColors.error}
            fontSize="3"
            fontFamily={knobProps.body.fontFamily}
            fontWeight={knobProps.body.fontWeight}>
            {searchError}
          </Text>
        </View>
      )}
      {showOptionList && (
        <Fragment key={filter}>
          {groupedItems.map((item) =>
            item.type === 'header' ? (
              <GroupHeader
                key={`header-${item.label}`}
                color={knobProps.textAccentColor}
                data-combobox-group-header="">
                {item.label}
              </GroupHeader>
            ) : (
              <ComboboxItem
                key={item.option.value}
                option={item.option}
                index={item.flatIndex}
                optionId={comboboxOptionId(id, item.flatIndex)}
                isSelected={isSelected(item.option.value)}
                isActive={item.flatIndex === active.activeIndex}
                keyboardRing={item.flatIndex === active.activeIndex && keyboard.listKeyboardRing}
                suppressHover={active.activeIndex != null}
                handlers={handlers}
              />
            ),
          )}
          {showCreateOption && createRow('inline')}
        </Fragment>
      )}
      {showCreateOnly && createRow('solo')}
      <ListStatusRows
        showLoadingRow={showLoadingRow}
        showEmptyMessage={showEmptyMessage}
        showLoadMore={Boolean(hasMore && loading)}
        emptyMessage={emptyMessage}
        knobProps={knobProps}
      />
    </>
  );
};

const FloatingComboboxPanel = ({ props, c }: FloatingViewProps) => {
  const { id, knobProps, hideSearch } = props;
  const { model, active, keys, selection, interactions, listItemsRef } = c;
  const { panel, listScrollRef, searchInputRef, handleListScroll, dragProps } = c.panel;
  const markColor = useSelectedMarkColor();
  const listboxId = comboboxListboxId(id);
  const handleListPointerDown = dragProps.onPointerDown;
  const handlersRef = useRef<ComboboxItemHandlers | null>(null);
  // oxlint-disable-next-line react/refs -- rows read the latest handlers during their own render, so the bag must be current before they render
  handlersRef.current = {
    getItemProps: interactions.getItemProps,
    onSelect: selection.handleSelect,
    onItemKeyDown: keys.handleItemKeyDown,
    knobProps,
    textColor: knobProps.textAccentColor,
    markColor,
    listItemsRef,
  };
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
            id: listboxId,
          })}
          backgroundColor="background"
          borderRadius={panel.dropdownRadius}
          borderWidth={panel.hasBorder ? knobProps.borderRadius.borderWidth : 0}
          borderColor={panel.hasBorder ? formInputColors.border.focus : 'transparent'}
          style={{
            ...floatingPanelStyle,
            opacity: panel.visible ? 1 : 0,
            transform: panel.visible ? 'scale(1)' : 'scale(0.96)',
            transformOrigin: panel.placement.startsWith('top') ? 'bottom left' : 'top left',
          }}
          data-testid="combobox-dropdown">
          {!hideSearch && (
            <FloatingSearchBar
              props={props}
              model={model}
              inputRef={searchInputRef}
              onKeyDown={keys.handleSearchKeyDown}
              listboxId={listboxId}
              activeDescendant={comboboxActiveDescendant(model.open, active.activeIndex, id)}
            />
          )}
          <YStack
            ref={asTamaguiRef(listScrollRef)}
            overflow="scroll"
            flex={1}
            minHeight={0}
            onScroll={handleListScroll}
            onMouseMove={active.handleListMouseMove}
            onPointerDown={handleListPointerDown}
            style={dragProps.style}>
            <ScrollArrow
              direction="up"
              scrollRef={listScrollRef}
              visible={panel.arrowUp}
              arrowScrollDirRef={panel.arrowScrollDirRef}
            />
            <FloatingOptionList
              props={props}
              c={c}
              handlers={handlersRef}
            />
            <ScrollArrow
              direction="down"
              scrollRef={listScrollRef}
              visible={panel.arrowDown}
              arrowScrollDirRef={panel.arrowScrollDirRef}
            />
          </YStack>
        </YStack>
      </FloatingFocusManager>
    </PanelPortal>
  );
};

const FloatingComboboxCore = (props: FloatingComboboxCoreProps) => {
  const c = useFloatingCombobox(props);
  return (
    <>
      <FloatingTrigger
        props={props}
        c={c}
      />
      {c.panel.panel.mounted && (
        <FloatingComboboxPanel
          props={props}
          c={c}
        />
      )}
    </>
  );
};

// ── Native Combobox (Sheet-based for iOS/Android) ─────────────

const comboboxSearchHeader = (
  knobProps: FloatingComboboxCoreProps['knobProps'],
  filter: string,
  setFilter: (v: string) => void,
  searchPlaceholder: string,
  textColor: string,
  mutedColor: string,
  loading: boolean,
  onKeyDown?: (e: React.KeyboardEvent) => void,
  inputRef?: React.RefObject<HTMLInputElement | null>,
) => (
  <XStack
    alignItems="center"
    gap="2"
    paddingHorizontal="3"
    height={knobProps.control.height}
    borderBottomWidth={1}
    borderBottomColor={formCommonColors.divider}>
    <MagnifyingGlassIcon
      size={16}
      color={mutedColor}
    />
    <TInput
      ref={asTamaguiRef(inputRef)}
      flex={1}
      placeholder={searchPlaceholder}
      // iOS VoiceOver: name the search box (placeholder alone is value-only).
      {...(isWeb ? undefined : { accessibilityLabel: searchPlaceholder })}
      value={filter}
      onChangeText={setFilter}
      onKeyDown={onKeyDown}
      fontFamily={knobProps.body.fontFamily}
      fontWeight={knobProps.body.fontWeight}
      color={textColor}
      placeholderTextColor={toColorToken(mutedColor)}
      autoFocus
    />
    {loading && <Spinner size="small" />}
    {!loading && filter !== '' && (
      <View
        onPress={() => {
          setFilter('');
        }}
        opacity={0.6}>
        <XIcon size={16} />
      </View>
    )}
  </XStack>
);

interface NativeCreateRowProps {
  id: string;
  index: number;
  activeIndex: number | null;
  keyboardRing: boolean;
  knobProps: KnobProps;
  label: string;
  onPress: () => void;
  onHover: () => void;
}

/** The "Create ..." row in the sheet-mode list. */
const NativeCreateRow = ({
  id,
  index,
  activeIndex,
  keyboardRing,
  knobProps,
  label,
  onPress,
  onHover,
}: NativeCreateRowProps) => (
  <View
    flexDirection="row"
    alignItems="center"
    gap="2"
    paddingHorizontal="3"
    height={knobProps.control.height}
    {...listItemRingProps(index === activeIndex && keyboardRing)}
    {...flattenStateStyles({
      hoverStyle:
        activeIndex == null
          ? { backgroundColor: formInputColors.background.focus }
          : { backgroundColor: index === activeIndex ? formInputColors.background.focus : 'transparent' },
      backgroundColor: index === activeIndex ? formInputColors.background.focus : 'transparent',
      pressStyle: { backgroundColor: formInputColors.background.focus },
    })}
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- listbox row on a Tamagui element; native <option> is only valid inside <select>
    role="option"
    aria-selected={false}
    id={id}
    data-combobox-index={index}
    data-active={index === activeIndex}
    onPress={onPress}
    onMouseEnter={onHover}>
    <CreateRowContent
      knobProps={knobProps}
      label={label}
    />
  </View>
);

interface NativeViewProps {
  props: FloatingComboboxCoreProps;
  n: NativeCombobox;
}

/** The option's label, with its muted description underneath when it has one. */
const OptionLabel = ({
  option,
  knobProps,
  textColor,
}: {
  option: ComboboxOption;
  knobProps: KnobProps;
  textColor: string;
}) =>
  hasText(option.description) ? (
    <YStack
      flex={1}
      minWidth={0}>
      <Text
        fontFamily={knobProps.body.fontFamily}
        fontWeight={knobProps.body.fontWeight}
        color={textColor}
        numberOfLines={1}>
        {option.label}
      </Text>
      <Text
        fontFamily={knobProps.body.fontFamily}
        fontSize="2"
        color={formCommonColors.muted}
        numberOfLines={1}>
        {option.description}
      </Text>
    </YStack>
  ) : (
    <Text
      fontFamily={knobProps.body.fontFamily}
      fontWeight={knobProps.body.fontWeight}
      color={textColor}
      numberOfLines={1}
      flex={1}>
      {option.label}
    </Text>
  );

interface NativeOptionRowProps extends NativeViewProps {
  option: ComboboxOption;
  index: number;
  markColor: string;
}

/** One option in the sheet: its group header (when the group starts here) and the pressable row. */
const NativeOptionRow = ({ props, n, option, index, markColor }: NativeOptionRowProps) => {
  const { id, knobProps } = props;
  const { model, highlight, commit } = n;
  const textColor = knobProps.textAccentColor;
  const selected = model.isSelected(option.value);
  const active = index === highlight.activeIndex;
  const previousGroup = index > 0 ? model.navigableOptions[index - 1].group : undefined;
  const showGroupHeader = hasText(option.group) && option.group !== previousGroup;
  const select = () => {
    commit.handleSelect(option);
  };
  const optionRow = (
    <View
      flexDirection="row"
      alignItems="center"
      gap="2"
      paddingHorizontal="3"
      {...listItemRingProps(active && highlight.listKeyboardRing)}
      {...(hasText(option.description)
        ? { minHeight: knobProps.control.height, paddingVertical: '2' }
        : { height: knobProps.control.height })}
      {...(isWeb ? {} : { pointerEvents: 'none' as const })}
      {...flattenStateStyles({
        hoverStyle:
          highlight.activeIndex == null
            ? { backgroundColor: selected ? formInputColors.background.base : formInputColors.background.focus }
            : { backgroundColor: rowBackground(active, selected, 'transparent') },
        backgroundColor: rowBackground(active, selected, 'transparent'),
        pressStyle: { backgroundColor: formInputColors.background.focus },
      })}
      id={comboboxOptionId(id, index)}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- listbox row on a Tamagui element; native <option> is only valid inside <select>
      role="option"
      aria-selected={selected}
      data-combobox-index={index}
      data-active={active}
      onPress={isWeb ? select : undefined}
      onMouseEnter={() => {
        highlight.setKeyboardNav(false);
        highlight.setActiveIndex(index);
      }}>
      <OptionLabel
        option={option}
        knobProps={knobProps}
        textColor={textColor}
      />
      {selected && (
        <CheckIcon
          size={14}
          color={markColor}
        />
      )}
    </View>
  );
  return (
    <View>
      {showGroupHeader && (
        <GroupHeader
          color={textColor}
          data-combobox-group-header="">
          {option.group}
        </GroupHeader>
      )}
      {isWeb ? (
        optionRow
      ) : (
        <RNPressable
          onPress={select}
          accessibilityRole="button"
          accessibilityLabel={option.label}
          accessibilityState={{ selected }}>
          {optionRow}
        </RNPressable>
      )}
    </View>
  );
};

const NativeOptionList = ({ props, n }: NativeViewProps) => {
  const { id, knobProps, createLabel = 'Create "{value}"', searchError, loading, hasMore, emptyMessage } = props;
  const { model, highlight, commit, listRef } = n;
  const { filter, navigableOptions, showCreateOption, handleCreate } = model;
  const markColor = useSelectedMarkColor();
  const { hasSearchError, showOptionList, showCreateOnly, showLoadingRow, showEmptyMessage } = deriveListStatus({
    searchError,
    optionCount: navigableOptions.length,
    showCreateOption,
    loading,
  });
  const createOptionIndex = showCreateOption ? navigableOptions.length : -1;
  const createRow = (
    <NativeCreateRow
      id={comboboxOptionId(id, createOptionIndex)}
      index={createOptionIndex}
      activeIndex={highlight.activeIndex}
      keyboardRing={highlight.listKeyboardRing}
      knobProps={knobProps}
      label={createLabel.replace('{value}', filter.trim())}
      onPress={handleCreate}
      onHover={() => {
        highlight.setKeyboardNav(false);
        highlight.setActiveIndex(createOptionIndex);
      }}
    />
  );
  // role="listbox" is a valid ARIA role but outside RN's `Role` union; this web-only bag forwards it to the DOM node.
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type, anti-slop/no-known-value-widening -- untyped on purpose: the spread bypasses RN's Role union for a valid web-only ARIA role
  const webListboxProps: Record<string, unknown> = {
    tabIndex: 0,
    onKeyDown: commit.handleListKeyDown,
    role: 'listbox',
    id: comboboxListboxId(id),
  };
  return (
    // tabIndex/onKeyDown are web-only: on iOS tabIndex makes the container an
    // accessibility element, which merges every option into one unactionable
    // VoiceOver blob.
    <View
      ref={asTamaguiRef(listRef)}
      // role="listbox" is a valid ARIA role but outside RN's `Role` union;
      // this web-only bag forwards it to the DOM node (house Record cast).
      {...(isWeb ? webListboxProps : undefined)}
      outlineWidth={0}
      // Native sheet: flex={1} inside FloatingPanel ScrollView collapses rows.
    >
      {hasSearchError && (
        <View
          {...knobProps.panelPadding}
          alignItems="center">
          <Text
            color={formCommonColors.error}
            fontSize="3"
            fontFamily={knobProps.body.fontFamily}
            fontWeight={knobProps.body.fontWeight}>
            {searchError}
          </Text>
        </View>
      )}
      {showOptionList && (
        <>
          {navigableOptions.map((option, i) => (
            <NativeOptionRow
              key={option.value}
              props={props}
              n={n}
              option={option}
              index={i}
              markColor={markColor}
            />
          ))}
          {showCreateOption && createRow}
        </>
      )}
      {showCreateOnly && createRow}
      <ListStatusRows
        showLoadingRow={showLoadingRow}
        showEmptyMessage={showEmptyMessage}
        showLoadMore={Boolean(hasMore && loading)}
        emptyMessage={emptyMessage}
        knobProps={knobProps}
      />
    </View>
  );
};

interface NativeTriggerProps extends NativeViewProps {
  env: ReturnType<typeof useComboboxEnv>;
}

/** Both trigger shapes share one accessible control. The sheet wrapper's capture handler also opens it, so pointer activation is idempotent. */
const nativeTriggerProps = ({ props, n, env }: NativeTriggerProps) => {
  const { id, disabled, hideSearch, 'aria-label': ariaLabel, hasLabel, placeholder } = props;
  const { model, highlight, commit } = n;
  const activeDescendant = comboboxActiveDescendant(model.open, highlight.activeIndex, id);
  return {
    id,
    ...(isWeb
      ? {
          role: 'combobox' as const,
          'aria-haspopup': 'listbox' as const,
          'aria-expanded': model.open,
          'aria-controls': comboboxListboxId(id),
          'aria-activedescendant': hideSearch ? activeDescendant : undefined,
          'aria-autocomplete': hideSearch ? ('list' as const) : undefined,
          'aria-label': ariaLabel ?? (hasLabel ? undefined : placeholder),
          'aria-describedby': env.describedBy,
          tabIndex: disabled ? -1 : 0,
        }
      : { importantForAccessibility: 'no' as const }),
    onPress:
      isWeb && !disabled
        ? () => {
            commit.handleOpenChange(true);
          }
        : undefined,
    onKeyDown: (event: KeyboardEvent) => {
      if (disabled) {
        return;
      }
      if (triggerOpenKeys.has(event.key) || event.code === 'Space') {
        event.preventDefault();
        highlight.setKeyboardNav(true);
        if (!model.open) {
          commit.handleOpenChange(true);
        }
      }
    },
  };
};

const NativeCustomTrigger = ({ props, n, env }: NativeTriggerProps) => {
  const { trigger: triggerRender, triggerSizing = 'stretch', multiple } = props;
  const { selectedOptions, selectedOption, open } = n.model;
  const triggerProps = nativeTriggerProps({ props, n, env });
  return (
    <View
      data-testid="combobox-trigger"
      width={triggerSizing === 'content' ? 'auto' : '100%'}
      alignSelf="stretch"
      flexShrink={0}
      {...flattenStateStyles({
        outlineWidth: 0,
        focusVisibleStyle: ensureFocusVisibleRing({ outlineOffset: -2 }),
      })}
      style={{
        display: 'flex',
        alignItems: 'stretch',
        width: triggerSizing === 'content' ? 'auto' : '100%',
      }}
      {...triggerProps}>
      {triggerRender?.(multiple ? selectedOptions : selectedOption, open)}
    </View>
  );
};

const NativeDefaultTrigger = ({ props, n, env }: NativeTriggerProps) => {
  const { knobProps, disabled, multiple, dismissible, placeholder, valueLabel, clearable, value } = props;
  const { open, selectedValues, selectedOption, getLabel, handleDismiss } = n.model;
  const triggerProps = nativeTriggerProps({ props, n, env });
  const { showsValueLabel, showChips, tableCellProps } = deriveTriggerState({
    multiple,
    value,
    valueLabel,
    clearable,
    disabled,
    selectedValues,
    inTableCell: env.inTableCell,
    knobProps,
  });
  return (
    <InputParts.Box
      data-testid="combobox-trigger"
      // Box washes its own chrome when disabled — no opacity dim here
      // (it stacked with the wash and pushed the value text below AA).
      cursor={disabled ? 'not-allowed' : 'pointer'}
      disabled={disabled}
      size={knobProps.sizeToken}
      // One surface owner: a single-value FloatingPanel COVERS this trigger
      // (panel top = trigger top), so the trigger's outer focus ring must not
      // paint — it would ghost around the panel's corners. A multi-select
      // panel attaches below instead, so it keeps its ring.
      suppressFocusRing={open && !multiple}
      {...pickerTriggerContract(knobProps.control.height)}
      // Chromeless in cells.
      {...tableCellProps}
      {...triggerProps}>
      <ComboboxTriggerValue
        showChips={showChips}
        selectedValues={selectedValues}
        getLabel={getLabel}
        handleDismiss={handleDismiss}
        dismissible={dismissible}
        disabled={disabled}
        knobProps={knobProps}
        hydrationTouch={env.hydrationTouch}
        selectedOption={selectedOption}
        showsValueLabel={showsValueLabel}
        textColor={knobProps.textAccentColor}
        valueLabel={valueLabel}
        placeholder={placeholder}
      />
      <View
        paddingInlineEnd="2"
        alignSelf="center">
        <CaretDownIcon
          size={16}
          color={env.glyphColor}
        />
      </View>
    </InputParts.Box>
  );
};

/** The sheet only takes a token string; a config-object transition falls back to `medium`. */
const sheetTransitionToken = (transition: KnobProps['transition']): string =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- TransitionProp is a token string or a config object; the sheet only takes the token
  typeof transition === 'string' ? transition : 'medium';

/** Pagination on the sheet's native scroll view. */
const loadMoreScrollProps = ({ onLoadMore, hasMore, loading }: FloatingComboboxCoreProps) => {
  const enabled = canLoadMore({ onLoadMore, hasMore, loading });
  return {
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
      const metrics = {
        layoutHeight: layoutMeasurement.height,
        offsetY: contentOffset.y,
        contentHeight: contentSize.height,
      };
      if (nativeLoadMoreDue({ enabled, ...metrics })) {
        onLoadMore?.();
      }
    },
    scrollEventThrottle: 100,
  };
};

const NativeComboboxCore = (props: FloatingComboboxCoreProps) => {
  const {
    'aria-label': ariaLabel,
    knobProps,
    disabled,
    hideSearch,
    loading,
    onSearch,
    onValueChange,
    placeholder,
    searchPlaceholder,
    triggerSizing = 'stretch',
    multiple,
    clearable,
    value,
    valueLabel,
  } = props;
  const n = useNativeCombobox(props);
  const env = useComboboxEnv();
  const fieldA11y = useFieldA11y();
  const theme = useThemeTokens();
  const mutedColor = theme.color7?.val ?? 'color7';
  const { model, commit } = n;
  const { filter, setInternalFilter, filtered, selectedValues, selectedOption, getLabel } = model;
  const { showClear } = deriveTriggerState({
    multiple,
    value,
    valueLabel,
    clearable,
    disabled,
    selectedValues,
    inTableCell: env.inTableCell,
    knobProps,
  });
  const multiValueText = selectedValues.length > 0 ? selectedValues.map(getLabel).join(', ') : placeholder;
  const triggerValueText = multiple ? multiValueText : (selectedOption?.label ?? placeholder);
  const TriggerView = props.trigger ? NativeCustomTrigger : NativeDefaultTrigger;
  return (
    <FloatingPanel
      open={model.open}
      onOpenChange={commit.handleOpenChange}
      sheet
      // Search-driven comboboxes open the sheet tall: results stream in as
      // the user types, so a content-fit sheet would open as a sliver.
      sheetFill={Boolean(onSearch)}
      trigger={
        <TriggerView
          props={props}
          n={n}
          env={env}
        />
      }
      triggerSizing={triggerSizing}
      triggerEnd={
        showClear ? (
          <Button
            size={knobProps.sizeToken}
            chromeless
            minWidth={44}
            minHeight={44}
            aria-label={env.t('Clear')}
            icon=<XIcon size={14} />
            onPress={() => onValueChange?.('')}
          />
        ) : undefined
      }
      triggerA11y={{
        label: ariaLabel ?? fieldA11y?.label,
        value: triggerValueText,
        hint: fieldA11y?.description,
      }}
      header={
        hideSearch
          ? undefined
          : comboboxSearchHeader(
              knobProps,
              filter,
              setInternalFilter,
              searchPlaceholder,
              knobProps.textAccentColor,
              mutedColor,
              loading ?? false,
              commit.handleSearchKeyDown,
              n.searchInputRef,
            )
      }
      // Async-search comboboxes (Awesomebar, Link fields) open with few or no
      // options and stream results as the user types — open the sheet tall
      // (FloatingPanel `scrollable` → percent snap points) so the keyboard and
      // incoming results have room, instead of a fit-height sliver that shows
      // only the search input.
      scrollable={Boolean(onSearch) || filtered.length > 6}
      disabled={disabled}
      contentPadding="none"
      transition={sheetTransitionToken(knobProps.transition ?? 'medium')}
      scrollViewProps={loadMoreScrollProps(props)}>
      <NativeOptionList
        props={props}
        n={n}
      />
    </FloatingPanel>
  );
};

// ── Combobox (public API) ─────────────────────────────────────

/** Options created through `onCreate` stay listed (and are reported) until `options` carries them. */
const useCreatedOptions = (options: ComboboxOption[], onCreate: CreateHandler | undefined) => {
  const [createdOptions, setCreatedOptions] = useState<ComboboxOption[]>([]);
  const knownOptions = useMemo(() => {
    const unlisted = createdOptions.filter((c) => !options.some((o) => o.value === c.value));
    return unlisted.length ? [...options, ...unlisted] : options;
  }, [options, createdOptions]);
  const handleCreateOption = useMemo(
    () =>
      onCreate &&
      ((typed: string) => {
        const created = onCreate(typed);
        if (created) {
          setCreatedOptions((prev) => withCreatedOption(prev, created));
        }
        return created;
      }),
    [onCreate],
  );
  return { createdOptions, knownOptions, handleCreateOption };
};

/** Sheet on native and below `$sm` (viewport < 640, OVERLAY_BREAKPOINT). Floating from `$sm` up. */
const useSheetMode = (): boolean => {
  const viewportGtSm = useViewportGtSm();
  const effectiveGtSm = typeof window === 'undefined' ? false : viewportGtSm;
  return !isWeb || !effectiveGtSm;
};

const useComboboxCopy = ({ placeholder, searchPlaceholder, emptyMessage }: ComboboxProps) => {
  const { t } = useTranslation();
  return {
    placeholder: placeholder ?? t('Select...'),
    searchPlaceholder: searchPlaceholder ?? t('Search...'),
    emptyMessage: emptyMessage ?? t('No results found.'),
  };
};

const ComboboxSkeleton = ({ hasLabel, size }: { hasLabel: boolean; size: SizeTokens }) => (
  <InputParts size={size}>
    {hasLabel && (
      <Skeleton
        variant="text"
        width="30%"
        height={14}
      />
    )}
    <Skeleton
      variant="rounded"
      width="100%"
      height={size}
    />
  </InputParts>
);

const ReadOnlyCombobox = ({ knobProps, text }: { knobProps: KnobProps; text: string }) => (
  <Text
    fontSize={knobProps.sizeToken}
    color={knobProps.textAccentColor}
    paddingVertical="2"
    paddingHorizontal="3"
    fontFamily={knobProps.body.fontFamily}
    fontWeight={knobProps.body.fontWeight}>
    {text}
  </Text>
);

interface ControlShared {
  id: string;
  hasLabel: boolean;
  knobProps: KnobProps;
  knownOptions: ComboboxOption[];
  createdOptions: ComboboxOption[];
  handleCreateOption: CreateHandler | undefined;
  shouldUseSheet: boolean;
  copy: ReturnType<typeof useComboboxCopy>;
}

interface ComboboxControlProps {
  props: ComboboxProps;
  shared: ControlShared;
  selectValue: SelectionValue;
  handleValueChange?: (value: string | string[]) => void;
  handleBlur?: (...args: never[]) => void;
}

/** The value editor: read-only text, or the floating / sheet core wired to the field's change handlers. */
const ComboboxControl = ({ props, shared, selectValue, handleValueChange, handleBlur }: ComboboxControlProps) => {
  const { id, hasLabel, knobProps, knownOptions, createdOptions, handleCreateOption, shouldUseSheet, copy } = shared;
  const { options, onSearch, valueLabel, disabled, multiple, onChange } = props;
  if (props.readOnly) {
    return (
      <ReadOnlyCombobox
        knobProps={knobProps}
        text={readOnlyLabel({ value: selectValue, multiple, options: knownOptions, valueLabel })}
      />
    );
  }
  const ComboboxCore = shouldUseSheet ? NativeComboboxCore : FloatingComboboxCore;
  return (
    <ComboboxCore
      options={onSearch ? options : knownOptions}
      value={selectValue}
      onValueChange={(value) => {
        if (disabled) {
          return;
        }
        handleValueChange?.(value);
        // Canonical `onChange` and the alias `onValueChange` both fire from
        // this single emit site (same reconciliation as Switch).
        onChange?.(value);
        // oxlint-disable-next-line typescript/no-deprecated -- the deprecated alias is still honored at the single emit site
        props.onValueChange?.(value);
      }}
      onBlur={handleBlur}
      placeholder={copy.placeholder}
      searchPlaceholder={copy.searchPlaceholder}
      emptyMessage={copy.emptyMessage}
      onSearch={onSearch}
      loading={props.loading}
      searchError={props.searchError}
      valueLabel={valueLabel ?? createdOptions.find((o) => o.value === selectValue)?.label}
      clearable={props.clearable}
      onLoadMore={props.onLoadMore}
      hasMore={props.hasMore}
      disabled={disabled}
      id={id}
      aria-label={props['aria-label']}
      hasLabel={hasLabel}
      tabIndexOverride={props.tabIndex}
      popoverWidth={props.popoverWidth}
      trigger={props.trigger}
      triggerSizing={props.triggerSizing}
      knobProps={knobProps}
      multiple={multiple}
      selectedOrder={props.selectedOrder}
      dismissible={props.dismissible}
      creatable={props.creatable}
      onCreate={handleCreateOption}
      createLabel={props.createLabel}
      hideSearch={props.hideSearch}
      searchValue={props.searchValue}
      open={props.open}
      onOpenChange={props.onOpenChange}
    />
  );
};

export const Combobox = (props: ComboboxProps) => {
  const {
    options,
    value: valueProp,
    defaultValue,
    trigger,
    name,
    form: formProp,
    validators,
    label,
    labelProps,
    helperText,
    error,
    required,
    disabled,
    size: sizeProp,
    id: idProp,
    onBlur,
    skeleton,
    compact,
    onCreate,
  } = props;
  const rest = shellPassthroughProps(props);
  const copy = useComboboxCopy(props);
  const hasLabel = Boolean(label);
  const { resolvedForm, knobProps, id } = useFormField({ form: formProp, id: idProp, compact });
  const resolvedValidators = useResolvedValidators(required, validators, label, name);
  // Uncontrolled (no `value` prop, no form) still must reflect selections in
  // the trigger — callbacks alone leave the display frozen on the placeholder.
  const [uncontrolledValue, setUncontrolledValue] = useState<SelectionValue>(defaultValue);
  const standaloneChange = valueProp === undefined ? setUncontrolledValue : undefined;
  const standaloneValue = valueProp ?? uncontrolledValue;
  const { createdOptions, knownOptions, handleCreateOption } = useCreatedOptions(options, onCreate);
  const shouldUseSheet = useSheetMode();
  const inputSize = sizeProp ?? knobProps.sizeToken;

  if (skeleton) {
    return (
      <ComboboxSkeleton
        hasLabel={hasLabel}
        size={inputSize}
      />
    );
  }

  const shared = { id, hasLabel, knobProps, knownOptions, createdOptions, handleCreateOption, shouldUseSheet, copy };
  const renderControl = (
    selectValue: SelectionValue,
    handleValueChange?: (value: string | string[]) => void,
    handleBlur?: (...args: never[]) => void,
  ) => (
    <ComboboxControl
      props={props}
      shared={shared}
      selectValue={selectValue}
      handleValueChange={handleValueChange}
      handleBlur={handleBlur}
    />
  );

  if (trigger) {
    // User callbacks fire once at the emit site above — passing them again as
    // the internal handler double-fired `onValueChange` per change.
    return renderControl(standaloneValue, standaloneChange, onBlur);
  }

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
      inputSize={inputSize}
      standaloneValue={standaloneValue}
      standaloneChange={standaloneChange}
      renderControl={renderControl}
      {...rest}
    />
  );
};
