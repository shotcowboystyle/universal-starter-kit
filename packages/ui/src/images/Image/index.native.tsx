import { useMemo } from 'react';
import { Image as TamaguiImage, useStyle } from 'tamagui';
import type { StylePiece, ViewProps } from 'tamagui';

import { SvgUri } from '../SvgUri';

import { ImageFrame } from './ImageFrame';
import {
  hasThumbnailSize,
  isEmptyImage,
  hasImageSource,
  isSourceList,
  isNumber,
  isString,
  resolveObjectFit,
  isSvgUri,
  mediaFillProps,
  objectFitToResizeMode,
  svgPreserveAspectRatio,
  useImageStatus,
  useResolvedImageSource,
} from './shared';
import type { ImageProps } from './types';

export type { ImageProps } from './types';

// Style dimensions arrive as numbers, px strings, Animated nodes or v3 flat values.
// oxlint-disable-next-line anti-slop/no-unknown-type-aliases, sonarjs/redundant-type-aliases -- names the parse-boundary input the helpers below narrow
type Dimension = unknown;

// oxlint-disable-next-line unicorn/prefer-number-coercion -- "44px" carries a unit suffix; Number() would return NaN
const parsePx = (value: string): number => Math.max(0, Number.parseInt(value, 10));

const primitiveDimension = (value: Dimension): number | undefined => {
  if (isNumber(value)) {
    return Math.max(0, value);
  }
  return isString(value) && value.endsWith('px') ? parsePx(value) : undefined;
};

const hasVal = (value: Dimension): value is { val: unknown } =>
  typeof value === 'object' && value !== null && 'val' in value;

const getDimensionFromStyle = (styleDimension: Dimension): number | undefined => {
  const direct = primitiveDimension(styleDimension);
  if (direct !== undefined) {
    return direct;
  }
  return hasVal(styleDimension) ? primitiveDimension(styleDimension.val) : undefined;
};

const resolveDimension = (fromStyle: Dimension, fromProp: Dimension): number | undefined =>
  getDimensionFromStyle(fromStyle) ?? getDimensionFromStyle(fromProp);

const parseAspectRatioString = (value: string): number => {
  const separator = value.includes('/') ? '/' : ':';
  const [w, h] = value.split(separator);
  return Number(w === '' ? '0' : w) / Number(h === '' ? '0' : h);
};

const ratioFromSource = (imageUriSource: ReturnType<typeof useResolvedImageSource>['imageUriSource']) => {
  const dims = imageUriSource == null || isSourceList(imageUriSource) ? undefined : imageUriSource;
  return isNumber(dims?.width) && isNumber(dims.height) && dims.height > 0 ? dims.width / dims.height : undefined;
};

const useAspectRatio = (
  aspectRatioProp: ViewProps['aspectRatio'],
  styleAspectRatio: ViewProps['aspectRatio'],
  imageUriSource: ReturnType<typeof useResolvedImageSource>['imageUriSource'],
) =>
  useMemo(() => {
    if (isNumber(aspectRatioProp)) {
      return aspectRatioProp;
    }
    let ratio: number | undefined;
    if (isString(styleAspectRatio)) {
      ratio = parseAspectRatioString(styleAspectRatio);
    } else if (isNumber(styleAspectRatio) && styleAspectRatio !== 0) {
      ratio = styleAspectRatio;
    } else {
      ratio = ratioFromSource(imageUriSource);
    }
    return Number.isFinite(ratio) ? ratio : undefined;
  }, [aspectRatioProp, styleAspectRatio, imageUriSource]);

const hasRatio = (aspectRatio: number | undefined): aspectRatio is number =>
  aspectRatio !== undefined && aspectRatio !== 0;

const scaledDimension = (
  known: number | undefined,
  other: number | undefined,
  scale: (other: number, ratio: number) => number,
  aspectRatio: number | undefined,
) => {
  if (known !== undefined) {
    return known;
  }
  return other !== undefined && hasRatio(aspectRatio) ? Math.round(scale(other, aspectRatio)) : undefined;
};

const useCalculatedSize = (
  style: { width?: Dimension; height?: Dimension },
  width: Dimension,
  height: Dimension,
  aspectRatio: number | undefined,
) => {
  const calculatedHeight = useMemo(
    () =>
      scaledDimension(
        resolveDimension(style.height, height),
        resolveDimension(style.width, width),
        (w, ratio) => w / ratio,
        aspectRatio,
      ),
    [style.height, style.width, height, width, aspectRatio],
  );

  const calculatedWidth = useMemo(
    () =>
      scaledDimension(
        resolveDimension(style.width, width),
        resolveDimension(style.height, height),
        (h, ratio) => h * ratio,
        aspectRatio,
      ),
    [style.height, style.width, height, width, aspectRatio],
  );

  return { calculatedWidth, calculatedHeight };
};

type NativeImagePassThrough = Pick<
  ImageProps,
  | 'blurRadius'
  | 'capInsets'
  | 'defaultSource'
  | 'fadeDuration'
  | 'loadingIndicatorSource'
  | 'onLoadEnd'
  | 'onLoadStart'
  | 'onPartialLoad'
  | 'onProgress'
  | 'progressiveRenderingEnabled'
  | 'resizeMethod'
  | 'srcSet'
  | 'tintColor'
>;

interface NativeMediaProps {
  alt: string;
  svgUri: string | undefined;
  freeSize: { width: number | undefined; height: number | undefined } | null;
  objectFit: ReturnType<typeof resolveObjectFit>;
  onError: ReturnType<typeof useImageStatus>['handleError'];
  onLoad: ReturnType<typeof useImageStatus>['handleLoad'];
  source: ReturnType<typeof useResolvedImageSource>['imageUriSource'];
  rnProps: NativeImagePassThrough;
  mediaProps: ReturnType<typeof mediaFillProps>;
}

const NativeMedia = ({
  alt,
  svgUri,
  freeSize,
  objectFit,
  onError,
  onLoad,
  source,
  rnProps,
  mediaProps,
}: NativeMediaProps) => {
  if (svgUri !== undefined && svgUri !== '') {
    return (
      <SvgUri
        accessibilityLabel={alt}
        height={freeSize?.height}
        onError={onError}
        onLoad={onLoad}
        preserveAspectRatio={svgPreserveAspectRatio(objectFit)}
        uri={svgUri}
        width={freeSize?.width}
      />
    );
  }
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type, anti-slop/no-known-value-widening -- handlers are RN-shaped (ImageProps) but the underlying RN Image events differ; no shared event type exists to key this by
  const loadHandlers: Record<string, unknown> = { onError, onLoad };
  return (
    <TamaguiImage
      alt={alt}
      {...rnProps}
      {...loadHandlers}
      // oxlint-disable-next-line typescript/no-deprecated -- RN Image still needs resizeMode; objectFit is not honored on native
      resizeMode={objectFitToResizeMode(objectFit)}
      // oxlint-disable-next-line typescript/no-deprecated -- RN Image requires `source`; Tamagui's `src` is web-only
      source={source}
      {...mediaProps}
      {...freeSize}
    />
  );
};

/** The URI to hand the SVG renderer: only a single (non-array) source of an SVG image qualifies. */
const svgUriOf = (isSvg: boolean, imageUriSource: ReturnType<typeof useResolvedImageSource>['imageUriSource']) =>
  isSvg && imageUriSource != null && !isSourceList(imageUriSource) ? imageUriSource.uri : undefined;

/** Web-only props React Native's Image has no use for. */
const withoutWebOnly = ({
  crossOrigin: _crossOrigin,
  referrerPolicy: _referrerPolicy,
  sizes: _sizes,
  loading: _loading,
  priority: _priority,
  decoding: _decoding,
  ...rest
}: ImageProps) => rest;

export const Image = (allProps: ImageProps) => {
  const {
    alt = '',
    blurRadius,
    capInsets,
    defaultSource,
    fadeDuration,
    loadingIndicatorSource,
    objectFit: objectFitProp,
    objectPosition,
    onError,
    onLoad,
    onLoadEnd,
    onLoadStart,
    onPartialLoad,
    onProgress,
    progressiveRenderingEnabled,
    resizeMethod,
    // oxlint-disable-next-line typescript/no-deprecated -- `source` is still a supported input (RN-style assets); useResolvedImageSource normalizes it with `src`
    source: sourceProp,
    src,
    srcSet,
    svg,
    tintColor,
    fill = false,
    placeholder = 'empty',
    placeholderSrc,
    fallback,
    framed,
    size,
    compact = false,
    groupPosition,
    groupOrientation,
    onPress,
    disabled,
    width,
    height,
    aspectRatio: aspectRatioProp,
    borderRadius,
    ...rest
  } = allProps;
  const props = withoutWebOnly(rest);
  const { source, imageUriSource, resolvedSrc } = useResolvedImageSource(sourceProp, src);
  const hasSource = hasImageSource(imageUriSource, resolvedSrc, source);
  const thumbnail = hasThumbnailSize(size);
  const isFramed = framed ?? thumbnail;
  const fillsFrame = fill || thumbnail;
  const objectFit = resolveObjectFit(objectFitProp, fillsFrame);
  // SAFETY: only ViewProps-compatible style keys (width/height/aspectRatio and the rest-props) are read back via `style`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
  const style = useStyle({ width, height, aspectRatio: aspectRatioProp, ...props } as StylePiece) ?? {};

  const { status, handleLoad, handleError } = useImageStatus(hasSource, resolvedSrc, { onLoad, onError });

  const isSvg = useMemo(() => isSvgUri(resolvedSrc, svg), [resolvedSrc, svg]);

  const aspectRatio = useAspectRatio(aspectRatioProp, style.aspectRatio, imageUriSource);

  const { calculatedWidth, calculatedHeight } = useCalculatedSize(style, width, height, aspectRatio);

  if (isEmptyImage({ hasSource, isFramed, fallback, fill, size })) {
    return null;
  }

  const frameAspectRatio = aspectRatioProp ?? aspectRatio;
  const mediaProps = mediaFillProps({
    fill,
    thumbnail,
    width,
    height,
    aspectRatio: frameAspectRatio,
    objectFit,
    objectPosition,
  });

  const freeSize = fillsFrame ? null : { width: calculatedWidth, height: calculatedHeight };

  const media =
    hasSource && status !== 'error' ? (
      <NativeMedia
        alt={alt}
        svgUri={svgUriOf(isSvg, imageUriSource)}
        freeSize={freeSize}
        objectFit={objectFit}
        onError={handleError}
        onLoad={handleLoad}
        source={imageUriSource}
        rnProps={{
          blurRadius,
          capInsets,
          defaultSource,
          fadeDuration,
          loadingIndicatorSource,
          onLoadEnd,
          onLoadStart,
          onPartialLoad,
          onProgress,
          progressiveRenderingEnabled,
          resizeMethod,
          srcSet,
          tintColor,
        }}
        mediaProps={mediaProps}
      />
    ) : null;

  return (
    <ImageFrame
      alt={alt}
      fill={fill}
      framed={isFramed}
      compact={compact}
      groupPosition={groupPosition}
      groupOrientation={groupOrientation}
      size={size}
      width={width}
      height={height}
      aspectRatio={frameAspectRatio}
      borderRadius={borderRadius}
      objectFit={objectFit}
      objectPosition={objectPosition}
      onPress={onPress}
      disabled={disabled}
      hasSource={hasSource}
      status={status}
      placeholder={placeholder}
      placeholderSrc={placeholderSrc}
      fallback={fallback}
      {...props}>
      {media}
    </ImageFrame>
  );
};
