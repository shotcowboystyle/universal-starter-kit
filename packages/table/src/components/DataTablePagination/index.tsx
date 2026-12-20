import { Input, Select } from '@repo/forms';
import {
  ensureCompositeFocusRing,
  isTouchSurface,
  MIN_PRESS_TARGET,
  sizeRecipeForToken,
  textFieldInset,
  useResolvedKnobs,
} from '@repo/theme';
import { Pagination, getPaginationItems } from '@repo/ui';
import { useMemo, useState } from 'react';
import type React from 'react';
import { Text, View, XStack, getTokenValue, useMedia } from 'tamagui';

import type { TablePagination, TablePaginationState } from '../../types';
import { DEFAULT_PAGE_SIZE, DEFAULT_PAGE_SIZE_OPTIONS } from '../../utils/pagination-defaults';
import { bidiIsolate } from '../../utils/with-interp';
import { useDataTableState } from '../DataTable/data-table-state-context';

/** Tamagui v3 `onLayout` event (not re-exported by `tamagui`). */
interface LayoutEvent {
  nativeEvent: { layout: { x: number; y: number; width: number; height: number } };
}

export interface DataTablePaginationProps {
  pagination?: TablePaginationState;
  onPaginationChange?: (pagination: TablePagination) => void;
  pageSizeOptions?: number[];
  showInfo?: boolean;
  showPageSizeSelector?: boolean;
  showPageJump?: boolean;
  /**
   * LC-37 HONEST-VIEWPORT (P-06): a pager over one page navigates nowhere, so
   * it is hidden by default. Eject to keep the pager chrome visible anyway.
   */
  showPagerWhenSinglePage?: boolean;
  compact?: boolean;
}

// Conservative $body digit width, checked against rendered ink in Storybook.
// Include the Box's two hairline borders after its single horizontal inset.
const controlWidth = (chars: number, fontSize: number, inset: number, trailingChrome = 0) =>
  Math.ceil(chars * fontSize * 0.65) + inset * 2 + trailingChrome + 2;

const formatRange = (start: number, end: number, total: number) => {
  if (total === 0) {
    return '0–0 items';
  }
  return `${start}–${end} of ${total} items`;
};

const noop = (): void => undefined;

const DEFAULT_OPTIONS = [...DEFAULT_PAGE_SIZE_OPTIONS];

type SpaceToken = Parameters<typeof getTokenValue>[0];

const spacePixels = (token: string | number) =>
  // SAFETY: knob padding/gap values are registered space tokens; getTokenValue's Token union is only a type-level subset of them
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- knob recipes carry token names as plain values, not the generated token union
  Number(getTokenValue(token as SpaceToken, 'space'));

type TableStateCtx = ReturnType<typeof useDataTableState>;

const DEFAULT_PAGINATION: TablePaginationState = {
  pageIndex: 0,
  pageSize: DEFAULT_PAGE_SIZE,
  totalPages: 1,
  totalCount: 0,
  hasPreviousPage: false,
  hasNextPage: false,
};

const paginationFromContext = (ctx: NonNullable<TableStateCtx>): TablePaginationState => ({
  pageIndex: ctx.state.pagination.pageIndex,
  pageSize: ctx.state.pagination.pageSize,
  totalPages: ctx.computed.totalPages,
  totalCount: ctx.computed.totalRows,
  hasPreviousPage: ctx.state.pagination.pageIndex > 0,
  hasNextPage: ctx.state.pagination.pageIndex < ctx.computed.totalPages - 1,
});

/** Props win; inside a DataTable the context fills in; standalone falls back to an empty single page. */
const usePaginationSource = (props: DataTablePaginationProps) => {
  const ctx = useDataTableState();
  let fallbackPagination = DEFAULT_PAGINATION;
  let fallbackChange: (p: TablePagination) => void = noop;
  if (ctx) {
    fallbackPagination = paginationFromContext(ctx);
    fallbackChange = (p: TablePagination) => {
      ctx.actions.setPagination(p);
    };
  }
  return {
    insideTable: Boolean(ctx),
    pagination: props.pagination ?? fallbackPagination,
    onPaginationChange: props.onPaginationChange ?? fallbackChange,
  };
};

/** The 1-based range summary of the visible page. */
const pageMetrics = (pagination: TablePaginationState) => {
  const totalPages = pagination.totalPages ?? 1;
  const totalCount = pagination.totalCount ?? 0;
  return {
    currentPage: pagination.pageIndex + 1,
    totalPages,
    totalCount,
    startItem: totalCount === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1,
    endItem: Math.min((pagination.pageIndex + 1) * pagination.pageSize, totalCount),
  };
};

/** The jump input is lenient ("3 " / "3abc" -> page 3); anything that is not a page in range is rejected. */
const parseJumpPage = (text: string, totalPages: number): number | null => {
  // oxlint-disable-next-line unicorn/prefer-number-coercion -- parseInt's lenient prefix parse ("3 " / "3abc" -> 3, "" -> NaN) is the intended jump-input behavior
  const page = Number.parseInt(text, 10) - 1;
  return Number.isNaN(page) || page < 0 || page >= totalPages ? null : page;
};

const isUsablePageSize = (size: number) => Number.isFinite(size) && size > 0;

type Knobs = ReturnType<typeof useResolvedKnobs>['knobProps'];

/** Width the numbered pager needs, from the active theme's control geometry (Infinity when it cannot be measured). */
const numberedPagerBudget = (knobs: Knobs, pageControls: number, packed: boolean) => {
  const controlBudget = Math.max(MIN_PRESS_TARGET, knobs.control.height + knobs.control.paddingHorizontal * 2);
  const gapPixels = spacePixels(knobs.gap.gap);
  const paddingPixels = packed ? 0 : spacePixels(knobs.panelPadding.padding);
  const measured = pageControls * controlBudget + Math.max(0, pageControls - 1) * gapPixels + paddingPixels * 2;
  return Number.isFinite(measured) ? measured : Infinity;
};

type HelperTextProps = Knobs['label'] & { color: Knobs['textAccentColor']; userSelect: 'none' };

interface SizeControlProps {
  pageSize: number;
  sizeOptions: number[];
  helperText: HelperTextProps;
  knobs: Knobs;
  fieldKnobs: Knobs;
  onPageSizeChange: (size: number) => void;
}

const PageSizeControl = ({
  pageSize,
  sizeOptions,
  helperText,
  knobs,
  fieldKnobs,
  onPageSizeChange,
}: SizeControlProps) => {
  const fieldRecipe = sizeRecipeForToken(knobs.sizeToken, { touch: isTouchSurface() });
  const selectInset = spacePixels(fieldKnobs.panelPadding.padding);
  return (
    <XStack
      alignItems="center"
      gap="2"
      flexShrink={0}
      flexWrap="wrap"
      minWidth={0}
      maxWidth="100%">
      <Text {...helperText}>Rows per page:</Text>
      <View
        width={Math.max(
          80,
          controlWidth(
            Math.max(2, ...sizeOptions.map((n) => String(n).length)),
            fieldKnobs.controlType.fontSize,
            selectInset,
            // Select's fixed 16px caret.
            fieldRecipe.gap + 16,
          ),
        )}
        overflow="visible"
        flexShrink={0}
        data-pagination-control="size">
        <Select
          value={String(pageSize)}
          onChange={(value) => {
            if (!Array.isArray(value)) {
              // oxlint-disable-next-line unicorn/prefer-number-coercion -- keeps parseInt's lenient integer parse of the option value
              onPageSizeChange(Number.parseInt(value, 10));
            }
          }}
          options={sizeOptions.map((size) => ({
            label: String(size),
            value: String(size),
          }))}
          aria-label="Select rows per page"
          size={knobs.sizeToken}
          compact
        />
      </View>
    </XStack>
  );
};

interface JumpControlProps {
  currentPage: number;
  totalPages: number;
  helperText: HelperTextProps;
  knobs: Knobs;
  onJump: (page: number) => void;
}

const PageJumpControl = ({ currentPage, totalPages, helperText, knobs, onJump }: JumpControlProps) => {
  const [jumpNonce, setJumpNonce] = useState(0);
  const fieldRecipe = sizeRecipeForToken(knobs.sizeToken, { touch: isTouchSurface() });

  // An out-of-range entry reverts the input (remount) to the current page.
  const commitJump = (text: string) => {
    const page = parseJumpPage(text, totalPages);
    if (page === null) {
      setJumpNonce((n) => n + 1);
      return;
    }
    onJump(page);
  };

  return (
    <XStack
      alignItems="center"
      gap="2"
      flexShrink={0}
      aria-label="Jump to page">
      <Text {...helperText}>Go to page:</Text>
      <View
        width={Math.max(48, controlWidth(String(totalPages).length, fieldRecipe.fontSize, textFieldInset(fieldRecipe)))}
        overflow="visible"
        flexShrink={0}
        data-pagination-control="jump">
        <Input
          key={`${currentPage}-${jumpNonce}`}
          defaultValue={String(currentPage)}
          inputProps={{
            inputMode: 'numeric',
            autoComplete: 'off',
            style: { textAlign: 'center' },
            onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') {
                commitJump(e.currentTarget.value);
              }
            },
          }}
          placeholder={`1-${totalPages}`}
          aria-label="Page number"
          size={knobs.sizeToken}
          compact
        />
      </View>
      <Text
        {...helperText}
        aria-hidden>
        / {bidiIsolate(String(totalPages))}
      </Text>
    </XStack>
  );
};

interface FooterProps {
  knobs: Knobs;
  onLayout: (event: LayoutEvent) => void;
  sizeControl: React.ReactNode;
  pager: React.ReactElement | null;
}

const PackedFooter = ({ knobs, onLayout, sizeControl, pager }: FooterProps) => (
  <XStack
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is not a <fieldset>; role carries the grouping on web and native
    role="group"
    aria-label="Table pagination"
    onLayout={onLayout}
    minWidth={0}
    maxWidth="100%"
    flexGrow={1}
    flexShrink={1}
    flexWrap="wrap"
    alignItems="center"
    overflow="visible"
    {...knobs.gap}>
    {sizeControl}
    {pager}
  </XStack>
);

const StandaloneFooter = ({
  knobs,
  onLayout,
  sizeControl,
  pager,
  jumpControl,
  rangeControl,
}: FooterProps & { jumpControl: React.ReactElement | null; rangeControl: React.ReactElement | null }) => (
  // LC-10: intrinsic cluster widths participate in wrapping. Zero flex
  // bases let the controls overlap while the footer itself still fits.
  // A constrained size cluster can also wrap its label above the field.
  <XStack
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is not a <fieldset>; role carries the grouping on web and native
    role="group"
    aria-label="Table pagination"
    onLayout={onLayout}
    minWidth={0}
    alignItems="center"
    overflow="visible"
    {...knobs.gapLg}
    rowGap={knobs.gap.gap}
    flexWrap="wrap"
    width="100%"
    paddingHorizontal={knobs.panelPadding.padding}
    paddingVertical="2">
    <XStack
      alignItems="center"
      flexGrow={1}
      flexShrink={1}
      minWidth={0}
      maxWidth="100%"
      justifyContent="flex-start">
      {sizeControl}
    </XStack>

    {pager === null ? null : (
      <XStack
        alignItems="center"
        flexGrow={1}
        flexShrink={0}
        justifyContent="center">
        {pager}
      </XStack>
    )}

    {(jumpControl !== null || rangeControl !== null) && (
      <XStack
        alignItems="center"
        {...knobs.gap}
        flexGrow={1}
        flexShrink={0}
        justifyContent="flex-end">
        {jumpControl}
        {rangeControl}
      </XStack>
    )}
  </XStack>
);

type FooterPagination = ReturnType<typeof usePaginationSource>['pagination'];
type PageMetrics = ReturnType<typeof pageMetrics>;

/** Responsive geometry: knobs, packed/mobile flags, and whether the numbered pager fits the measured width. */
const useFooterGeometry = (props: DataTablePaginationProps, insideTable: boolean, metrics: PageMetrics) => {
  const { compact } = props;
  const { sm } = useMedia();
  const { knobProps } = useResolvedKnobs(compact === undefined ? undefined : { compact });
  // The fields are always compact, independently of the footer's layout.
  const { knobProps: fieldKnobs } = useResolvedKnobs({ compact: true });
  const isMobile = !sm;
  const packed = Boolean(compact && insideTable);
  const [availableWidth, setAvailableWidth] = useState<number | undefined>();
  const handleLayout = (event: LayoutEvent) => {
    const { width } = event.nativeEvent.layout;
    if (width > 0) {
      setAvailableWidth((previous) => (previous === width ? previous : width));
    }
  };
  // LC-71: mount the composite-boundary ring sheet before Select/Input paint.
  ensureCompositeFocusRing();

  // Budget the numbered window from the active theme's control geometry.
  // An unmeasured host uses the safe simple presentation, including SSR.
  const pageControls =
    getPaginationItems(metrics.totalPages, metrics.currentPage).length + 2 + (!compact && !isMobile ? 2 : 0);
  const simplePager =
    availableWidth === undefined || availableWidth < numberedPagerBudget(knobProps, pageControls, packed);
  return { knobProps, fieldKnobs, isMobile, packed, handleLayout, simplePager };
};

type FooterGeometry = ReturnType<typeof useFooterGeometry>;

/** Page-size choices: the usable options plus the current size, ascending. */
const usePageSizeOptions = (pageSizeOptions: number[], currentSize: number) =>
  useMemo(() => {
    const sizes = new Set(pageSizeOptions.filter(isUsablePageSize));
    if (currentSize > 0) {
      sizes.add(currentSize);
    }
    return [...sizes].toSorted((a, b) => a - b);
  }, [pageSizeOptions, currentSize]);

/** Which footer parts show. Compact-inside-DataTable: the table footer already paints the range. */
const footerParts = (props: DataTablePaginationProps, metrics: PageMetrics, geometry: FooterGeometry) => {
  const { showInfo = true, showPageJump = true, showPagerWhenSinglePage = false, compact } = props;
  const showPager = metrics.totalPages > 1 || showPagerWhenSinglePage;
  const jumpFits = !compact && !geometry.isMobile && !geometry.simplePager;
  return {
    showPager,
    showRange: showInfo && !geometry.packed,
    showJump: showPageJump && showPager && jumpFits,
  };
};

interface FooterHandlers {
  handlePageSizeChange: (newPageSize: number) => void;
  handlePageChange: (newPageIndex: number) => void;
}

const footerHandlers = (
  pagination: FooterPagination,
  onPaginationChange: ReturnType<typeof usePaginationSource>['onPaginationChange'],
  totalPages: number,
): FooterHandlers => ({
  handlePageSizeChange: (newPageSize) => {
    const unchanged = newPageSize === pagination.pageSize && pagination.pageIndex === 0;
    if (!isUsablePageSize(newPageSize) || unchanged) {
      return;
    }
    onPaginationChange({ pageIndex: 0, pageSize: newPageSize });
  },
  handlePageChange: (newPageIndex) => {
    if (newPageIndex >= 0 && newPageIndex < totalPages) {
      onPaginationChange({ pageIndex: newPageIndex, pageSize: pagination.pageSize });
    }
  },
});

/**
 * DataTable footer pager. Page navigation is the catalog
 * `Pagination` component (`variant={simplePager ? "simple" : "numbered"}`) — one pagination idiom
 * across the system. This wrapper adds the table-specific chrome:
 * rows-per-page selector, go-to-page jump, and the item-range summary.
 *
 * Anatomy follows Carbon/MUI table footers: size + numbered window + range,
 * with Ant's quick-jumper only when there is somewhere to type to. Compact
 * inside a DataTable stays shrink-wrapped so the table's own range can sit
 * beside it; standalone compact (reports, stories) keeps the range (LC-37).
 */
export const DataTablePagination = (props: DataTablePaginationProps) => {
  const { insideTable, pagination, onPaginationChange } = usePaginationSource(props);
  const { pageSizeOptions = DEFAULT_OPTIONS, showPageSizeSelector = true, compact } = props;
  const metrics = pageMetrics(pagination);
  const { currentPage, totalPages, totalCount, startItem, endItem } = metrics;
  const geometry = useFooterGeometry(props, insideTable, metrics);
  const { knobProps, fieldKnobs, simplePager } = geometry;
  const sizeOptions = usePageSizeOptions(pageSizeOptions, pagination.pageSize);
  const { showPager, showRange, showJump } = footerParts(props, metrics, geometry);
  const handlers = footerHandlers(pagination, onPaginationChange, totalPages);

  if (!showPager && !showPageSizeSelector && !showRange) {
    return null;
  }

  const helperText = {
    ...knobProps.label,
    color: knobProps.textAccentColor,
    userSelect: 'none' as const,
  };

  const sizeControl = showPageSizeSelector ? (
    <PageSizeControl
      pageSize={pagination.pageSize}
      sizeOptions={sizeOptions}
      helperText={helperText}
      knobs={knobProps}
      fieldKnobs={fieldKnobs}
      onPageSizeChange={handlers.handlePageSizeChange}
    />
  ) : null;

  const pager = showPager ? (
    <Pagination
      variant={simplePager ? 'simple' : 'numbered'}
      total={totalPages}
      page={currentPage}
      onPageChange={(page) => {
        handlers.handlePageChange(page - 1);
      }}
      showFirstLast={!simplePager && !compact && !geometry.isMobile}
      aria-label="Page"
      padding={0}
    />
  ) : null;

  const jumpControl = showJump ? (
    <PageJumpControl
      currentPage={currentPage}
      totalPages={totalPages}
      helperText={helperText}
      knobs={knobProps}
      onJump={(page) => {
        if (page !== pagination.pageIndex) {
          handlers.handlePageChange(page);
        }
      }}
    />
  ) : null;

  const rangeControl = showRange ? (
    <Text
      {...helperText}
      aria-live="polite"
      whiteSpace="nowrap"
      flexShrink={0}>
      {bidiIsolate(formatRange(startItem, endItem, totalCount))}
    </Text>
  ) : null;

  if (geometry.packed) {
    return (
      <PackedFooter
        knobs={knobProps}
        onLayout={geometry.handleLayout}
        sizeControl={sizeControl}
        pager={pager}
      />
    );
  }

  return (
    <StandaloneFooter
      knobs={knobProps}
      onLayout={geometry.handleLayout}
      sizeControl={sizeControl}
      pager={pager}
      jumpControl={jumpControl}
      rangeControl={rangeControl}
    />
  );
};
