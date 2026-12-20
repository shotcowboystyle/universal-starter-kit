import { useResolvedKnobs } from '@repo/theme';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { FontSizeTokens, LabelProps as TamaguiLabelProps, SizeTokens } from 'tamagui';
import { isWeb, Label as TamaguiLabel, YStack } from 'tamagui';

import { formatRequiredMarkSuffix, mapHouseRequiredMarking, useRequiredMarking } from '../required-marking';
import type { RequiredMarkMode } from '../required-marking';
import { formCommonColors } from '../shared/color-ramps';
import { flattenStateStyles } from '../shared/flat-states';

export interface LabelProps extends Omit<TamaguiLabelProps, 'size'> {
  /** Type step. Do not pass a control-height `sizeToken`. */
  size?: SizeTokens | TamaguiLabelProps['size'];
  required?: boolean;
  requiredMarking?: RequiredMarkMode;
  /**
   * Polaris `labelAccessibilityVisibility="exclusive"` / GOV.UK visually hidden:
   * stays in the a11y tree and keeps `htmlFor`, takes no layout.
   */
  hidden?: boolean;
  /** GOV.UK label-as-page-heading: type from the heading recipe, wrapped in `h1`. */
  asPageHeading?: boolean;
  error?: boolean;
  disabled?: boolean;
}

const visuallyHidden = {
  position: 'absolute' as const,
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden' as const,
  ...(isWeb ? { whiteSpace: 'nowrap' as const, borderWidth: 0 } : { opacity: 0 }),
};

const labelCursor = (htmlFor: string | undefined, disabled = false) => {
  if (disabled) {
    return 'not-allowed';
  }
  return htmlFor !== undefined && htmlFor !== '' ? 'pointer' : 'default';
};

const useLabelMarkMode = (
  requiredMarkingProp: RequiredMarkMode | undefined,
  house: Parameters<typeof mapHouseRequiredMarking>[0],
) => {
  const markingCtx = useRequiredMarking();
  return requiredMarkingProp ?? markingCtx?.mode ?? mapHouseRequiredMarking(house);
};

type LabelKnobs = ReturnType<typeof useResolvedKnobs>['knobProps'];

/** The default-size token (v2 `$true`) is the 4 stop; v3 has no `true` token key. */
const typeStep = (size: FontSizeTokens): Exclude<FontSizeTokens, true> => (size === true ? '4' : size);

const labelType = (knobProps: LabelKnobs, typeSize: FontSizeTokens, asPageHeading = false) =>
  asPageHeading
    ? {
        ...knobProps.heading,
        fontSize: typeStep(knobProps.pageTitle.size),
        lineHeight: typeStep(knobProps.pageTitle.size),
      }
    : { fontSize: typeStep(typeSize), lineHeight: typeStep(typeSize) };

/** Disabled-but-readable labels keep full opacity; dim-whole ones take the assembly dim; hidden ones leave layout. */
const labelStateProps = (
  disabledState: ReturnType<typeof useResolvedKnobs>['disabledState'],
  disabled = false,
  hidden = false,
) => {
  const keepLabelReadable = disabled && disabledState.style !== 'dimWhole';
  return {
    opacity: keepLabelReadable ? 1 : undefined,
    ...(disabled && !keepLabelReadable ? disabledState.assemblyKnobProps : undefined),
    ...(hidden ? visuallyHidden : undefined),
  };
};

/** Real <h1> wherever a DOM exists (web + happy-dom). Tamagui `tag` leaks as an attribute on RN-web. Native uses header role. */
const PageHeadingWrap = ({ children }: { children: ReactNode }) => {
  if (typeof document !== 'undefined') {
    return createElement('h1', { style: { margin: 0, padding: 0 } }, children);
  }
  return (
    <YStack
      accessibilityRole="header"
      margin={0}
      padding={0}>
      {children}
    </YStack>
  );
};

export const Label = (labelProps: LabelProps) => {
  const {
    size,
    required,
    requiredMarking: requiredMarkingProp,
    hidden,
    asPageHeading,
    error,
    disabled,
    htmlFor,
    // oxlint-disable-next-line typescript/no-unsafe-assignment -- tamagui types label `children` as any
    children,
    ...props
  } = labelProps;
  const { knobProps, disabledState } = useResolvedKnobs();
  const markMode = useLabelMarkMode(requiredMarkingProp, knobProps.requiredMarking);
  const suffix = formatRequiredMarkSuffix(required, markMode);
  // SAFETY: `size` is a type-scale step here (the prop forbids control-height tokens), and the `$n` names SizeTokens and FontSizeTokens share are the ones that reach this point.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
  const typeSize = (size as FontSizeTokens | undefined) ?? knobProps.label.fontSize;
  const color = error ? formCommonColors.error : knobProps.textAccentColor;

  const node = (
    <TamaguiLabel
      {...flattenStateStyles({
        htmlFor,
        // T-LABEL: body metrics + label type fragment + textAccentColor.
        // Never pass sizeToken as Tamagui `size` — that variant runs
        // getButtonSized and inflates line-height to control height.
        ...knobProps.body,
        ...knobProps.label,
        ...labelType(knobProps, typeSize, asPageHeading),
        fontWeight: '400',
        color,
        cursor: labelCursor(htmlFor, disabled),
        display: 'flex',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        ...labelStateProps(disabledState, disabled, hidden),
        pressStyle: { color },
        hoverStyle: { color },
        focusStyle: { color },
        ...props,
      })}>
      {children}
      {suffix}
    </TamaguiLabel>
  );

  return asPageHeading && !hidden ? <PageHeadingWrap>{node}</PageHeadingWrap> : node;
};
