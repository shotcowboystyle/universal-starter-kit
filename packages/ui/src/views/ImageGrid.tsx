import { Spinner } from '@repo/forms';
import {
  getLayoutSizeClass,
  keyboardFocusRingProps,
  ensureKeyboardModalityTracking,
  resolveMediaAspect,
  tileColumnsForWidth,
  tileSizeLadder,
  useResolvedKnobs,
  wasKeyboardFocus,
} from '@repo/theme';
import type { LayoutSizeClass, MediaAspect, TileSizeRung } from '@repo/theme';
import { useHotkey } from '@tanstack/react-hotkeys';
import type { RegisterableHotkey } from '@tanstack/react-hotkeys';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
// useWindowDimensions from tamagui, NOT react-native: importing react-native
// here pulls react-native-web's CJS inline-style-prefixer into the SSR module
// graph, which the SSR runner evaluates as ESM ("exports is not defined").
import { View, XStack, YStack, getTokenValue, useWindowDimensions } from 'tamagui';
import type { TamaguiElement, YStackProps } from 'tamagui';

import { useDirection } from '../hooks/use-direction';
import { AsyncBoundary, resolveAsyncStatus } from '../layouts/AsyncBoundary';
import { useTranslation } from '../shared/i18n';
import { Skeleton } from '../Skeleton';

import { isDomElement, useDomRefCallback, webOnlyProps } from './dom-interop';
import { hotkeyOr, isNumber } from './guards';
import { useKeyboardFocusEntry } from './use-keyboard-focus-entry';

/**
 * Configurable hotkey bindings for the ImageGrid component.
 */
export interface ImageGridHotkeys {
  /** Move focus up one row (default: ArrowUp) */
  up?: RegisterableHotkey;
  /** Move focus down one row (default: ArrowDown) */
  down?: RegisterableHotkey;
  /** Move focus left one column (default: ArrowLeft) */
  left?: RegisterableHotkey;
  /** Move focus right one column (default: ArrowRight) */
  right?: RegisterableHotkey;
  /** Select the focused item (default: Enter) */
  select?: RegisterableHotkey;
  /** Move focus to the first item (default: Home) */
  first?: RegisterableHotkey;
  /** Move focus to the last item (default: End) */
  last?: RegisterableHotkey;
}

const DEFAULT_GUTTER_PX = 16;
const SCROLL_LOAD_THRESHOLD_PX = 50;

const spaceTokenPx = (token: string): number => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: a non-numeric knob gap is always a `$`-prefixed space token
  const px: unknown = getTokenValue(token as Parameters<typeof getTokenValue>[0], 'space');
  return isNumber(px) ? px : DEFAULT_GUTTER_PX;
};

const COLUMNS_BY_SIZE_CLASS: Record<LayoutSizeClass, number> = {
  compact: 2,
  medium: 3,
  expanded: 4,
  large: 5,
  xl: 5,
};

/**
 * Props for the generic ImageGrid component.
 *
 * @template T - The item type rendered in the grid
 */
export interface ImageGridProps<T> extends Omit<YStackProps, 'children'> {
  /** Array of items to render */
  items: T[];
  /** Render function for each grid item */
  renderItem: (item: T) => React.ReactNode;
  /** Called when an item is clicked */
  onItemClick?: (item: T) => void;
  /** Called when user scrolls near the bottom (infinite scroll) */
  onLoadMore?: () => void;
  /** Whether more items are available */
  hasMore?: boolean;
  /** Whether data is loading — initial load renders a grid-shaped skeleton twin */
  isLoading?: boolean;
  /**
   * Failed load. Wins over empty — never shows empty chrome.
   * Pass a string, Error, custom node, or `true` for the default error UI.
   */
  error?: Error | React.ReactNode;
  /** Retry handler for the default error UI. */
  onRetry?: () => void;
  /** Number of columns in the grid (default: responsive to window width, 2-5) */
  columns?: number;
  /**
   * Named tile-size rung from the theme's generated ladder. Column
   * count derives from the rung's minWidth and the live gutter, so a
   * user-facing S/M/L/XL control maps straight onto this prop. WHICH rung is
   * the app's choice; the rung VALUES are the design system's. An explicit
   * `columns` wins over `tileSize`.
   */
  tileSize?: TileSizeRung;
  /**
   * Media aspect ratio (width/height) of the tiles — a named aspect
   * (`"square" | "photo" | "screen" | "video" | "portrait"`) or a number
   * The loading skeleton twin renders at this aspect so
   * non-square media does not jump on load. Default: `"square"`.
   */
  mediaAspect?: MediaAspect;
  /** Estimated height of each row in pixels (default: 240) */
  estimateSize?: number;
  /** Number of rows to render outside visible area (default: 3) */
  overscan?: number;
  /**
   * Fixed height of the grid in pixels. When set, the grid scrolls within
   * its own container; when omitted, the grid flows with the page scroll.
   */
  height?: number;
  /** Message shown when items array is empty */
  emptyMessage?: string;
  /** Configurable keyboard shortcut overrides */
  hotkeys?: ImageGridHotkeys;
}

const tileTrack = { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } as const;

/**
 * Skeleton twin of the grid: aspect-correct muted blocks
 * in the live cell geometry — same column count, same flex tracks + gap as the
 * ready wall — so the layout doesn't jump when images land. Gutters ride the
 * parent's `gap` (never a negative margin): a −half-gutter outset widened the
 * page past the viewport at 390 (FB-390-grid-overflow-x).
 */
const ImageGridSkeleton = ({
  columns,
  gutter,
  aspect,
  loadingLabel,
}: {
  columns: number;
  gutter: number;
  /** Resolved width/height ratio — the twin must be the media's shape. */
  aspect: number;
  loadingLabel: string;
}) => (
  <YStack
    gap={gutter}
    data-async-skeleton="image-grid"
    data-media-aspect={aspect}
    aria-busy
    aria-label={loadingLabel}
    maxWidth="100%">
    {Array.from({ length: 2 }, (_, row) => (
      <XStack
        key={`skel-row-${row}`}
        gap={gutter}>
        {Array.from({ length: columns }, (_col, col) => (
          <View
            key={`skel-${row}-${col}`}
            {...tileTrack}>
            <Skeleton
              variant="rounded"
              width="100%"
              aspectRatio={aspect}
            />
          </View>
        ))}
      </XStack>
    ))}
  </YStack>
);

/**
 * One Photos/Polar tile: the rounded media frame is the perceived control.
 * The keyboard ring rides this node (inset — overflow clips children to radius),
 * never the padded cell and never the grid. Hover veil is pointer-only;
 * keyboard focus is ring-only (no fill wash over the image).
 * No status pip on the media; radius UNCLAMPED (not CONTAINER-CAP).
 * This module does not wrap Tint — nested hue is opt-in at the caller.
 */
const ImageGridTile = ({
  id,
  isFocused,
  showRing,
  clickable,
  colIndex,
  rowIndex,
  radiusFragment,
  onPress,
  children,
}: {
  id: string;
  isFocused: boolean;
  showRing: boolean;
  clickable: boolean;
  colIndex: number;
  rowIndex: number;
  radiusFragment: { borderRadius?: string | number; className?: string };
  onPress?: () => void;
  children: React.ReactNode;
}) => {
  const radius = radiusFragment.borderRadius;
  const [hovered, setHovered] = useState(false);
  return (
    <View
      {...tileTrack}
      role="presentation">
      <View
        id={id}
        // "gridcell" is a valid ARIA role but outside RN's `Role` union;
        // forwarded to the DOM node on web.
        {...webOnlyProps({ role: 'gridcell' })}
        aria-colindex={colIndex}
        aria-rowindex={rowIndex}
        aria-selected={isFocused}
        data-focused={isFocused || undefined}
        data-media-tile="image-grid"
        position="relative"
        {...radiusFragment}
        borderWidth={0}
        cursor={clickable ? 'pointer' : undefined}
        {...(showRing ? keyboardFocusRingProps : { outlineWidth: 0 })}
        // Tamagui forwards onHoverIn/onHoverOut at runtime; the RN-flavored
        // View prop type omits them.
        {...webOnlyProps({
          onHoverIn: () => {
            setHovered(true);
          },
          onHoverOut: () => {
            setHovered(false);
          },
        })}
        onPress={onPress}>
        {/* Clip media to the radius; keep overflow off the ring node so
            the ring outline is not severed (same split as Input.Box). */}
        <View
          borderRadius={radius}
          overflow="hidden">
          {children}
        </View>
        {hovered && !showRing ? (
          <View
            position="absolute"
            inset={0}
            pointerEvents="none"
            backgroundColor="$color12"
            opacity={0.08}
            borderRadius={radius}
          />
        ) : null}
      </View>
    </View>
  );
};

interface ImageGridKeyboardOptions<T> {
  items: T[];
  columns: number;
  gridId: string;
  isRTL: boolean;
  target: React.RefObject<HTMLElement | null>;
  overrides: ImageGridHotkeys | undefined;
  onItemClick: ((item: T) => void) | undefined;
}

/** Roving focus index and the focus moves the hotkeys drive. */
const useGridFocus = <T,>({
  items,
  gridId,
  onItemClick,
}: Pick<ImageGridKeyboardOptions<T>, 'items' | 'gridId' | 'onItemClick'>) => {
  const { focusedIndex, setFocusedIndex, handleContainerFocus } = useKeyboardFocusEntry();

  // Scroll to focused item using DOM scrollIntoView
  const scrollToIndex = useCallback(
    (index: number) => {
      if (index >= 0 && index < items.length) {
        document.querySelector(`[id="${gridId}-item-${index}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    },
    [gridId, items.length],
  );

  const moveFocus = useCallback(
    (delta: number) => {
      setFocusedIndex((prev) => {
        if (items.length === 0) {
          return prev;
        }
        if (prev < 0) {
          scrollToIndex(0);
          return 0;
        }
        const next = Math.max(0, Math.min(items.length - 1, prev + delta));
        scrollToIndex(next);
        return next;
      });
    },
    [items.length, scrollToIndex, setFocusedIndex],
  );

  const focusEdge = useCallback(
    (edge: 'first' | 'last') => {
      if (items.length === 0) {
        return;
      }
      const index = edge === 'first' ? 0 : items.length - 1;
      setFocusedIndex(index);
      scrollToIndex(index);
    },
    [items.length, scrollToIndex, setFocusedIndex],
  );

  const activateFocused = useCallback(() => {
    if (focusedIndex >= 0 && focusedIndex < items.length) {
      onItemClick?.(items[focusedIndex]);
    }
  }, [focusedIndex, items, onItemClick]);

  return { focusedIndex, setFocusedIndex, handleContainerFocus, moveFocus, focusEdge, activateFocused };
};

/** Photos: Left/Right walk reading order (wrap to the next row); Up/Down jump a row. Physical arrows flip on RTL so visual direction holds. */
const useGridHotkeys = ({
  focus,
  columns,
  isRTL,
  target,
  overrides,
}: Pick<ImageGridKeyboardOptions<unknown>, 'columns' | 'isRTL' | 'target' | 'overrides'> & {
  focus: Pick<ReturnType<typeof useGridFocus>, 'moveFocus' | 'focusEdge' | 'activateFocused'>;
}) => {
  const { moveFocus, focusEdge, activateFocused } = focus;
  const hotkeyOpts = { target };

  useHotkey(
    hotkeyOr(overrides, 'right', 'ArrowRight'),
    () => {
      moveFocus(isRTL ? -1 : 1);
    },
    hotkeyOpts,
  );
  useHotkey(
    hotkeyOr(overrides, 'left', 'ArrowLeft'),
    () => {
      moveFocus(isRTL ? 1 : -1);
    },
    hotkeyOpts,
  );
  useHotkey(
    hotkeyOr(overrides, 'down', 'ArrowDown'),
    () => {
      moveFocus(columns);
    },
    hotkeyOpts,
  );
  useHotkey(
    hotkeyOr(overrides, 'up', 'ArrowUp'),
    () => {
      moveFocus(-columns);
    },
    hotkeyOpts,
  );
  useHotkey(hotkeyOr(overrides, 'select', 'Enter'), activateFocused, hotkeyOpts);
  // Photos opens the focused thumbnail with Space as well as Return.
  useHotkey('Space', activateFocused, hotkeyOpts);
  useHotkey(
    hotkeyOr(overrides, 'first', 'Home'),
    () => {
      focusEdge('first');
    },
    hotkeyOpts,
  );
  useHotkey(
    hotkeyOr(overrides, 'last', 'End'),
    () => {
      focusEdge('last');
    },
    hotkeyOpts,
  );
};

/** Roving focus index + keyboard navigation via @tanstack/react-hotkeys. */
const useImageGridKeyboard = <T,>(options: ImageGridKeyboardOptions<T>) => {
  const { items, columns, gridId, isRTL, target, overrides, onItemClick } = options;
  const focus = useGridFocus({ items, gridId, onItemClick });
  useGridHotkeys({ focus, columns, isRTL, target, overrides });
  return {
    focusedIndex: focus.focusedIndex,
    setFocusedIndex: focus.setFocusedIndex,
    handleContainerFocus: focus.handleContainerFocus,
  };
};

interface InfiniteLoadOptions {
  height: number | undefined;
  hasMore: boolean;
  isLoading: boolean;
  onLoadMore: (() => void) | undefined;
  containerRef: React.RefObject<HTMLElement | null>;
}

/**
 * Infinite loading for both layouts. Page-flow mode (no explicit height)
 * fires loads when the bottom sentinel enters the viewport; IntersectionObserver
 * is web-only, so native consumers needing infinite scroll pass an explicit
 * `height` and the grid owns its own scroll container (`handleScroll`).
 */
const useInfiniteLoad = ({ height, hasMore, isLoading, onLoadMore, containerRef }: InfiniteLoadOptions) => {
  const sentinelRef = useRef<TamaguiElement>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    const canObserve = height === undefined && hasMore && !isLoading && typeof IntersectionObserver !== 'undefined';
    let observer: IntersectionObserver | undefined;
    if (canObserve && onLoadMore && isDomElement(el)) {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMore();
        }
      });
      observer.observe(el);
    }
    return () => {
      observer?.disconnect();
    };
  }, [height, onLoadMore, hasMore, isLoading]);

  const canLoadMore = height !== undefined && hasMore && !isLoading;
  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    const nearEnd = el !== null && el.scrollTop + el.clientHeight >= el.scrollHeight - SCROLL_LOAD_THRESHOLD_PX;
    if (nearEnd) {
      onLoadMore?.();
    }
  }, [containerRef, onLoadMore]);

  return { sentinelRef, handleScroll: canLoadMore && onLoadMore ? handleScroll : undefined };
};

/** Gutters are the rows' flex `gap`; a token resolves to px. */
const gridGutter = (gapToken: Parameters<typeof spaceTokenPx>[0] | number): number =>
  isNumber(gapToken) ? gapToken : spaceTokenPx(gapToken);

/**
 * Responsive default: a fixed count that looks right on desktop renders
 * skinny slivers on a phone. Explicit `columns` always wins; a `tileSize`
 * rung derives the count from the theme's generated ladder at the
 * live gutter. Otherwise column count is a structural layout decision, so
 * it consumes the canonical layout size classes
 * instead of a raw pixel ladder.
 */
const useGridColumns = (
  columnsProp: number | undefined,
  tileSize: ImageGridProps<unknown>['tileSize'],
  gutter: number,
) => {
  const { width: windowWidth } = useWindowDimensions();
  if (columnsProp !== undefined) {
    return columnsProp;
  }
  return tileSize
    ? tileColumnsForWidth(windowWidth, tileSizeLadder[tileSize], gutter)
    : COLUMNS_BY_SIZE_CLASS[getLayoutSizeClass(windowWidth)];
};

/** The grid container's ref pair: the DOM ref hotkeys target and the view ref callback. */
const useGridContainer = () => {
  const containerRef = useRef<HTMLElement | null>(null);
  const containerViewRef = useDomRefCallback(containerRef);
  return { containerRef, containerViewRef };
};

/** Error wins over empty; the initial load shows the skeleton twin. */
const gridAsyncState = (error: ImageGridProps<unknown>['error'], isLoading: boolean, count: number) => {
  const hasError = resolveAsyncStatus({ error }) === 'error';
  return { loadingEmpty: !hasError && isLoading && count === 0, empty: !hasError && count === 0 };
};

interface ImageGridRowsProps<T> {
  items: T[];
  columns: number;
  gridId: string;
  gutter: number;
  effectiveFocused: number;
  showKeyboardRing: boolean;
  radiusFragment: { borderRadius?: string | number; className?: string };
  renderItem: ImageGridProps<T>['renderItem'];
  onItemClick: ((item: T) => void) | undefined;
  setFocusedIndex: (index: number) => void;
}

/** The grid's rows of tiles; a short last row is topped up with empty tracks so its tiles keep the full-row width. */
const ImageGridRows = <T,>(props: ImageGridRowsProps<T>) => {
  const { items, columns, gridId, gutter, effectiveFocused, showKeyboardRing, radiusFragment } = props;
  const { renderItem, onItemClick, setFocusedIndex } = props;
  const rowCount = Math.ceil(items.length / columns);
  return (
    <YStack
      gap={gutter}
      maxWidth="100%">
      {Array.from({ length: rowCount }, (_, row) => {
        const start = row * columns;
        const rowItems = items.slice(start, start + columns);
        return (
          <XStack
            key={`${gridId}-row-${row}`}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is the cross-platform primitive (no native <tr> on RN); role supplies the accessibility semantics
            role="row"
            gap={gutter}>
            {rowItems.map((item, col) => {
              const index = start + col;
              const isFocused = effectiveFocused === index;
              return (
                <ImageGridTile
                  key={`${gridId}-item-${index}`}
                  id={`${gridId}-item-${index}`}
                  isFocused={isFocused}
                  showRing={isFocused && showKeyboardRing}
                  clickable={Boolean(onItemClick)}
                  colIndex={col + 1}
                  rowIndex={row + 1}
                  radiusFragment={radiusFragment}
                  onPress={
                    onItemClick
                      ? () => {
                          setFocusedIndex(index);
                          onItemClick(item);
                        }
                      : undefined
                  }>
                  {renderItem(item)}
                </ImageGridTile>
              );
            })}
            {Array.from({ length: columns - rowItems.length }, (_pad, pad) => (
              <View
                key={`${gridId}-pad-${row}-${pad}`}
                {...tileTrack}
                aria-hidden
              />
            ))}
          </XStack>
        );
      })}
    </YStack>
  );
};

type ImageGridViewProps<T> = Omit<ImageGridProps<T>, 'estimateSize' | 'overscan'>;

interface ImageGridModelOptions<T> extends Pick<ImageGridViewProps<T>, 'items' | 'onItemClick' | 'onLoadMore'> {
  columns: ImageGridViewProps<T>['columns'];
  tileSize: ImageGridViewProps<T>['tileSize'];
  height: ImageGridViewProps<T>['height'];
  hotkeys: ImageGridViewProps<T>['hotkeys'];
  hasMore: boolean;
  isLoading: boolean;
}

/** Layout, focus and infinite-load state of the grid. */
const useImageGridModel = <T,>(options: ImageGridModelOptions<T>) => {
  const {
    items,
    onItemClick,
    onLoadMore,
    columns: columnsProp,
    tileSize,
    height,
    hotkeys,
    hasMore,
    isLoading,
  } = options;
  const { knobProps } = useResolvedKnobs({ component: 'ImageGrid' });
  const isRTL = useDirection() === 'rtl';
  // Every tile takes an equal flex share of its row (web and native, no CSS
  // calc). Never a negative half-gutter margin — that widened scrollWidth
  // past the viewport at 390 (FB-390-grid-overflow-x).
  const gutter = gridGutter(knobProps.gap.gap);
  const columns = useGridColumns(columnsProp, tileSize, gutter);
  const gridId = useId();
  const { containerRef, containerViewRef } = useGridContainer();
  if (typeof document !== 'undefined') {
    ensureKeyboardModalityTracking();
  }
  const { focusedIndex, setFocusedIndex, handleContainerFocus } = useImageGridKeyboard({
    items,
    columns,
    gridId,
    isRTL,
    target: containerRef,
    overrides: hotkeys,
    onItemClick,
  });
  const { sentinelRef, handleScroll } = useInfiniteLoad({ height, hasMore, isLoading, onLoadMore, containerRef });
  // Clamp focused index if items shrunk
  const effectiveFocused = focusedIndex >= items.length ? -1 : focusedIndex;
  const scrollerProps =
    height === undefined ? null : webOnlyProps({ style: { height, overflowY: 'auto' }, onScroll: handleScroll });
  return {
    knobProps,
    gutter,
    columns,
    gridId,
    containerViewRef,
    sentinelRef,
    setFocusedIndex,
    handleContainerFocus,
    effectiveFocused,
    scrollerProps,
  };
};

type ImageGridModel = ReturnType<typeof useImageGridModel>;

interface ImageGridBodyProps<T> extends Pick<ImageGridViewProps<T>, 'items' | 'renderItem' | 'onItemClick'> {
  model: ImageGridModel;
  isLoading: boolean;
}

/** The focusable grid: rows of tiles, the loading-more spinner and the infinite-scroll sentinel. */
const ImageGridBody = <T,>(body: ImageGridBodyProps<T>) => {
  const { model, items, renderItem, onItemClick, isLoading } = body;
  const { t } = useTranslation();
  const { knobProps, gutter, columns, gridId, effectiveFocused, scrollerProps } = model;
  const { containerViewRef, sentinelRef, setFocusedIndex, handleContainerFocus } = model;
  return (
    <View
      ref={containerViewRef}
      role="grid"
      aria-label={t('Image grid')}
      aria-colcount={columns}
      aria-rowcount={Math.ceil(items.length / columns)}
      aria-activedescendant={effectiveFocused >= 0 ? `${gridId}-item-${effectiveFocused}` : undefined}
      tabIndex={0}
      outlineWidth={0}
      focusStyle={{ outlineWidth: 0 }}
      focusVisibleStyle={{ outlineWidth: 0 }}
      onFocus={handleContainerFocus}
      {...scrollerProps}>
      <ImageGridRows
        items={items}
        columns={columns}
        gridId={gridId}
        gutter={gutter}
        effectiveFocused={effectiveFocused}
        showKeyboardRing={effectiveFocused >= 0 && wasKeyboardFocus()}
        // media-19 UNCLAMPED: spread the scale radius fragment, never
        // `containerRadius` / `cardSurface`. Tile has no padding for
        // CONTAINER-CAP to bite on.
        radiusFragment={knobProps.borderRadius}
        renderItem={renderItem}
        onItemClick={onItemClick}
        setFocusedIndex={setFocusedIndex}
      />
      {isLoading && items.length > 0 && (
        <YStack
          padding="$2"
          alignItems="center">
          <Spinner size="small" />
        </YStack>
      )}
      <View
        ref={sentinelRef}
        height={1}
      />
    </View>
  );
};

/** Separates the grid's own props from the stack props the async boundary receives. */
const splitGridProps = <T,>(props: ImageGridViewProps<T>) => {
  const { onRetry, columns, tileSize, mediaAspect, height, hotkeys, emptyMessage, ...rest } = props;
  return { layout: { columns, tileSize, height, hotkeys }, onRetry, mediaAspect, emptyMessage, rest };
};

const ImageGridView = <T,>(props: ImageGridViewProps<T>) => {
  const { items, renderItem, onItemClick, onLoadMore, hasMore = false, isLoading = false, error = null } = props;
  const { layout, onRetry, mediaAspect, emptyMessage, rest } = splitGridProps(props);
  const { t } = useTranslation();
  const model = useImageGridModel({ items, onItemClick, onLoadMore, hasMore, isLoading, ...layout });
  const { loadingEmpty, empty } = gridAsyncState(error, isLoading, items.length);

  // Exactly one of: error → loading skeleton → empty → grid
  return (
    <AsyncBoundary
      compact
      error={error}
      onRetry={onRetry}
      errorTitle={t("Couldn't load images")}
      emptyTitle={emptyMessage ?? t('No items found')}
      loading={
        loadingEmpty ? (
          <ImageGridSkeleton
            columns={model.columns}
            gutter={model.gutter}
            aspect={resolveMediaAspect(mediaAspect)}
            loadingLabel={t('Loading')}
          />
        ) : (
          false
        )
      }
      empty={empty}
      {...rest}>
      {items.length === 0 ? null : (
        <ImageGridBody
          model={model}
          items={items}
          renderItem={renderItem}
          onItemClick={onItemClick}
          isLoading={isLoading}
        />
      )}
    </AsyncBoundary>
  );
};

/**
 * Generic image grid component with keyboard navigation.
 *
 * Uses a CSS flex-wrap grid for reliable cross-platform rendering and
 * `@tanstack/react-hotkeys` for grid keyboard navigation.
 * Accepts data purely through props — no data fetching logic included.
 *
 * @template T - The item type rendered in the grid
 *
 * @example
 * ```tsx
 * <ImageGrid
 *   items={images}
 *   columns={3}
 *   renderItem={(item) => (
 *     <Image source={{ uri: item.url }} width="100%" height={180} />
 *   )}
 *   onItemClick={(item) => console.log(item)}
 * />
 * ```
 */
// `estimateSize` / `overscan` are accepted for List parity but unused by the flex grid.
export const ImageGrid = <T,>({ estimateSize: _estimateSize, overscan: _overscan, ...props }: ImageGridProps<T>) => (
  <ImageGridView {...props} />
);
