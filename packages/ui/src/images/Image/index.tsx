import { Image as TamaguiImage } from 'tamagui';

import { ImageFrame } from './ImageFrame';
import {
  hasThumbnailSize,
  isEmptyImage,
  isNumber,
  resolveObjectFit,
  mediaFillProps,
  useImageStatus,
  useResolvedImageSource,
} from './shared';
import type { ImageProps } from './types';

export type { ImageProps } from './types';

type WebMediaProps = Pick<
  ImageProps,
  | 'alt'
  | 'crossOrigin'
  | 'decoding'
  | 'objectPosition'
  | 'onLoadEnd'
  | 'onLoadStart'
  | 'onProgress'
  | 'referrerPolicy'
  | 'sizes'
  | 'srcSet'
  | 'priority'
> & {
  loading: ImageProps['loading'];
  src: string | undefined;
  onError: ReturnType<typeof useImageStatus>['handleError'];
  onLoad: ReturnType<typeof useImageStatus>['handleLoad'];
  mediaProps: ReturnType<typeof mediaFillProps>;
};

const WebMedia = ({ priority, loading, onError, onLoad, mediaProps, ...imgProps }: WebMediaProps) => {
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type, anti-slop/no-known-value-widening -- handlers are RN-shaped (ImageProps) but the underlying <img>/RN Image events differ; no shared event type exists to key this by
  const loadHandlers: Record<string, unknown> = { onError, onLoad };
  return (
    <TamaguiImage
      {...imgProps}
      fetchPriority={priority ? 'high' : undefined}
      loading={priority ? 'eager' : (loading ?? 'lazy')}
      {...loadHandlers}
      {...mediaProps}
    />
  );
};

/** React Native-only props the web <img> has no use for. */
const withoutNativeOnly = ({
  blurRadius: _blurRadius,
  capInsets: _capInsets,
  defaultSource: _defaultSource,
  fadeDuration: _fadeDuration,
  loadingIndicatorSource: _loadingIndicatorSource,
  onPartialLoad: _onPartialLoad,
  progressiveRenderingEnabled: _progressiveRenderingEnabled,
  resizeMethod: _resizeMethod,
  svg: _svg,
  tintColor: _tintColor,
  ...rest
}: ImageProps) => rest;

export const Image = (allProps: ImageProps) => {
  const {
    alt = '',
    crossOrigin,
    objectFit: objectFitProp,
    objectPosition,
    onError,
    onLoad,
    onLoadEnd,
    onLoadStart,
    onProgress,
    referrerPolicy,
    // oxlint-disable-next-line typescript/no-deprecated -- `source` is still a supported input (RN-style assets); useResolvedImageSource normalizes it with `src`
    source: sourceProp,
    src,
    srcSet,
    fill = false,
    sizes,
    loading: loadingProp,
    priority,
    placeholder = 'empty',
    placeholderSrc,
    fallback,
    framed,
    size,
    compact = false,
    groupPosition,
    groupOrientation,
    decoding = 'async',
    onPress,
    disabled,
    width,
    height,
    aspectRatio,
    borderRadius,
    ...rest
  } = allProps;
  const props = withoutNativeOnly(rest);
  const { source, resolvedSrc } = useResolvedImageSource(sourceProp, src);
  const hasSource = Boolean(resolvedSrc) || isNumber(source);
  const thumbnail = hasThumbnailSize(size);
  const isFramed = framed ?? thumbnail;
  const objectFit = resolveObjectFit(objectFitProp, fill || thumbnail);

  const { status, handleLoad, handleError } = useImageStatus(hasSource, resolvedSrc, { onLoad, onError });

  if (isEmptyImage({ hasSource, isFramed, fallback, fill, size })) {
    return null;
  }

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
      aspectRatio={aspectRatio}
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
      {hasSource && status !== 'error' ? (
        <WebMedia
          alt={alt}
          crossOrigin={crossOrigin}
          decoding={decoding}
          priority={priority}
          loading={loadingProp}
          objectPosition={objectPosition}
          onError={handleError}
          onLoad={handleLoad}
          onLoadEnd={onLoadEnd}
          onLoadStart={onLoadStart}
          onProgress={onProgress}
          referrerPolicy={referrerPolicy}
          sizes={sizes}
          src={resolvedSrc}
          srcSet={srcSet}
          mediaProps={mediaFillProps({
            fill,
            thumbnail,
            width,
            height,
            aspectRatio,
            objectFit,
            objectPosition,
          })}
        />
      ) : null}
    </ImageFrame>
  );
};
