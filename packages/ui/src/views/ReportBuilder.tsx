import { CaretDownIcon, CaretLeftIcon, CaretRightIcon, CaretUpIcon } from '@phosphor-icons/react';
import {
  ensureKeyboardModalityTracking,
  hairline,
  keyboardFocusRingProps,
  useResolvedKnobs,
  wasKeyboardFocus,
} from '@repo/theme';
import React, { useState, useMemo, useCallback, useId, useRef } from 'react';
import { Text, XStack, YStack } from 'tamagui';
import type { YStackProps } from 'tamagui';

import { BarChart } from '../charts/BarChart';
import { componentColors } from '../component-colors';
import { useDirection } from '../hooks/use-direction';
import { AsyncBoundary, AsyncSkeleton, resolveAsyncStatus } from '../layouts/AsyncBoundary';
import { EmptyState } from '../layouts/Page';
import { ScrollView } from '../ScrollView';
import { useTranslation } from '../shared/i18n';

import { useDomRefCallback } from './dom-interop';
import {
  buildFocusItems,
  cellOf,
  exportRows,
  formatCellValue,
  groupAggregationLabel,
  groupByForAggregation,
  groupByForField,
  groupRows,
  isNumericFieldType,
  nextSort,
  numberAt,
  sortRows,
  toggledSet,
} from './report-data';
import type { GroupByConfig, ReportColumn, ReportGroup, ReportRow, SortDir, SortState } from './report-data';
import { useReportHotkeys } from './report-hotkeys';
import { ReportToolbar } from './report-toolbar';
import { useKeyboardFocusEntry } from './use-keyboard-focus-entry';

export type { GroupByConfig, ReportColumn, ReportRow } from './report-data';

const ACCENT_BACKGROUND = '$accentBackground';

export interface ReportBuilderProps extends Omit<YStackProps, 'children'> {
  columns: ReportColumn[];
  data: ReportRow[];
  groupBy?: GroupByConfig;
  onGroupByChange?: (config: GroupByConfig | null) => void;
  onColumnsChange?: (enabledFieldnames: string[]) => void;
  onExport?: (data: ReportRow[]) => void;
  onRowPress?: (row: ReportRow, index: number) => void;
  showChart?: boolean;
  isLoading?: boolean;
  error?: Error | React.ReactNode;
  onRetry?: () => void;
  hasActiveFilters?: boolean;
}

const rowRing = (isFocused: boolean) =>
  isFocused && wasKeyboardFocus() ? keyboardFocusRingProps : { outlineWidth: 0 as const };

const cellAlign = (col: ReportColumn) => (isNumericFieldType(col.fieldtype) ? ('right' as const) : ('left' as const));

const ariaSortFor = (active: boolean, dir: SortDir | undefined): 'none' | 'ascending' | 'descending' => {
  if (!active) {
    return 'none';
  }
  return dir === 'asc' ? 'ascending' : 'descending';
};

const SimpleBarChart = ({ data, height = 200 }: { data: { label: string; value: number }[]; height?: number }) => {
  const { knobProps } = useResolvedKnobs();
  if (data.length === 0) {
    return null;
  }

  return (
    <YStack
      {...knobProps.surface}
      {...knobProps.containerRadius}
      {...knobProps.panelPadding}
      overflow="hidden">
      <BarChart
        data={data}
        height={height}
      />
    </YStack>
  );
};

// ── Table parts ───────────────────────────────────────────────

interface ReportHeaderRowProps {
  columns: ReportColumn[];
  sort: SortState;
  onSort: (field: string) => void;
}

const ReportHeaderRow = ({ columns, sort, onSort }: ReportHeaderRowProps) => {
  const { knobProps } = useResolvedKnobs();
  const nestedPx = knobProps.nestedControl.px;
  const edgePad = knobProps.panelPadding.padding;
  const iconPx = knobProps.controlIcon.width;
  return (
    <XStack
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is the cross-platform primitive (no native <tr> on RN); role supplies the accessibility semantics
      role="row"
      minHeight={nestedPx}
      alignItems="center"
      backgroundColor={componentColors.surface.background}
      {...hairline.bottom}>
      {columns.map((col) => {
        const active = sort?.field === col.fieldname;
        const SortIcon = active && sort?.dir === 'desc' ? CaretDownIcon : CaretUpIcon;
        return (
          <XStack
            key={col.fieldname}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is the cross-platform primitive (no native <th> on RN); role supplies the accessibility semantics
            role="columnheader"
            aria-sort={ariaSortFor(active, sort?.dir)}
            flex={1}
            minWidth={0}
            minHeight={nestedPx}
            hitSlop={knobProps.nestedControl.hitSlop}
            alignItems="center"
            justifyContent={cellAlign(col) === 'right' ? 'flex-end' : 'flex-start'}
            gap={knobProps.control.gap}
            paddingHorizontal={edgePad}
            cursor="pointer"
            tabIndex={-1}
            onPress={() => {
              onSort(col.fieldname);
            }}
            hoverStyle={{ backgroundColor: componentColors.interactive.background }}>
            <Text
              {...knobProps.label}
              color="$color"
              numberOfLines={1}
              textAlign={cellAlign(col)}>
              {col.label}
            </Text>
            <SortIcon
              size={iconPx}
              weight="bold"
              color={active ? componentColors.text.primary : knobProps.textAccentColor}
              opacity={active ? 1 : 0.35}
            />
          </XStack>
        );
      })}
    </XStack>
  );
};

interface ReportDataRowProps {
  row: ReportRow;
  rowId: string;
  columns: ReportColumn[];
  isFocused: boolean;
  isLast: boolean;
  isGrouped: boolean;
  onPress: (() => void) | undefined;
}

const ReportDataRow = ({ row, rowId, columns, isFocused, isLast, isGrouped, onPress }: ReportDataRowProps) => {
  const { knobProps } = useResolvedKnobs();
  const nestedPx = knobProps.nestedControl.px;
  const edgePad = knobProps.panelPadding.padding;
  return (
    <XStack
      id={rowId}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is the cross-platform primitive (no native <tr> on RN); role supplies the accessibility semantics
      role="row"
      aria-selected={isFocused}
      tabIndex={-1}
      data-focused={isFocused ? true : undefined}
      minHeight={nestedPx}
      alignItems="center"
      backgroundColor={isFocused ? ACCENT_BACKGROUND : 'transparent'}
      {...rowRing(isFocused)}
      hoverStyle={{
        backgroundColor: isFocused ? ACCENT_BACKGROUND : componentColors.interactive.background,
      }}
      {...(isLast ? {} : hairline.bottom)}
      {...(isGrouped ? { paddingInlineStart: knobProps.panelPadding.padding } : {})}
      {...(onPress
        ? {
            cursor: 'pointer',
            hitSlop: knobProps.nestedControl.hitSlop,
            onPress,
          }
        : {})}>
      {columns.map((col) => (
        <Text
          key={col.fieldname}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui Text is the cross-platform primitive (no native <td> on RN); role supplies the accessibility semantics
          role="cell"
          flex={1}
          minWidth={0}
          {...knobProps.body}
          {...knobProps.controlType}
          color="$color"
          paddingHorizontal={edgePad}
          numberOfLines={1}
          textAlign={cellAlign(col)}>
          {formatCellValue(cellOf(row, col.fieldname), col.fieldtype)}
        </Text>
      ))}
    </XStack>
  );
};

interface ReportGroupHeaderProps {
  groupKey: string;
  group: ReportGroup;
  groupBy: GroupByConfig;
  columns: ReportColumn[];
  aggregationLabel: string;
  focusId: string;
  isCollapsed: boolean;
  isFocused: boolean;
  isLast: boolean;
  onPress: () => void;
}

/** The expand/collapse caret: closed points toward the reading direction, open points down. */
const GroupCaret = ({ isCollapsed, size }: { isCollapsed: boolean; size: number }) => {
  const isRTL = useDirection() === 'rtl';
  const CollapsedCaretIcon = isRTL ? CaretLeftIcon : CaretRightIcon;
  const Icon = isCollapsed ? CollapsedCaretIcon : CaretDownIcon;
  return (
    <Icon
      size={size}
      weight="bold"
    />
  );
};

const ReportGroupHeader = (props: ReportGroupHeaderProps) => {
  const { groupKey, group, groupBy, columns, aggregationLabel, focusId } = props;
  const { isCollapsed, isFocused, isLast, onPress } = props;
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  const groupByCol = columns.find((c) => c.fieldname === groupBy.field);
  return (
    <XStack
      id={focusId}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is the cross-platform primitive (no native <tr> on RN); role supplies the accessibility semantics
      role="row"
      aria-expanded={!isCollapsed}
      aria-selected={isFocused}
      tabIndex={-1}
      data-focused={isFocused ? true : undefined}
      minHeight={knobProps.nestedControl.px}
      hitSlop={knobProps.nestedControl.hitSlop}
      paddingHorizontal={knobProps.panelPadding.padding}
      backgroundColor={isFocused ? ACCENT_BACKGROUND : componentColors.interactive.background}
      {...(isLast && isCollapsed ? {} : hairline.bottom)}
      alignItems="center"
      {...knobProps.gap}
      cursor="pointer"
      {...rowRing(isFocused)}
      onPress={onPress}
      hoverStyle={{
        backgroundColor: isFocused ? ACCENT_BACKGROUND : componentColors.interactive.hover,
      }}>
      <GroupCaret
        isCollapsed={isCollapsed}
        size={knobProps.controlIcon.width}
      />
      <Text
        {...knobProps.label}
        color="$accentColor"
        numberOfLines={1}>
        {groupByCol?.label ?? groupBy.field}: {groupKey}
      </Text>
      <Text
        {...knobProps.label}
        color={knobProps.textAccentColor}>
        ({group.rows.length} {group.rows.length === 1 ? t('record') : t('records')})
      </Text>
      <XStack flex={1} />
      <Text
        {...knobProps.label}
        color="$accentColor"
        numberOfLines={1}>
        {groupAggregationLabel(groupBy, columns, aggregationLabel, group.aggregationValue)}
      </Text>
    </XStack>
  );
};

interface ReportTotalsRowProps {
  totals: { col: ReportColumn; value: number }[];
  rowCount: number;
}

const ReportTotalsRow = ({ totals, rowCount }: ReportTotalsRowProps) => {
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  return (
    <XStack
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is the cross-platform primitive (no native <tr> on RN); role supplies the accessibility semantics
      role="row"
      minHeight={knobProps.nestedControl.px}
      alignItems="center"
      paddingHorizontal={knobProps.panelPadding.padding}
      {...hairline.top}
      backgroundColor={componentColors.surface.background}
      {...knobProps.gapLg}
      flexWrap="wrap">
      <Text
        {...knobProps.label}
        color={knobProps.textAccentColor}>
        {t('Totals')}
      </Text>
      {totals.map(({ col, value }) => (
        <Text
          key={col.fieldname}
          {...knobProps.label}
          color="$color">
          {col.label}: <Text {...knobProps.label}>{formatCellValue(value, col.fieldtype)}</Text>
        </Text>
      ))}
      <XStack flex={1} />
      <Text
        {...knobProps.label}
        color={knobProps.textAccentColor}>
        {t('{{count}} row(s)', { count: rowCount })}
      </Text>
    </XStack>
  );
};

const useReportColumns = (
  columns: ReportColumn[],
  onColumnsChange: ((enabledFieldnames: string[]) => void) | undefined,
) => {
  const [enabledColumnSet, setEnabledColumnSet] = useState<Set<string>>(
    () => new Set(columns.flatMap((c) => (c.enabled ? [c.fieldname] : []))),
  );

  const enabledColumns = useMemo(
    () => columns.filter((c) => enabledColumnSet.has(c.fieldname)),
    [columns, enabledColumnSet],
  );

  const numericColumns = useMemo(() => columns.filter((c) => isNumericFieldType(c.fieldtype)), [columns]);

  const toggleColumn = useCallback(
    (fieldname: string) => {
      setEnabledColumnSet((prev) => {
        const next = new Set(prev);
        if (next.has(fieldname)) {
          if (next.size <= 1) {
            return prev;
          }
          next.delete(fieldname);
        } else {
          next.add(fieldname);
        }
        onColumnsChange?.([...next]);
        return next;
      });
    },
    [onColumnsChange],
  );

  return { enabledColumnSet, enabledColumns, numericColumns, handleToggleColumn: toggleColumn };
};

interface ReportGroupingOptions {
  groupByProp: GroupByConfig | undefined;
  onGroupByChange: ((config: GroupByConfig | null) => void) | undefined;
  numericColumns: ReportColumn[];
}

const useReportGrouping = ({ groupByProp, onGroupByChange, numericColumns }: ReportGroupingOptions) => {
  const [internalGroupBy, setInternalGroupBy] = useState<GroupByConfig | null>(groupByProp ?? null);
  const groupBy = groupByProp ?? internalGroupBy;

  const handleGroupByChange = useCallback(
    (config: GroupByConfig | null) => {
      setInternalGroupBy(config);
      onGroupByChange?.(config);
    },
    [onGroupByChange],
  );

  const selectGroupField = useCallback(
    (fieldname: string | null) => {
      handleGroupByChange(groupByForField(groupBy, fieldname));
    },
    [groupBy, handleGroupByChange],
  );

  const selectAggregation = useCallback(
    (aggregation: GroupByConfig['aggregation']) => {
      if (groupBy) {
        handleGroupByChange(groupByForAggregation(groupBy, aggregation, numericColumns));
      }
    },
    [groupBy, handleGroupByChange, numericColumns],
  );

  const selectAggregationField = useCallback(
    (fieldname: string) => {
      if (groupBy) {
        handleGroupByChange({ ...groupBy, aggregationField: fieldname });
      }
    },
    [groupBy, handleGroupByChange],
  );

  return {
    groupBy,
    handleSelectGroupField: selectGroupField,
    handleSelectAggregation: selectAggregation,
    handleSelectAggregationField: selectAggregationField,
  };
};

interface ReportDataOptions {
  data: ReportRow[];
  columns: ReportColumn[];
  enabledColumns: ReportColumn[];
  groupBy: GroupByConfig | null | undefined;
  sort: SortState;
  collapsedGroups: Set<string>;
  emptyGroupLabel: string;
}

/** Sorted, grouped and totaled views of the report data, plus the keyboard focus order. */
const useReportData = ({
  data,
  columns,
  enabledColumns,
  groupBy,
  sort,
  collapsedGroups,
  emptyGroupLabel,
}: ReportDataOptions) => {
  const sortedData = useMemo(() => sortRows(data, columns, sort), [data, sort, columns]);

  const groupedData = useMemo(
    () => (groupBy ? groupRows(sortedData, groupBy, emptyGroupLabel) : null),
    [groupBy, sortedData, emptyGroupLabel],
  );

  const groupEntries = useMemo(() => (groupedData ? Object.entries(groupedData) : []), [groupedData]);

  const chartData = useMemo(
    () => groupEntries.map(([label, group]) => ({ label, value: group.aggregationValue })),
    [groupEntries],
  );

  const totals = useMemo(
    () =>
      enabledColumns.flatMap((col) =>
        isNumericFieldType(col.fieldtype)
          ? [{ col, value: sortedData.reduce((acc, row) => acc + numberAt(row, col.fieldname), 0) }]
          : [],
      ),
    [enabledColumns, sortedData],
  );

  const focusItems = useMemo(
    () => buildFocusItems(groupBy, groupedData ? groupEntries : null, collapsedGroups, sortedData),
    [groupBy, groupedData, groupEntries, collapsedGroups, sortedData],
  );

  return { sortedData, groupedData, groupEntries, chartData, totals, focusItems };
};

interface ReportRowsProps {
  tableId: string;
  columns: ReportColumn[];
  enabledColumns: ReportColumn[];
  groupBy: GroupByConfig | null | undefined;
  groupEntries: [string, ReportGroup][];
  sortedData: ReportRow[];
  collapsedGroups: Set<string>;
  effectiveFocused: number;
  aggregationLabels: Record<GroupByConfig['aggregation'], string>;
  onRowPress: ((row: ReportRow, index: number) => void) | undefined;
  onFocusRow: (focusIdx: number) => void;
  onToggleGroup: (groupKey: string) => void;
}

/** Data rows, flat or grouped; focus indexes follow the on-screen order. */
const ReportRows = ({
  tableId,
  columns,
  enabledColumns,
  groupBy,
  groupEntries,
  sortedData,
  collapsedGroups,
  effectiveFocused,
  aggregationLabels,
  onRowPress,
  onFocusRow,
  onToggleGroup,
}: ReportRowsProps) => {
  const renderDataRow = (row: ReportRow, index: number, focusIdx: number, isLast: boolean, isGrouped = false) => (
    <ReportDataRow
      // oxlint-disable-next-line react-doctor/no-array-index-as-key -- rows without a `name` field carry no stable id and are positional
      key={`${tableId}-row-${String(cellOf(row, 'name') ?? index)}`}
      row={row}
      rowId={`${tableId}-item-${focusIdx}`}
      columns={enabledColumns}
      isFocused={effectiveFocused === focusIdx}
      isLast={isLast}
      isGrouped={isGrouped}
      onPress={
        onRowPress
          ? () => {
              onFocusRow(focusIdx);
              onRowPress(row, index);
            }
          : undefined
      }
    />
  );

  const renderGroupedRows = () => {
    if (!groupBy) {
      return null;
    }
    let cursor = 0;
    return groupEntries.map(([groupKey, group], groupIndex) => {
      const isCollapsed = collapsedGroups.has(groupKey);
      const headerFocus = cursor;
      cursor += 1;
      const isLastGroup = groupIndex === groupEntries.length - 1;
      const rows = isCollapsed
        ? null
        : group.rows.map((row, index) => {
            const focusIdx = cursor;
            cursor += 1;
            return renderDataRow(row, index, focusIdx, isLastGroup && index === group.rows.length - 1, true);
          });
      return (
        <YStack key={groupKey}>
          <ReportGroupHeader
            groupKey={groupKey}
            group={group}
            groupBy={groupBy}
            columns={columns}
            aggregationLabel={aggregationLabels[groupBy.aggregation]}
            focusId={`${tableId}-item-${headerFocus}`}
            isCollapsed={isCollapsed}
            isFocused={effectiveFocused === headerFocus}
            isLast={isLastGroup}
            onPress={() => {
              onFocusRow(headerFocus);
              onToggleGroup(groupKey);
            }}
          />
          {rows}
        </YStack>
      );
    });
  };

  if (groupBy) {
    return renderGroupedRows();
  }
  return sortedData.map((row, index) => renderDataRow(row, index, index, index === sortedData.length - 1));
};

/** Collapsed groups, the column sort and whether the chart is open. */
const useReportViewState = (showChart: boolean) => {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [sort, setSort] = useState<SortState>(null);
  const [chartVisible, setChartVisible] = useState(showChart);

  const toggleGroup = useCallback((groupKey: string) => {
    setCollapsedGroups((prev) => toggledSet(prev, groupKey));
  }, []);

  const cycleSort = useCallback((field: string) => {
    setSort((prev) => nextSort(prev, field));
  }, []);

  const toggleChart = useCallback(() => {
    setChartVisible((visible) => !visible);
  }, []);

  return {
    collapsedGroups,
    sort,
    chartVisible,
    handleToggleGroup: toggleGroup,
    handleCycleSort: cycleSort,
    handleToggleChart: toggleChart,
  };
};

/** Keyboard focus over the on-screen order (group headers and rows). */
const useReportFocus = (focusItemCount: number, gridRef: React.RefObject<HTMLElement | null>) => {
  const { focusedIndex, setFocusedIndex, handleContainerFocus } = useKeyboardFocusEntry();

  const focusRow = useCallback(
    (focusIdx: number) => {
      setFocusedIndex(focusIdx);
      gridRef.current?.focus();
    },
    [gridRef, setFocusedIndex],
  );

  return {
    setFocusedIndex,
    handleContainerFocus,
    handleFocusRow: focusRow,
    effectiveFocused: focusedIndex >= focusItemCount ? -1 : focusedIndex,
  };
};

type ReportModelProps = Pick<
  ReportBuilderProps,
  'columns' | 'data' | 'onGroupByChange' | 'onColumnsChange' | 'onExport' | 'onRowPress'
> & { groupBy: GroupByConfig | undefined; showChart: boolean };

/** Everything the report renders: columns, grouping, sort, grouped / totaled data, focus and the hotkeys. */
const useReportModel = (props: ReportModelProps, emptyGroupLabel: string) => {
  const { columns, data, onGroupByChange, onColumnsChange, onExport, onRowPress } = props;
  const tableId = useId();
  const gridRef = useRef<HTMLElement | null>(null);
  const gridViewRef = useDomRefCallback(gridRef);
  const cols = useReportColumns(columns, onColumnsChange);
  const grouping = useReportGrouping({
    groupByProp: props.groupBy,
    onGroupByChange,
    numericColumns: cols.numericColumns,
  });
  const viewState = useReportViewState(props.showChart);
  const reportData = useReportData({
    data,
    columns,
    enabledColumns: cols.enabledColumns,
    groupBy: grouping.groupBy,
    sort: viewState.sort,
    collapsedGroups: viewState.collapsedGroups,
    emptyGroupLabel,
  });
  const focus = useReportFocus(reportData.focusItems.length, gridRef);
  useReportHotkeys({
    target: gridRef,
    tableId,
    focusItems: reportData.focusItems,
    effectiveFocused: focus.effectiveFocused,
    collapsedGroups: viewState.collapsedGroups,
    setFocusedIndex: focus.setFocusedIndex,
    toggleGroup: viewState.handleToggleGroup,
    onRowPress,
  });

  const { sortedData } = reportData;
  const { enabledColumns } = cols;
  const handleExport = useCallback(() => {
    onExport?.(exportRows(sortedData, enabledColumns));
  }, [sortedData, enabledColumns, onExport]);

  return { tableId, gridViewRef, cols, grouping, viewState, reportData, focus, handleExport };
};

type ReportModel = ReturnType<typeof useReportModel>;

interface ReportGridProps {
  model: ReportModel;
  data: ReportRow[];
  aggregationLabels: Record<GroupByConfig['aggregation'], string>;
  columns: ReportColumn[];
  onRowPress: ReportBuilderProps['onRowPress'] | undefined;
  hasActiveFilters: boolean;
  isInitialLoading: boolean;
  bounded: boolean;
}

/** The report table: header, rows (flat or grouped), the empty state and the totals strip. */
const ReportGrid = (props: ReportGridProps) => {
  const { model, data, aggregationLabels, columns, onRowPress, hasActiveFilters, isInitialLoading, bounded } = props;
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  const { tableId, gridViewRef, cols, grouping, viewState, reportData, focus } = model;
  const { effectiveFocused } = focus;
  const flex = bounded ? 1 : undefined;
  const minHeight = bounded ? 0 : undefined;
  return (
    <YStack
      {...knobProps.surface}
      {...knobProps.containerRadius}
      overflow="hidden"
      flex={flex}
      minHeight={minHeight}>
      {isInitialLoading ? (
        <AsyncSkeleton
          layout="table"
          padding={knobProps.panelPadding.padding}
        />
      ) : (
        <YStack
          ref={gridViewRef}
          flex={flex}
          minHeight={minHeight}
          role="grid"
          aria-rowcount={reportData.sortedData.length}
          aria-colcount={cols.enabledColumns.length}
          aria-label={t('Report')}
          aria-activedescendant={effectiveFocused >= 0 ? `${tableId}-item-${effectiveFocused}` : undefined}
          tabIndex={0}
          outlineWidth={0}
          onFocus={focus.handleContainerFocus}>
          <ScrollView flex={flex}>
            <YStack minWidth="100%">
              <ReportHeaderRow
                columns={cols.enabledColumns}
                sort={viewState.sort}
                onSort={viewState.handleCycleSort}
              />
              <ReportRows
                tableId={tableId}
                columns={columns}
                enabledColumns={cols.enabledColumns}
                groupBy={grouping.groupBy}
                groupEntries={reportData.groupEntries}
                sortedData={reportData.sortedData}
                collapsedGroups={viewState.collapsedGroups}
                effectiveFocused={effectiveFocused}
                aggregationLabels={aggregationLabels}
                onRowPress={onRowPress}
                onFocusRow={focus.handleFocusRow}
                onToggleGroup={viewState.handleToggleGroup}
              />

              {data.length === 0 && (
                <EmptyState
                  compact
                  aria-live="polite"
                  data-async-state={hasActiveFilters ? 'no-results' : 'empty'}
                  title={hasActiveFilters ? t('No results found') : t('No data to display')}
                />
              )}
            </YStack>
          </ScrollView>
          {data.length > 0 && (
            <ReportTotalsRow
              totals={reportData.totals}
              rowCount={data.length}
            />
          )}
        </YStack>
      )}
    </YStack>
  );
};

/** Splits the report's data / behavior props from the chrome and stack props. */
const splitReportProps = ({
  columns,
  data,
  groupBy,
  onGroupByChange,
  onColumnsChange,
  onExport,
  onRowPress,
  showChart = false,
  isLoading = false,
  error = null,
  onRetry,
  hasActiveFilters = false,
  height,
  minHeight,
  ...stackProps
}: ReportBuilderProps) => ({
  model: { columns, data, groupBy, onGroupByChange, onColumnsChange, onExport, onRowPress, showChart },
  isLoading,
  error,
  onRetry,
  hasActiveFilters,
  height,
  minHeight,
  stackProps,
});

/**
 * Generic report builder — report view chrome:
 * column picker, group-by + aggregation, sortable headers, totals strip,
 * optional grouped chart, export. Rows are a stacked group
 * (CONTAINER-CLIP); selected = fill, keyboard focus = one inset ring.
 */
export const ReportBuilder = (props: ReportBuilderProps) => {
  const {
    model: modelProps,
    isLoading,
    error,
    onRetry,
    hasActiveFilters,
    height,
    minHeight,
    stackProps,
  } = splitReportProps(props);
  const { columns, data, onExport, onRowPress } = modelProps;
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  const hasError = resolveAsyncStatus({ error }) === 'error';
  if (typeof document !== 'undefined') {
    ensureKeyboardModalityTracking();
  }
  const model = useReportModel(modelProps, t('(empty)'));
  const { cols, grouping, viewState, reportData } = model;

  if (hasError) {
    return (
      <AsyncBoundary
        error={error}
        onRetry={onRetry}
        layout="table"
        compact
        errorTitle={t("Couldn't load report")}
        {...knobProps.gap}
        {...stackProps}
      />
    );
  }

  const aggregationLabels: Record<GroupByConfig['aggregation'], string> = {
    count: t('Count'),
    sum: t('Sum'),
    avg: t('Average'),
    min: t('Min'),
    max: t('Max'),
  };
  const chartAvailable = Boolean(reportData.groupedData && reportData.chartData.length > 0);

  return (
    <YStack
      testID="report-builder"
      data-testid="report-builder"
      data-size={knobProps.size}
      data-density={knobProps.density}
      {...knobProps.gap}
      height={height}
      minHeight={minHeight}
      {...stackProps}>
      <ReportToolbar
        columns={columns}
        enabledColumnSet={cols.enabledColumnSet}
        enabledCount={cols.enabledColumns.length}
        numericColumns={cols.numericColumns}
        groupBy={grouping.groupBy}
        aggregationLabels={aggregationLabels}
        chartAvailable={chartAvailable}
        chartVisible={viewState.chartVisible}
        onToggleColumn={cols.handleToggleColumn}
        onSelectGroupField={grouping.handleSelectGroupField}
        onSelectAggregation={grouping.handleSelectAggregation}
        onSelectAggregationField={grouping.handleSelectAggregationField}
        onToggleChart={viewState.handleToggleChart}
        onExport={onExport ? model.handleExport : undefined}
      />

      {viewState.chartVisible && chartAvailable && (
        <YStack {...knobProps.gap}>
          <SimpleBarChart data={reportData.chartData} />
        </YStack>
      )}

      <ReportGrid
        model={model}
        data={data}
        aggregationLabels={aggregationLabels}
        columns={columns}
        onRowPress={onRowPress}
        hasActiveFilters={hasActiveFilters}
        isInitialLoading={!hasError && isLoading && data.length === 0}
        bounded={height != null || minHeight != null}
      />
    </YStack>
  );
};
