import { ImageIcon } from '@phosphor-icons/react';
import { flattenStateStyles } from '@repo/forms/shared/flat-states';
import {
  MIN_PRESS_TARGET,
  pressTargetHitSlop,
  pressTargetStyle,
  stackRadiusProps,
  useGroupPosition,
  useResolvedKnobs,
} from '@repo/theme';
import type { GroupOrientation, GroupPosition } from '@repo/theme';
import type { ReactNode } from 'react';
import { Image as TamaguiImage, View, isWeb } from 'tamagui';
import type { ViewProps } from 'tamagui';

import { Skeleton } from '../../Skeleton';

import { hasThumbnailSize, isNumber, isString, thumbnailPx as resolveThumbnailPx } from './shared';
import type { ImagePlaceholder, ImageProps, ImageStatus } from './types';

export type { ImageStatus } from './types';

export type ImageFrameProps = Omit<ViewProps, 'children' | 'onPress' | 'disabled' | 'fill'> & {
  children?: ReactNode;
  alt: string;
  fill?: boolean;
  framed?: boolean;
  compact?: boolean;
  groupPosition?: GroupPosition;
  groupOrientation?: GroupOrientation;
  thumbnailPx?: number;
  size?: ImageProps['size'];
  objectFit?: ImageProps['objectFit'];
  objectPosition?: string;
  // Accept the RN/Tamagui `onPress` shape ((event) => void | null | undefined);
  // the frame only ever calls it with zero args, so a bottom-arg type fits.
  onPress?: ((...args: never[]) => void) | null;
  disabled?: boolean;
  hasSource: boolean;
  status: ImageStatus;
  placeholder?: ImagePlaceholder;
  placeholderSrc?: string;
  fallback?: ReactNode;
};

const glyphSize = (px: number): number => Math.max(14, Math.min(28, Math.round(px * 0.42)));

const DefaultFallback = ({ px }: { px: number }) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <View
      data-image-fallback=""
      width="100%"
      height="100%"
      minHeight={px}
      alignItems="center"
      justifyContent="center"
      backgroundColor="color3">
      <ImageIcon
        size={glyphSize(px)}
        color={knobProps.textAccentColor}
      />
    </View>
  );
};

const hasText = (value: string | undefined): value is string => value !== undefined && value !== '';

const resolveVisualPx = (
  thumbnailPx: number | undefined,
  width: ViewProps['width'],
  height: ViewProps['height'],
): number | undefined => {
  if (thumbnailPx !== undefined) {
    return thumbnailPx;
  }
  return isNumber(width) && isNumber(height) ? Math.min(width, height) : undefined;
};

const isHeightOnly = (opts: {
  width: ViewProps['width'];
  height: ViewProps['height'];
  aspectRatio: ViewProps['aspectRatio'];
  square: boolean;
  fill: boolean;
}): boolean => {
  const onlyHeightGiven = opts.height !== undefined && opts.width === undefined && opts.aspectRatio === undefined;
  return onlyHeightGiven && !opts.square && !opts.fill;
};

const resolveRadiusValue = (borderRadius: ViewProps['borderRadius'], fallback: string | number | undefined) =>
  isString(borderRadius) || isNumber(borderRadius) ? borderRadius : fallback;

const pressA11yProps = (opts: {
  hasPress: boolean;
  disabled: boolean;
  alt: string;
  onKeyDown: (e: { key?: string; preventDefault?: () => void }) => void;
}) => {
  if (!opts.hasPress) {
    return isWeb ? null : { accessible: false };
  }
  if (isWeb) {
    return {
      role: 'button' as const,
      tabIndex: opts.disabled ? -1 : 0,
      'aria-label': opts.alt || undefined,
      'aria-disabled': opts.disabled || undefined,
      onKeyDown: opts.onKeyDown,
    };
  }
  return {
    accessibilityRole: 'button' as const,
    accessibilityLabel: opts.alt || undefined,
    accessibilityState: { disabled: opts.disabled },
  };
};

const SKELETON_PLACEHOLDERS = new Set<ImagePlaceholder>(['blur', 'skeleton']);

const BlurPlaceholder = ({ src, objectFit }: { src: string; objectFit: ImageProps['objectFit'] }) => (
  <TamaguiImage
    src={src}
    alt=""
    width="100%"
    height="100%"
    objectFit={objectFit ?? 'cover'}
    {...(isWeb ? { style: { filter: 'blur(12px)' } } : { blurRadius: 12 })}
  />
);

const placeholderContent = (
  placeholder: ImagePlaceholder,
  placeholderSrc: string | undefined,
  objectFit: ImageProps['objectFit'],
): ReactNode => {
  if (placeholder === 'blur' && hasText(placeholderSrc)) {
    return (
      <BlurPlaceholder
        src={placeholderSrc}
        objectFit={objectFit}
      />
    );
  }
  return SKELETON_PLACEHOLDERS.has(placeholder) ? (
    <Skeleton
      width="100%"
      height="100%"
      variant="rounded"
    />
  ) : (
    placeholder
  );
};

const ImagePlaceholderLayer = ({
  placeholder,
  placeholderSrc,
  objectFit,
}: {
  placeholder: ImagePlaceholder;
  placeholderSrc?: string;
  objectFit: ImageProps['objectFit'];
}) => (
  <View
    position="absolute"
    top={0}
    left={0}
    right={0}
    bottom={0}
    pointerEvents="none">
    {placeholderContent(placeholder, placeholderSrc, objectFit)}
  </View>
);

type KnobControl = ReturnType<typeof useResolvedKnobs>['control'];

const frameSizing = (opts: {
  fill: boolean;
  thumbnailPx: number | undefined;
  width: ViewProps['width'];
  height: ViewProps['height'];
  aspectRatio: ViewProps['aspectRatio'];
}) => {
  const { fill, thumbnailPx, width, height, aspectRatio } = opts;
  const square = thumbnailPx != null;
  const dimensions = square
    ? { width: thumbnailPx, height: thumbnailPx, aspectRatio: 1 }
    : { width, height, aspectRatio };
  const heightOnly = isHeightOnly({ width, height, aspectRatio, square, fill });
  return {
    dimensionProps: fill ? null : dimensions,
    heightOnlyProps: heightOnly ? ({ width: 'auto', alignSelf: 'flex-start' } as const) : null,
  };
};

const pressChromeProps = (opts: {
  interactive: boolean;
  disabled: boolean;
  framed: boolean;
  control: KnobControl;
  onPress: ImageFrameProps['onPress'];
  hitSlopPx: number | undefined;
  minTarget: ReturnType<typeof pressTargetStyle> | undefined;
}) => {
  const { interactive, framed, control } = opts;
  const stateStyle = (framedStyle: KnobControl['hoverKnobProps'], plainStyle: { opacity: number }) => {
    const style = framed ? framedStyle : plainStyle;
    return interactive ? style : undefined;
  };
  // v3 has no pseudo-style objects: fold the state fragments into clauses.
  return flattenStateStyles({
    cursor: opts.disabled ? 'not-allowed' : 'pointer',
    outlineWidth: 0,
    hoverStyle: stateStyle(control.hoverKnobProps, { opacity: 0.92 }),
    pressStyle: stateStyle(control.pressKnobProps, { opacity: 0.85 }),
    focusVisibleStyle: interactive ? control.focusVisibleKnobProps : undefined,
    // onPress rides in loose (zero-or-event) so callers can forward the
    // RN/Tamagui handler; re-emit it to the View as an event handler.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: the frame invokes onPress with zero args, and RN/Tamagui press handlers treat the event as optional
    onPress: interactive ? (opts.onPress as ViewProps['onPress']) : undefined,
    ...(opts.hitSlopPx === undefined ? null : { hitSlop: pressTargetHitSlop(opts.hitSlopPx) }),
    ...opts.minTarget,
  } as const);
};

const activateFromKey = (e: FrameKeyEvent, onPress: ((...args: never[]) => void) | null | undefined) => {
  e.preventDefault?.();
  onPress?.();
};

const isActivationKey = (key: string | undefined) => key === 'Enter' || key === ' ';

interface FrameKeyEvent {
  key?: string;
  preventDefault?: () => void;
}

const frameMetrics = (opts: {
  thumbnailPxProp: number | undefined;
  size: ImageProps['size'];
  nestedPx: number;
  compact: boolean;
  width: ViewProps['width'];
  height: ViewProps['height'];
  hasPress: boolean;
}) => {
  const { thumbnailPxProp, size, nestedPx, compact, width, height, hasPress } = opts;
  const thumbnailPx =
    thumbnailPxProp ?? (hasThumbnailSize(size) ? resolveThumbnailPx(size, nestedPx, compact) : undefined);
  const visualPx = resolveVisualPx(thumbnailPx, width, height);
  return {
    thumbnailPx,
    visualPx,
    needsHitSlop: hasPress && visualPx != null && visualPx < MIN_PRESS_TARGET,
    minTarget: hasPress && visualPx == null ? pressTargetStyle() : undefined,
  };
};

const frameFillProps = (fill: boolean) =>
  fill
    ? ({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' } as const)
    : ({ position: 'relative' } as const);

const framePressProps = (opts: {
  hasPress: boolean;
  disabled: boolean;
  pressA11y: ReturnType<typeof pressA11yProps>;
  chromeless: object | null;
  chrome: Parameters<typeof pressChromeProps>[0];
}) => {
  if (!opts.hasPress) {
    return opts.pressA11y;
  }
  return {
    ...pressChromeProps(opts.chrome),
    ...opts.pressA11y,
    ...(opts.disabled ? opts.chromeless : null),
  };
};

const frameRadius = ({
  position,
  groupOrientation,
  borderRadiusProp,
  knobBorderRadius,
}: {
  position: GroupPosition | undefined;
  groupOrientation: GroupOrientation;
  borderRadiusProp: ViewProps['borderRadius'];
  knobBorderRadius: ReturnType<typeof useResolvedKnobs>['knobProps']['borderRadius'];
}) => {
  const radiusValue = resolveRadiusValue(borderRadiusProp, knobBorderRadius.borderRadius);
  return position
    ? stackRadiusProps(position, radiusValue, groupOrientation)
    : { ...knobBorderRadius, borderRadius: radiusValue };
};

// oxlint-disable-next-line typescript/promise-function-async -- ReactNode admits Promise in React 19 types; this renders synchronously and is never awaited
const ImageFrameBody = ({
  showFallback,
  showPlaceholder,
  fallback,
  fallbackPx,
  placeholder,
  placeholderSrc,
  objectFit,
  children,
}: {
  showFallback: boolean;
  showPlaceholder: boolean;
  fallback: ReactNode;
  fallbackPx: number;
  placeholder: ImagePlaceholder;
  placeholderSrc: string | undefined;
  objectFit: ImageProps['objectFit'];
  children: ReactNode;
}) => {
  if (showFallback) {
    return fallback ?? <DefaultFallback px={fallbackPx} />;
  }
  return (
    <>
      {children}
      {showPlaceholder ? (
        <ImagePlaceholderLayer
          placeholder={placeholder}
          placeholderSrc={placeholderSrc}
          objectFit={objectFit}
        />
      ) : null}
    </>
  );
};

/** The frame leaves object positioning to the media element it wraps. */
const withoutObjectPosition = <T extends { objectPosition?: unknown }>({
  objectPosition: _objectPosition,
  ...rest
}: T) => rest;

export const ImageFrame = (allProps: ImageFrameProps) => {
  const {
    children,
    alt,
    fill = false,
    framed = false,
    compact = false,
    groupPosition,
    groupOrientation = 'horizontal',
    thumbnailPx: thumbnailPxProp,
    size,
    width,
    height,
    aspectRatio,
    borderRadius: borderRadiusProp,
    objectFit,
    onPress,
    disabled = false,
    hasSource,
    status,
    placeholder,
    placeholderSrc,
    fallback,
    ...rest
  } = allProps;
  const props = withoutObjectPosition(rest);
  const { knobProps, control, disabledState } = useResolvedKnobs({
    component: 'Image',
    compact,
  });
  const ctxPosition = useGroupPosition();
  const position = groupPosition ?? ctxPosition;
  const nestedPx = knobProps.nestedControl.px;
  const hasPress = Boolean(onPress);
  const interactive = hasPress && !disabled;
  const { thumbnailPx, visualPx, needsHitSlop, minTarget } = frameMetrics({
    thumbnailPxProp,
    size,
    nestedPx,
    compact,
    width,
    height,
    hasPress,
  });

  // Live-media tile: unclamped scale radius. Never `containerRadius` /
  // `cardSurface` — those carry CONTAINER-CAP padding a tile does not have.
  const radiusFragment = frameRadius({
    position,
    groupOrientation,
    borderRadiusProp,
    knobBorderRadius: knobProps.borderRadius,
  });

  const { dimensionProps, heightOnlyProps } = frameSizing({ fill, thumbnailPx, width, height, aspectRatio });

  const handleKeyDown = (e: FrameKeyEvent) => {
    if (interactive && isActivationKey(e.key)) {
      activateFromKey(e, onPress);
    }
  };

  const painted = (
    <View
      data-image-frame=""
      data-media-tile="image"
      data-nested-px={thumbnailPx === nestedPx ? nestedPx : undefined}
      data-group-position={position}
      overflow="hidden"
      {...frameFillProps(fill)}
      {...dimensionProps}
      {...heightOnlyProps}
      {...radiusFragment}
      {...(framed ? knobProps.surface : { borderWidth: 0 })}
      {...framePressProps({
        hasPress,
        disabled,
        pressA11y: pressA11yProps({ hasPress, disabled, alt, onKeyDown: handleKeyDown }),
        chromeless: disabledState.chromeKnobProps,
        chrome: {
          interactive,
          disabled,
          framed,
          control,
          onPress,
          hitSlopPx: !isWeb && needsHitSlop ? (visualPx ?? nestedPx) : undefined,
          minTarget,
        },
      })}
      {...props}>
      <ImageFrameBody
        showFallback={status === 'error' || !hasSource}
        showPlaceholder={status === 'loading' && placeholder != null && placeholder !== 'empty' && hasSource}
        fallback={fallback}
        fallbackPx={visualPx ?? nestedPx}
        placeholder={placeholder}
        placeholderSrc={placeholderSrc}
        objectFit={objectFit}>
        {children}
      </ImageFrameBody>
    </View>
  );

  if (isWeb && needsHitSlop) {
    return (
      <View
        alignItems="center"
        justifyContent="center"
        backgroundColor="transparent"
        {...pressTargetStyle()}>
        {painted}
      </View>
    );
  }

  return painted;
};
