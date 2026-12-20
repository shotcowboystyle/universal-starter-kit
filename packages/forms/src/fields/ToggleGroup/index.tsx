import {
  ensureKeyboardModalityTracking,
  getGroupPosition,
  hairline,
  hairlineWidth,
  keyboardFocusRingProps,
  pressTargetHitSlop,
  stackRadiusProps,
  useAccentTintedSurface,
  useReadableTextOn,
  wasKeyboardFocus,
} from '@repo/theme';
import type { ComponentProps, Dispatch, ReactNode, SetStateAction } from 'react';
import { useState } from 'react';
import type { LabelProps, SizeTokens } from 'tamagui';
import { SizableText, ToggleGroup as TamaguiToggleGroup, View, isWeb, styled } from 'tamagui';
import { ToggleGroup as UnstyledToggleGroup } from 'tamagui/unstyled';

import { Field, FieldLayout } from '../../FieldLayout';
import { formButtonColors, formCommonColors, formInputColors } from '../../shared/color-ramps';
import { warnBareDisabled } from '../../shared/dev-warn';
import { flattenStateStyles } from '../../shared/flat-states';
import { choiceItemA11y, composeA11yName } from '../../shared/native-a-11y';
import {
  getElevationWrapperProps,
  getFieldError,
  mergeFieldHandler,
  useFormField,
  useResolvedValidators,
} from '../../shared/utils';
import { Skeleton } from '../../Skeleton';
import type { AnyFormApi } from '../../types';
import { hasElevationProp, isString } from '../field-helpers';

type BlurHandler = ComponentProps<typeof FieldLayout>['onBlur'];
type ToggleValue = string | string[];

// Headless Tamagui item: the stock ToggleFrame paints borderWidth:1 +
// margin:-1 on EVERY segment (collapsed-border ButtonGroup). Segmented
// controls (Apple / Carbon / Polaris) mark selection with FILL on
// the chosen item only; the frame owns the one border.
// v2 `unstyled: true` = the unstyled behavior Item (tamagui's Item adds the skin).
const ToggleItemFrame = styled(UnstyledToggleGroup.Item, {
  cursor: 'pointer',
  userSelect: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexDirection: 'row',
  backgroundColor: 'transparent focus:transparent',
  borderColor: 'transparent',
  borderWidth: 0,
  margin: 0,
  outlineWidth: '0px focus:0px focus-visible:0px',
  position: 'relative',
});

/** Theme animationConfig durations — unstyled ToggleFrame drops Tamagui's transition class. */
const SEGMENT_MOTION_MS = new Map([
  ['bouncy', 200],
  ['lazy', 600],
  ['slow', 500],
  ['medium', 250],
  ['quick', 100],
  ['tooltip', 400],
  ['snappy', 80],
  ['gentle', 450],
]);

/** Clears the slot only when it still holds `value`. */
const clearIfHeld = (prev: string | null, value: string): string | null => (prev === value ? null : prev);

const hasText = (value: string | undefined | null): value is string => (value ?? '') !== '';

/** Seam hairline between unselected neighbors, laid along the run's cross axis. */
const seamProps = (orientation: 'horizontal' | 'vertical') =>
  orientation === 'horizontal'
    ? {
        ...hairline.vline,
        top: 8,
        bottom: 8,
        insetInlineEnd: 0,
        flexBasis: hairlineWidth,
      }
    : {
        ...hairline.line,
        insetInlineStart: 8,
        insetInlineEnd: 8,
        bottom: 0,
        flexBasis: hairlineWidth,
      };

/**
 * Single tab stop: the focused segment while focus is inside the group, else
 * the first enabled selected one, else the first enabled one.
 */
/** Roving tab stop is web-only; native has no tab order. */
const webTabIndex = (isTabStop: boolean) => (isWeb ? { tabIndex: isTabStop ? 0 : -1 } : undefined);

const resolveTabStopIndex = (focusedIdx: number, firstSelectedEnabled: number, firstEnabled: () => number): number => {
  if (focusedIdx >= 0) {
    return focusedIdx;
  }
  if (firstSelectedEnabled !== -1) {
    return firstSelectedEnabled;
  }
  return firstEnabled();
};

/** Values present in exactly one of the two selections (multiple mode). */
const toggledValues = (prev: string[], next: string[]): string[] => {
  const prevSet = new Set(prev);
  const nextSet = new Set(next);
  return [...next.filter((v) => !prevSet.has(v)), ...prev.filter((v) => !nextSet.has(v))];
};

/** State recipes may carry border/outline; segments accept FILL only. */
const segmentFillState = (props: { backgroundColor?: string } | undefined): { backgroundColor: string } | undefined => {
  const backgroundColor = props?.backgroundColor;
  return backgroundColor == null ? undefined : { backgroundColor };
};

const ToggleItemWithElevation = ({
  elevationWrapperProps,
  groupedRadius,
  ...props
}: {
  elevationWrapperProps: ReturnType<typeof getElevationWrapperProps>;
  value: string;
  groupedRadius: ReturnType<typeof stackRadiusProps>;
} & ComponentProps<typeof ToggleItemFrame>) => {
  if (hasElevationProp(elevationWrapperProps)) {
    // The segment carries flexBasis 0 to share the run. A column wrapper would
    // read that as its HEIGHT and resolve the whole frame to the two 1px
    // borders, so the wrapper lays out along the row in BOTH
    // orientations and inherits the segment's place in the run.
    return (
      <View
        {...elevationWrapperProps}
        {...groupedRadius}
        flexDirection="row"
        flexGrow={1}
        flexShrink={0}>
        <ToggleItemFrame
          {...props}
          {...groupedRadius}
        />
      </View>
    );
  }
  return (
    <ToggleItemFrame
      {...props}
      {...groupedRadius}
    />
  );
};

export interface ToggleGroupOption {
  label: string;
  value: string;
  icon?: ReactNode;
  disabled?: boolean;
  /**
   * Explains why the item is disabled. Renders as a visible line
   * under the group wired to the item via `aria-describedby`. A bare
   * item-level `disabled` without it DEV-warns `bare-disabled`.
   */
  disabledReason?: string;
  /**
   * Accessible name for THIS segment, overriding `label`. Use it
   * when the segment carries meaning the label text does not: an icon-only
   * segment, or a segment whose state is encoded in fill/weight/position.
   * Native reads it as `accessibilityLabel`, web as `aria-label`.
   */
  accessibilityLabel?: string;
  /** Extra spoken context for this segment (native `accessibilityHint`). */
  accessibilityHint?: string;
}

export interface ToggleGroupProps {
  name?: string;
  form?: AnyFormApi;
  validators?: Parameters<typeof useResolvedValidators>[1];
  label?: ReactNode;
  labelProps?: Omit<LabelProps, 'htmlFor' | 'ref'>;
  helperText?: string;
  error?: string | boolean;
  required?: boolean;
  disabled?: boolean;
  /**
   * Explains why the whole group is disabled. Takes the helper
   * slot while disabled (mirrors error-replaces-helper). A bare `disabled`
   * without it DEV-warns `bare-disabled`.
   */
  disabledReason?: string;
  readOnly?: boolean;
  size?: SizeTokens;
  id?: string;
  type?: 'single' | 'multiple';
  value?: string | string[];
  defaultValue?: string | string[];
  /**
   * Canonical change handler, consistent with the rest of the field family.
   * Prefer this over `onValueChange`.
   */
  onChange?: (value: string | string[]) => void;
  /** @deprecated Use `onChange` instead. Kept as an alias for the tamagui name. */
  onValueChange?: (value: string | string[]) => void;
  onBlur?: BlurHandler;
  options?: ToggleGroupOption[];
  orientation?: 'horizontal' | 'vertical';
  children?: ReactNode;
  /** When true, renders a skeleton placeholder instead of the toggle group */
  skeleton?: boolean;
  /** When true, uses compact sizing */
  compact?: boolean;
  /**
   * Accessible name for the whole group.
   *
   * tamagui does not map `aria-label` onto React Native's
   * `accessibilityLabel`, so on native the web attribute is inert; this prop
   * is the native channel and `aria-label` is accepted as an alias for it.
   *
   * iOS only speaks elements, never non-element containers, so a name set
   * here is PREFIXED onto each segment's accessible name ("Severity, warning")
   * rather than sitting on the frame where nothing would read it. Segments
   * stay individually selectable — the group is never collapsed into one
   * element, which would hide which segment is chosen.
   */
  accessibilityLabel?: string;
  /** Alias for `accessibilityLabel`; also emitted as the web attribute. */
  'aria-label'?: string;
  /** Web-only name reference. Native has no id-based equivalent. */
  'aria-labelledby'?: string;
  /** Extra spoken context for the group (native `accessibilityHint`). */
  accessibilityHint?: string;
}

/** Item reasons render once each under the group; items point at them via aria-describedby (visible without hover). */
const uniqueItemReasonsOf = (options: ToggleGroupOption[] | undefined): string[] => {
  const reasons = new Set<string>();
  for (const o of options ?? []) {
    const reason = o.disabledReason?.trim();
    if (o.disabled === true && hasText(reason)) {
      reasons.add(reason);
    }
  }
  return [...reasons];
};

const itemReasonIdOf = (reasons: string[], id: string, reason: string | undefined): string | undefined => {
  const trimmed = reason?.trim();
  if (!hasText(trimmed)) {
    return undefined;
  }
  const index = reasons.indexOf(trimmed);
  return index === -1 ? undefined : `${id}-item-reason-${index}`;
};

/** Tween fill on the unstyled item via CSS (Tamagui's `transition` token does not emit a class here). animation=none → snap. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Tamagui's transition prop is an open union (token, spring config, array); only a string token maps to a CSS tween
const segmentMotionStyleFor = (transition: unknown) => {
  const motionMs = isString(transition) ? SEGMENT_MOTION_MS.get(transition) : undefined;
  if (!isWeb || motionMs == null) {
    return null;
  }
  return {
    className: 'mp-toggle-transition',
    style: {
      transitionProperty: 'background-color, color, border-color, outline-color',
      transitionDuration: `${motionMs}ms`,
      transitionTimingFunction: 'ease',
    },
  };
};

const isSelectedValue = (type: 'single' | 'multiple', resolvedValue: ToggleValue | undefined, val: string) =>
  type === 'multiple' ? Array.isArray(resolvedValue) && resolvedValue.includes(val) : resolvedValue === val;

/**
 * Roving tabindex (single tab stop): tamagui's vendored roving-focus item
 * hardcodes tabIndex=0 on every segment. Keep exactly one segment in the page
 * tab order — the focused one while focus is inside the group, else the first
 * enabled selected one, else the first enabled one; arrows move within the group.
 */
const tabStopIndexFor = ({
  options,
  groupDisabled,
  focusValue,
  selectedAt,
}: {
  options: ToggleGroupOption[];
  groupDisabled: boolean | undefined;
  focusValue: string | null;
  selectedAt: (value: string) => boolean;
}) => {
  const enabled = (o: ToggleGroupOption) => !(groupDisabled ?? o.disabled);
  const focusedIdx = hasText(focusValue) ? options.findIndex((o) => o.value === focusValue && enabled(o)) : -1;
  const firstSelectedEnabled = options.findIndex((o) => selectedAt(o.value) && enabled(o));
  return resolveTabStopIndex(focusedIdx, firstSelectedEnabled, () => options.findIndex(enabled));
};

/**
 * Web reads the attribute, Android reads the RN prop off the container. iOS
 * reads neither, which is why the name is also prefixed onto every segment.
 */
const groupA11yPropsFor = (groupA11yName: string | undefined, ariaLabelledBy: string | undefined) => ({
  ...(hasText(groupA11yName) ? { 'aria-label': groupA11yName } : undefined),
  ...(hasText(ariaLabelledBy) ? { 'aria-labelledby': ariaLabelledBy } : undefined),
  ...(!isWeb && hasText(groupA11yName)
    ? { accessibilityLabel: groupA11yName, accessibilityRole: 'radiogroup' as const }
    : undefined),
});

interface ToggleShared {
  id: string;
  type: 'single' | 'multiple';
  orientation: 'horizontal' | 'vertical';
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  knobProps: ReturnType<typeof useFormField>['knobProps'];
  control: ReturnType<typeof useFormField>['control'];
  text: ReturnType<typeof useFormField>['text'];
  disabledState: ReturnType<typeof useFormField>['disabledState'];
  elevationWrapperProps: ReturnType<typeof getElevationWrapperProps>;
  selectedFill: string;
  onSelectedLabel: string | undefined;
  segmentHitSlop: ReturnType<typeof pressTargetHitSlop>;
  segmentMotionStyle: ReturnType<typeof segmentMotionStyleFor>;
  kbFocusValue: string | null;
  setFocusValue: Dispatch<SetStateAction<string | null>>;
  setKbFocusValue: Dispatch<SetStateAction<string | null>>;
  groupA11yName: string | undefined;
  accessibilityHint: string | undefined;
  itemReasons: string[];
}

interface ActiveColors {
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
}

const disabledSurfaceFor = (shared: ToggleShared, selected: boolean) =>
  selected ? shared.disabledState.selectedSurfaceKnobProps : shared.disabledState.surfaceKnobProps;

/** Hover/press chrome: disabled wash, else the selected fill, else the recipe (or fallback) fill. */
const segmentStateStyle = (
  shared: ToggleShared,
  state: { selected: boolean; itemDisabled: boolean; activeColors: ActiveColors },
  recipeFill: { backgroundColor: string } | undefined,
  fallbackBackground: string,
) => {
  if (state.itemDisabled) {
    return { ...disabledSurfaceFor(shared, state.selected) };
  }
  if (state.selected) {
    return { ...state.activeColors };
  }
  return { ...(recipeFill ?? { backgroundColor: fallbackBackground }) };
};

const webFocusHandlers = (shared: ToggleShared, optionValue: string) =>
  isWeb
    ? {
        onFocus: () => {
          shared.setFocusValue(optionValue);
          if (wasKeyboardFocus()) {
            shared.setKbFocusValue(optionValue);
          }
        },
        onBlur: () => {
          shared.setFocusValue((prev) => clearIfHeld(prev, optionValue));
          shared.setKbFocusValue((prev) => clearIfHeld(prev, optionValue));
        },
      }
    : undefined;

/**
 * On iOS a styled View is not an accessibility element, so without this block
 * the whole segmented control is absent from the tree. The SEGMENTS carry the
 * semantics, never the frame — an `accessible` frame would collapse them into
 * one element and lose which one is chosen.
 */
const segmentA11yProps = (
  shared: ToggleShared,
  option: ToggleGroupOption,
  selected: boolean,
  itemDisabled: boolean,
) => {
  if (isWeb) {
    return hasText(option.accessibilityLabel) ? { 'aria-label': option.accessibilityLabel } : undefined;
  }
  return choiceItemA11y({
    kind: shared.type === 'multiple' ? 'checkbox' : 'radio',
    name: composeA11yName(shared.groupA11yName, option.accessibilityLabel ?? option.label),
    selected,
    disabled: itemDisabled,
    hint: option.accessibilityHint ?? shared.accessibilityHint,
  });
};

const ToggleSegmentLabel = ({
  shared,
  label,
  selectedLive,
  itemDisabled,
}: {
  shared: ToggleShared;
  label: string;
  selectedLive: boolean;
  itemDisabled: boolean;
}) => {
  const { knobProps, text, disabledState, onSelectedLabel } = shared;
  return (
    <SizableText
      {...flattenStateStyles({
        userSelect: 'none',
        ...knobProps.controlType,
        ...knobProps.body,
        ...(selectedLive && hasText(onSelectedLabel) ? { color: onSelectedLabel } : undefined),
        ...(itemDisabled ? disabledState.textKnobProps : undefined),
        hoverStyle: text.hoverKnobProps,
        pressStyle: text.pressKnobProps,
        focusStyle: text.focusKnobProps,
      })}>
      {label}
    </SizableText>
  );
};

interface ToggleSegmentProps {
  shared: ToggleShared;
  option: ToggleGroupOption;
  index: number;
  count: number;
  selected: boolean;
  nextSelected: boolean;
  isTabStop: boolean;
}

const ToggleSegment = (props: ToggleSegmentProps) => {
  const { shared, option, index, count, selected, nextSelected, isTabStop } = props;
  const { id, orientation, disabled, readOnly, knobProps, control, kbFocusValue } = shared;
  const groupedRadius = stackRadiusProps(
    getGroupPosition(index, count),
    knobProps.borderRadius.borderRadius,
    orientation,
  );
  const itemDisabled = Boolean(disabled ?? option.disabled);
  const itemDescribedBy = option.disabled ? itemReasonIdOf(shared.itemReasons, id, option.disabledReason) : undefined;
  const showSeam = index < count - 1 && !selected && !nextSelected;
  // Selected = FILL. Border stays transparent — never a ring around the
  // chosen segment, and never a border on siblings (Apple / Carbon).
  const activeColors: ActiveColors = {
    backgroundColor: shared.selectedFill,
    borderColor: 'transparent',
    borderWidth: 0,
  };
  const state = { selected, itemDisabled, activeColors };
  const selectedLive = selected && !itemDisabled;
  const focusRing = kbFocusValue === option.value ? keyboardFocusRingProps : { outlineWidth: 0 };

  return (
    <ToggleItemWithElevation
      elevationWrapperProps={shared.elevationWrapperProps}
      groupedRadius={groupedRadius}
      value={option.value}
      id={`${id}-${index}-${option.value}`}
      {...webTabIndex(isTabStop)}
      width="auto"
      height={knobProps.control.height}
      hitSlop={shared.segmentHitSlop}
      flexShrink={0}
      flexGrow={1}
      flexBasis={isWeb ? 0 : undefined}
      paddingHorizontal={knobProps.control.paddingHorizontal}
      gap={knobProps.control.gap}
      {...flattenStateStyles({
        ...shared.segmentMotionStyle,
        borderWidth: 0,
        borderColor: 'transparent',
        margin: 0,
        outlineWidth: 0,
        transition: knobProps.transition,
        disabled: itemDisabled,
        ...(itemDescribedBy === undefined ? undefined : { 'aria-describedby': itemDescribedBy }),
        // A disabled segment drops the live selected
        // fill so the wash owns the chrome; a SELECTED disabled segment takes
        // the recipe's stronger selected tier (Axiom 6).
        ...(selectedLive ? activeColors : undefined),
        ...(itemDisabled ? disabledSurfaceFor(shared, selected) : undefined),
        ...(readOnly === true ? { pointerEvents: 'none' as const } : undefined),
        hoverStyle: segmentStateStyle(
          shared,
          state,
          segmentFillState(control.hoverKnobProps),
          formButtonColors.background.hover,
        ),
        pressStyle: segmentStateStyle(
          shared,
          state,
          segmentFillState(control.pressKnobProps),
          formButtonColors.background.active,
        ),
        // Ring rides the keyboard-focused item (inset, clipped
        // group). Never a selection border. ToggleFrame's focus fill is
        // re-asserted so the accent chip does not gray out on choose.
        focusStyle: {
          ...(selectedLive ? activeColors : undefined),
          ...focusRing,
        },
        focusVisibleStyle: focusRing,
        ...webFocusHandlers(shared, option.value),
        ...(kbFocusValue === option.value ? keyboardFocusRingProps : undefined),
      })}
      {...segmentA11yProps(shared, option, selected, itemDisabled)}>
      {option.icon}
      <ToggleSegmentLabel
        shared={shared}
        label={option.label}
        selectedLive={selectedLive}
        itemDisabled={itemDisabled}
      />
      {showSeam ? (
        <View
          pointerEvents="none"
          position="absolute"
          zIndex={1}
          data-mp-toggle-seam
          {...seamProps(orientation)}
        />
      ) : null}
    </ToggleItemWithElevation>
  );
};

interface ToggleOptionsProps {
  shared: ToggleShared;
  options: ToggleGroupOption[];
  resolvedValue: ToggleValue | undefined;
  focusValue: string | null;
}

const ToggleOptions = ({ shared, options, resolvedValue, focusValue }: ToggleOptionsProps) => {
  const count = options.length;
  const isSelected = (val: string) => isSelectedValue(shared.type, resolvedValue, val);
  const tabStopIndex = tabStopIndexFor({ options, groupDisabled: shared.disabled, focusValue, selectedAt: isSelected });
  return options.map((option, index) => (
    <ToggleSegment
      // oxlint-disable-next-line react-doctor/no-array-index-as-key -- option values may repeat; the index disambiguates the key
      key={`${index}-${option.value}`}
      shared={shared}
      option={option}
      index={index}
      count={count}
      selected={isSelected(option.value)}
      nextSelected={index < count - 1 && isSelected(options[index + 1].value)}
      isTabStop={index === tabStopIndex}
    />
  ));
};

/** Fused outer-radius row, square interiors. */
const ToggleGroupSkeleton = ({
  id,
  label,
  size,
  knobProps,
  orientation,
  optionCount,
}: {
  id: string;
  label: ReactNode;
  size: SizeTokens | undefined;
  knobProps: ToggleShared['knobProps'];
  orientation: 'horizontal' | 'vertical';
  optionCount: number;
}) => {
  const segmentW = knobProps.control.paddingHorizontal * 2 + 40;
  return (
    <FieldLayout
      id={id}
      label={label}
      size={size}
      knobProps={knobProps}>
      <View
        flexDirection={orientation === 'vertical' ? 'column' : 'row'}
        alignSelf="flex-start"
        overflow="hidden"
        {...knobProps.borderRadius}
        {...knobProps.inputSurface}>
        {Array.from({ length: optionCount }, (_, i) => (
          <Skeleton
            key={i}
            variant="rectangular"
            width={segmentW}
            height={knobProps.control.height}
            data-mp-toggle-skeleton
          />
        ))}
      </View>
    </FieldLayout>
  );
};

/** Presses on disabled items never change the value (items stay mounted + explained instead of hiding). */
const isBlockedToggle = ({
  val,
  resolvedValue,
  type,
  disabled,
  readOnly,
  options,
}: {
  val: ToggleValue;
  resolvedValue: ToggleValue | undefined;
  type: 'single' | 'multiple';
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  options: ToggleGroupOption[] | undefined;
}): boolean => {
  if (disabled === true || readOnly === true) {
    return true;
  }
  if (!options) {
    return false;
  }
  const optionDisabled = (v: string) => Boolean(options.find((o) => o.value === v)?.disabled);
  if (type === 'single') {
    return isString(val) && optionDisabled(val);
  }
  const toggled = toggledValues(Array.isArray(resolvedValue) ? resolvedValue : [], Array.isArray(val) ? val : []);
  return toggled.length === 1 && optionDisabled(toggled[0]);
};

interface ToggleGroupViewProps {
  shared: ToggleShared;
  options: ToggleGroupOption[] | undefined;
  children: ReactNode;
  focusValue: string | null;
  resolvedValue: ToggleValue | undefined;
  isControlled: boolean;
  hasError: boolean;
  required: boolean | undefined;
  groupA11yProps: ReturnType<typeof groupA11yPropsFor>;
  onBlur: BlurHandler;
  /** True when a change must be ignored (disabled/read-only/blocked item). */
  isBlocked: (val: ToggleValue) => boolean;
  /** Emits an accepted change to the field, then to the consumer callbacks. */
  onAccept: (val: ToggleValue) => void;
}

const toggleGridProps = (orientation: 'horizontal' | 'vertical') =>
  isWeb
    ? {
        display: 'grid',
        style: {
          gridAutoFlow: orientation === 'vertical' ? 'row' : 'column',
          ...(orientation === 'horizontal' ? { gridAutoColumns: '1fr' } : { gridAutoRows: '1fr' }),
        },
      }
    : undefined;

/** The segmented frame and its per-item reasons. */
const ToggleGroupView = (props: ToggleGroupViewProps) => {
  const { shared, options, children, focusValue, resolvedValue, isControlled, hasError, required } = props;
  const { id, type, orientation, disabled, readOnly, knobProps, elevationWrapperProps } = shared;
  const emptyValue = type === 'multiple' ? [] : '';
  const hasChildren = Boolean(children);
  const optionsNode = options ? (
    <ToggleOptions
      shared={shared}
      options={options}
      resolvedValue={resolvedValue ?? emptyValue}
      focusValue={focusValue}
    />
  ) : null;

  // oxlint-disable-next-line typescript/no-explicit-any -- tamagui's ToggleGroup props are a single/multiple discriminated union keyed on the runtime `type`; one bag serves both arms
  const toggleProps: any = {
    // The ring rides the focused segment, never the group. A
    // container ring is square over the rounded frame and paints on mouse
    // via :focus-within. Segment rings are inset so they survive the clip.
    outlineWidth: 0,
    // Container clip: the group frame owns the
    // radius; clip so square interior seams stay inside the rounded
    // frame. Elevation is the one exception: per-segment shadow
    // wrappers would be cut by the clip.
    borderRadius: knobProps.borderRadius.borderRadius,
    ...(hasElevationProp(elevationWrapperProps) ? undefined : { overflow: 'hidden' as const }),
    type,
    ...(type === 'single' ? { disableDeactivation: true } : undefined),
    ...(isControlled ? { value: resolvedValue ?? emptyValue } : { defaultValue: resolvedValue ?? emptyValue }),
    onValueChange: (val: ToggleValue) => {
      if (!props.isBlocked(val)) {
        props.onAccept(val);
      }
    },
    id,
    disabled,
    orientation,
    flexDirection: orientation === 'vertical' ? 'column' : 'row',
    size: knobProps.sizeToken,
    gap: 0,
    alignSelf: 'flex-start',
    ...(props.onBlur ? { onBlur: props.onBlur } : undefined),
    'aria-required': required ?? undefined,
    'aria-invalid': hasError,
    'aria-readonly': readOnly ?? undefined,
    ...props.groupA11yProps,
  };

  return (
    <>
      <TamaguiToggleGroup
        {...toggleProps}
        {...knobProps.borderRadius}
        {...knobProps.inputSurface}
        overflow="hidden"
        backgroundColor={knobProps.outlined ? 'transparent' : formInputColors.background.base}
        {...toggleGridProps(orientation)}>
        {hasChildren ? children : optionsNode}
      </TamaguiToggleGroup>
      {shared.itemReasons.map((reason, index) => (
        <SizableText
          key={reason}
          id={`${id}-item-reason-${index}`}
          size="1"
          color={formCommonColors.muted}
          data-mp-disabled-reason="true">
          {reason}
        </SizableText>
      ))}
    </>
  );
};

/** Selection fill, the keyboard/roving focus slots and the shared segment context. */
const useToggleShared = (
  componentProps: ToggleGroupProps,
  frame: ReturnType<typeof useFormField>,
  elevationWrapperProps: ReturnType<typeof getElevationWrapperProps>,
) => {
  const { type = 'single', orientation = 'horizontal', disabled, readOnly, options } = componentProps;
  const { knobProps, control, text, disabledState, id } = frame;
  // Selection is ONE accent language across every choice-control
  // family. Segmented-control STRENGTH is pinned at TINTED (not the
  // solid an accent CTA takes).
  const selectedTint = useAccentTintedSurface();
  const selectedFill = selectedTint ?? formButtonColors.border.active;
  const onSelectedLabel = useReadableTextOn(selectedFill);
  // Chromium drops keyboard modality when tamagui's group redirects focus to
  // an item, so :focus-visible/focusVisibleStyle can miss — paint the ring
  // manually on keyboard-origin focus (see theme keyboardFocusRing).
  const [kbFocusValue, setKbFocusValue] = useState<string | null>(null);
  // Roving anchor: while a segment is focused it owns the group's single tab
  // stop (Shift+Tab exits instead of hopping to the selected segment).
  const [focusValue, setFocusValue] = useState<string | null>(null);
  if (isWeb) {
    ensureKeyboardModalityTracking();
  }
  const shared: ToggleShared = {
    id,
    type,
    orientation,
    disabled,
    readOnly,
    knobProps,
    control,
    text,
    disabledState,
    elevationWrapperProps,
    selectedFill,
    onSelectedLabel,
    // Height / pad / gap come from the coordinated size recipe; the
    // 44px floor is hitSlop, never a painted minHeight.
    segmentHitSlop: pressTargetHitSlop(knobProps.control.height),
    segmentMotionStyle: segmentMotionStyleFor(knobProps.transition),
    kbFocusValue,
    setFocusValue,
    setKbFocusValue,
    // One name, two channels. tamagui drops `aria-label` on native, so
    // the prop and the attribute are reconciled here and each platform is handed
    // the spelling it actually reads.
    groupA11yName: componentProps.accessibilityLabel ?? componentProps['aria-label'],
    accessibilityHint: componentProps.accessibilityHint,
    itemReasons: uniqueItemReasonsOf(options),
  };
  return { shared, focusValue };
};

/** Disabled groups/items explain themselves or DEV-warn. */
const warnDisabledReasons = (componentProps: ToggleGroupProps, id: string) => {
  const { disabled, disabledReason, skeleton, options } = componentProps;
  warnBareDisabled({
    component: 'ToggleGroup',
    id,
    disabled: Boolean(disabled),
    disabledReason,
    skip: Boolean(skeleton),
  });
  for (const option of options ?? []) {
    warnBareDisabled({
      component: 'ToggleGroup.Item',
      id: option.value,
      disabled: Boolean(option.disabled) && !disabled,
      disabledReason: option.disabledReason ?? disabledReason,
      skip: Boolean(skeleton),
    });
  }
};

export const ToggleGroup = (componentProps: ToggleGroupProps) => {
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
    disabledReason,
    readOnly,
    size,
    id: idProp,
    value,
    defaultValue,
    onChange,
    // oxlint-disable-next-line typescript/no-deprecated -- `onValueChange` is a supported alias that must keep firing alongside `onChange`
    onValueChange,
    onBlur,
    options,
    children,
    skeleton,
    compact,
    'aria-labelledby': ariaLabelledBy,
  } = componentProps;
  // Canonical `onChange` and the alias `onValueChange` both fire from the
  // single emit site below (same reconciliation as Switch).
  const handleValueChange = (val: ToggleValue) => {
    onChange?.(val);
    onValueChange?.(val);
  };
  const frame = useFormField({ form: formProp, id: idProp, compact });
  const { resolvedForm, knobProps, elevation, id } = frame;
  const resolvedValidators = useResolvedValidators(required, validators, label, name);
  const elevationWrapperProps = getElevationWrapperProps(knobProps, elevation);
  const { shared, focusValue } = useToggleShared(componentProps, frame, elevationWrapperProps);
  warnDisabledReasons(componentProps, id);
  // Group reason takes the helper slot while disabled (same one-slot rule as
  // error-replaces-helper), riding FieldLayout's aria-describedby wiring.
  const resolvedHelperText = disabled === true && hasText(disabledReason?.trim()) ? disabledReason : helperText;

  if (skeleton) {
    return (
      <ToggleGroupSkeleton
        id={id}
        label={label}
        size={size}
        knobProps={knobProps}
        orientation={shared.orientation}
        optionCount={options?.length ?? 3}
      />
    );
  }

  const groupA11yProps = groupA11yPropsFor(shared.groupA11yName, ariaLabelledBy);
  const renderView = (
    resolvedValue: ToggleValue | undefined,
    isControlled: boolean,
    handleChange: ((val: ToggleValue) => void) | undefined,
    handleBlur: BlurHandler,
    hasError: boolean,
  ) => (
    <ToggleGroupView
      shared={shared}
      options={options}
      focusValue={focusValue}
      resolvedValue={resolvedValue}
      isControlled={isControlled}
      hasError={hasError}
      required={required}
      groupA11yProps={groupA11yProps}
      onBlur={handleBlur}
      isBlocked={(val) => isBlockedToggle({ val, resolvedValue, type: shared.type, disabled, readOnly, options })}
      onAccept={(val) => {
        handleChange?.(val);
        handleValueChange(val);
      }}>
      {children}
    </ToggleGroupView>
  );

  if (!resolvedForm || !hasText(name)) {
    return (
      <FieldLayout
        id={id}
        label={label}
        labelProps={labelProps}
        error={error}
        required={required}
        helperText={resolvedHelperText}
        size={size}
        knobProps={knobProps}
        // FieldLayout owns the dimWhole assembly dim (keepLabel pins
        // the sibling label/helper readable) — it needs the disabled state.
        disabled={disabled}>
        {renderView(value ?? defaultValue, value !== undefined, undefined, onBlur, Boolean(error))}
      </FieldLayout>
    );
  }

  return (
    <Field
      form={resolvedForm}
      name={name}
      defaultValue={defaultValue}
      validators={resolvedValidators}>
      {(field) => {
        const resolvedError = getFieldError(field, error);
        return (
          <FieldLayout
            id={id}
            label={label}
            labelProps={labelProps}
            error={resolvedError}
            required={required}
            helperText={resolvedHelperText}
            size={size}
            knobProps={knobProps}
            // See standalone branch — FieldLayout carries dimWhole.
            disabled={disabled}>
            {renderView(
              value ?? field.state.value,
              true,
              (val) => {
                // SAFETY: the field is bound to this group's string | string[] value, so handleChange accepts the value it is given.
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the field API's value type is erased to `never` for a form of unknown shape
                field.handleChange(val as never);
              },
              mergeFieldHandler(field, 'handleBlur', onBlur),
              Boolean(resolvedError),
            )}
          </FieldLayout>
        );
      }}
    </Field>
  );
};

ToggleGroup.Item = TamaguiToggleGroup.Item;
