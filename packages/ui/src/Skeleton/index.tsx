import { radiusClassProps, sizeRecipeForToken, useResolvedKnobs } from '@repo/theme';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { GetProps } from 'tamagui';
import { View, styled, isWeb } from 'tamagui';

export type SkeletonVariant = 'text' | 'circular' | 'rectangular' | 'rounded';
export type SkeletonTextSize = 'body' | 'display';

const AnnounceCtx = createContext(true);

// Primer: the bone tracks type size, not the 44px control floor.
// DERIVED from the generated size recipe: a body bone is the token's
// recipe fontSize − 2 (the ink box inside the line box), display is 2× body,
// and the circle bone is the medallion one height step above the control
// ramp. $3/$4 are lossless vs the old handwritten map; $5 moves with the
// recipe's larger lg type (body 14→16, display 28→32).
const SKELETON_SIZE_TOKENS = ['$3', '$4', '$5'] as const;
const skeletonCircleTokenUp = new Map([
  ['$3', '$4'],
  ['$4', '$5'],
  ['$5', '$6'],
]);

const skeletonCircleSize = (sizeToken: string): number =>
  sizeRecipeForToken(skeletonCircleTokenUp.get(sizeToken) ?? '$5').height;

const SHIMMER_STYLE_ID = '__mp-skeleton-shimmer';
const ensureShimmerStyles = () => {
  if (!isWeb || typeof document === 'undefined') {
    return;
  }
  if (document.querySelector(`#${SHIMMER_STYLE_ID}`)) {
    return;
  }
  const style = document.createElement('style');
  style.id = SHIMMER_STYLE_ID;
  style.textContent = [
    '@keyframes mp-skeleton-shimmer{from{mask-position:200%}to{mask-position:0%}}',
    '.mp-skeleton-pulse{mask-image:linear-gradient(75deg,#000 30%,rgb(0,0,0,.65) 80%);mask-size:200%;animation:mp-skeleton-shimmer 1.2s ease-in-out infinite}',
    '.mp-skeleton-static{animation:none!important;mask-image:none}',
    '@media (prefers-reduced-motion:reduce){.mp-skeleton-pulse{animation:none!important;mask-image:none}}',
    '@media (forced-colors:active){.mp-skeleton-bone{outline:1px solid transparent;outline-offset:-1px}}',
  ].join('');
  document.head.append(style);
};

const SkeletonFrame = styled(View, {
  name: 'Skeleton',
  backgroundColor: '$color5',
  overflow: 'hidden',
  pointerEvents: 'none',
  flexShrink: 0,

  variants: {
    variant: {
      text: {},
      circular: {},
      rectangular: {
        borderRadius: 0,
      },
      rounded: {},
    },
  } as const,

  defaultVariants: {
    variant: 'text',
  },
});

export interface SkeletonProps extends Omit<GetProps<typeof SkeletonFrame>, 'variant'> {
  variant?: SkeletonVariant;
  /** Width of the skeleton. Can be a number (pixels) or string (e.g., "100%") */
  width?: number | string;
  /** Height of the skeleton. Can be a number (pixels) or string */
  height?: number | string;
  /** Whether to animate the skeleton */
  animate?: boolean;
  /** Accessible name for a root loading region. Ignored on decorative bones. */
  label?: string;
}

const resolveTextHeight = (sizeToken: string, textSize: SkeletonTextSize) => {
  const known = SKELETON_SIZE_TOKENS.some((token) => token === sizeToken) ? sizeToken : '$4';
  const body = sizeRecipeForToken(known).fontSize - 2;
  return textSize === 'display' ? body * 2 : body;
};

// Decorative bones hide from AT; the announcing root exposes one polite status.
// Every key is always present so the spread overrides any caller-supplied value.
const liveRegionProps = (decorative: boolean, accessibleName: string) => ({
  'aria-hidden': decorative ? true : undefined,
  role: decorative ? undefined : ('status' as const),
  'aria-busy': decorative ? undefined : true,
  'aria-live': decorative ? undefined : ('polite' as const),
  'aria-label': decorative ? undefined : accessibleName,
});

const boneRadiusProps = (variant: SkeletonVariant, themedRadius: number | string | undefined) => {
  if (variant === 'circular') {
    return { borderRadius: 1000, ...radiusClassProps('R-PILL', 'SkeletonCircle') };
  }
  if (variant === 'rectangular') {
    return { borderRadius: 0 };
  }
  return { borderRadius: themedRadius };
};

const skeletonBoneClass = ({
  variant,
  pulsing,
  smoothingClass,
  className,
}: {
  variant: SkeletonVariant;
  pulsing: boolean;
  smoothingClass: string | undefined;
  className: string | undefined;
}) =>
  [
    'mp-skeleton-bone',
    pulsing ? 'mp-skeleton-pulse' : 'mp-skeleton-static',
    // Corner-smoothing is an R-SCALE arc. Circular is R-PILL (a
    // squircle would break 1:1); rectangular is square by variant.
    variant === 'text' || variant === 'rounded' ? smoothingClass : undefined,
    className,
  ]
    .filter(Boolean)
    .join(' ');

const resolveDataHeight = (height: SkeletonProps['height'], textHeight: number | undefined) => {
  const resolved = height ?? textHeight;
  return resolved === undefined ? undefined : String(resolved);
};

export const Skeleton = (allProps: SkeletonProps) => {
  const { variant = 'text', width, height, animate = true, style, label, className, ...props } = allProps;
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs({ component: 'Skeleton' });
  const shouldAnnounce = useContext(AnnounceCtx);
  const pulsing = Boolean(animate && knobProps.transition);
  if (isWeb) {
    ensureShimmerStyles();
  }

  const decorative = props['aria-hidden'] === true || !shouldAnnounce;
  const boneClass = skeletonBoneClass({
    variant,
    pulsing,
    smoothingClass: knobProps.borderRadius.className,
    className,
  });

  const radiusProps = boneRadiusProps(variant, knobProps.borderRadius.borderRadius);
  const textHeight = variant === 'text' ? resolveTextHeight(knobProps.sizeToken, 'body') : undefined;
  const dataHeight = resolveDataHeight(height, textHeight);

  return (
    <SkeletonFrame
      variant={variant}
      width={width}
      height={height ?? textHeight}
      {...radiusProps}
      {...props}
      {...(isWeb ? { className: boneClass } : undefined)}
      {...(style == null ? undefined : { style })}
      pointerEvents="none"
      data-skeleton=""
      data-skeleton-variant={variant}
      data-animate={pulsing ? 'true' : 'false'}
      data-width={width == null ? undefined : String(width)}
      data-height={dataHeight}
      {...liveRegionProps(decorative, label ?? t('Loading'))}
      accessibilityElementsHidden={decorative}
    />
  );
};

/** SkeletonText always paints text bones, so a caller's `variant` is dropped. */
const withoutVariant = ({ variant: _variant, ...rest }: SkeletonProps) => rest;

export const SkeletonText = (
  allProps: SkeletonProps & {
    lines?: number;
    gap?: string | number;
    lastLineWidth?: string | number;
    size?: SkeletonTextSize;
  },
) => {
  const {
    lines = 1,
    gap: gapProp,
    lastLineWidth = '70%',
    size: textSize = 'body',
    label,
    width,
    height,
    animate,
    style,
    ...rest
  } = allProps;
  const props = withoutVariant(rest);
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs({ component: 'Skeleton' });
  const shouldAnnounce = useContext(AnnounceCtx);
  const count = Math.max(0, Number.isNaN(lines) ? 0 : Math.floor(lines));
  const lineHeight = height ?? resolveTextHeight(knobProps.sizeToken, textSize);
  const gap = gapProp ?? knobProps.gap.gap;
  const decorative = !shouldAnnounce;
  const lineWidth = (i: number) => {
    if (count === 1) {
      return width ?? lastLineWidth;
    }
    return i === count - 1 ? lastLineWidth : '100%';
  };

  if (count === 0) {
    return null;
  }

  return (
    <AnnounceCtx.Provider value={false}>
      <View
        {...props}
        width={width ?? '100%'}
        gap={gap}
        data-skeleton-text=""
        data-lines={String(count)}
        {...liveRegionProps(decorative, label ?? t('Loading'))}>
        {Array.from({ length: count }, (_, i) => (
          <Skeleton
            key={i}
            variant="text"
            animate={animate}
            style={style}
            height={lineHeight}
            width={lineWidth(i)}
          />
        ))}
      </View>
    </AnnounceCtx.Provider>
  );
};

export const SkeletonCircle = ({ size: sizeProp, label, ...props }: SkeletonProps & { size?: number }) => {
  const { knobProps } = useResolvedKnobs({ component: 'Skeleton' });
  const diameter = Math.max(0, sizeProp ?? skeletonCircleSize(knobProps.sizeToken));
  return (
    <Skeleton
      variant="circular"
      label={label}
      {...props}
      width="100%"
      maxWidth={diameter}
      aspectRatio={1}
      alignSelf="flex-start"
      data-diameter={String(diameter)}
    />
  );
};

export const SkeletonGroup = ({
  children,
  label,
  ...props
}: GetProps<typeof View> & { children?: ReactNode; label?: string }) => {
  const { t } = useTranslation();
  return (
    <AnnounceCtx.Provider value={false}>
      <View
        {...props}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View does not render <output>; role carries the live-region semantics on web and native
        role="status"
        aria-busy={true}
        aria-live="polite"
        aria-label={label ?? t('Loading')}
        data-skeleton-group="">
        {children}
      </View>
    </AnnounceCtx.Provider>
  );
};

Skeleton.Text = SkeletonText;
Skeleton.Circle = SkeletonCircle;
Skeleton.Group = SkeletonGroup;

export type SkeletonFrameProps = GetProps<typeof SkeletonFrame>;
