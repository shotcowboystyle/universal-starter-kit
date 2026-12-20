import { splitNestedControl } from '@repo/forms';
import { flattenStateStyles } from '@repo/forms/shared/flat-states';
import { elevationShadow, formatCurrency, formatNumber, formatPercent, useResolvedKnobs } from '@repo/theme';
import React, { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Text, XStack, YStack, isWeb, H2, H3, H4, H5, H6 } from 'tamagui';
import type { YStackProps } from 'tamagui';

import { BarChart } from '../charts/BarChart';
import { ChartDataView } from '../charts/ChartDataView';
import { LineChart } from '../charts/LineChart';
import { PieChart } from '../charts/PieChart';
import { Sparkline } from '../charts/Sparkline';
import { componentColors, sectionHeading } from '../component-colors';
import { AsyncBoundary } from '../layouts/AsyncBoundary';
import { Meter } from '../Meter';
import { ScrollView } from '../ScrollView';
import { useTranslation } from '../shared/i18n';
import { Card } from '../surfaces';

import { webOnlyProps } from './dom-interop';
import { hasNode, isNonEmpty, isString, orDefault } from './guards';

/**
 * Card sub-titles read at the ONE
 * shared 20px section scale and step through sequential heading levels. A
 * chart/KPI card is a section under the page H1, so it defaults to level 2.
 */
const SECTION_HEADING_TAGS = { 2: H2, 3: H3, 4: H4, 5: H5, 6: H6 } as const;
export type CardHeadingLevel = 2 | 3 | 4 | 5 | 6;

const trendFill = (color: string): string => {
  if (color === componentColors.semantic.success) {
    return 'green4';
  }
  if (color === componentColors.semantic.error) {
    return 'red4';
  }
  return 'color4';
};

const trendInk = (color: string): string => {
  // Step 11 clears the page, but falls below AA on the status pill's step 4 wash.
  if (color === componentColors.semantic.success) {
    return 'green12';
  }
  if (color === componentColors.semantic.error) {
    return 'red12';
  }
  return color;
};

// ============================================================================
// Types
// ============================================================================

/**
 * Trend direction for KPI cards.
 */
export type TrendDirection = 'up' | 'down' | 'neutral';

/**
 * Chart types supported by the dashboard.
 */
export type ChartType = 'bar' | 'line' | 'pie';

/**
 * Data point for charts.
 */
export interface ChartDataPoint {
  label: string;
  value: number;
  color?: string;
}

/**
 * Configuration for a KPI card.
 */
export interface KPICardConfig {
  id: string;
  title: string;
  value: number | string;
  previousValue?: number;
  trend?: TrendDirection;
  trendValue?: string | number;
  /**
   * Which trend direction is *good* (Axiom 9 — the
   * schema chooses the register). Trend COLOR is derived from `trend ×
   * goodDirection`: an improving metric is `success`, a worsening one is
   * `error`. `"none"` — and *omitted* — paint the trend neutral (direction
   * without sentiment): a metric whose polarity the system doesn't know
   * must not wear a verdict color, so a falling "Overdue Balance" is only
   * painted red when the screen explicitly declares `goodDirection: "up"`,
   * never by guess.
   */
  goodDirection?: 'up' | 'down' | 'none';
  format?: 'number' | 'currency' | 'percent';
  currencySymbol?: string;
  icon?: React.ReactNode;
  color?: string;
  onClick?: () => void;
  /**
   * Grafana Stat / Polaris metric sparkline. Nested-scale height;
   * series color stays on the chart identity palette.
   */
  sparkline?: number[];
}

/**
 * Configuration for a chart.
 */
export interface ChartConfig {
  id: string;
  title: string;
  type: ChartType;
  data: ChartDataPoint[];
  height?: number;
  showLegend?: boolean;
  showLabels?: boolean;
  colors?: string[];
}

/**
 * Dashboard bar-gauge card. The rail is Meter — position within bounds,
 * not Progress (activity toward completion). See `Meter`.
 */
export interface ProgressConfig {
  id: string;
  title: string;
  value: number;
  max?: number;
  format?: 'number' | 'percent';
  color?: string;
}

/**
 * Workspace shortcut: label + nested count pill.
 */
export interface ShortcutConfig {
  id: string;
  title: string;
  count?: number | string;
  icon?: React.ReactNode;
  color?: string;
  onClick?: () => void;
}

/**
 * Link card / Polaris resource list / Grafana table-lite.
 */
export interface DashboardListItem {
  id: string;
  label: string;
  meta?: string;
  onClick?: () => void;
}

export interface ListConfig {
  id: string;
  title: string;
  items: DashboardListItem[];
}

type DashboardMetricWidgetType = 'kpi' | 'chart' | 'progress';
type DashboardLinkWidgetType = 'shortcut' | 'list' | 'custom';

export type DashboardWidgetType = DashboardMetricWidgetType | DashboardLinkWidgetType;

/**
 * Dashboard widget configuration.
 *
 * Catalog (workspace + Grafana-lite + Polaris metrics):
 * number card (`kpi`), plot (`chart`), bar gauge (`progress`), shortcut,
 * link list, and an escape hatch (`custom`).
 */
export interface DashboardWidget {
  id: string;
  type: DashboardWidgetType;
  colSpan?: number;
  rowSpan?: number;
  kpiConfig?: KPICardConfig;
  chartConfig?: ChartConfig;
  progressConfig?: ProgressConfig;
  shortcutConfig?: ShortcutConfig;
  listConfig?: ListConfig;
  content?: ReactNode;
}

/**
 * Props for the generic Dashboard component.
 */
export interface DashboardProps extends Omit<YStackProps, 'children'> {
  /** Widget configurations */
  widgets: DashboardWidget[];
  /** Custom render function for widgets */
  renderWidget?: (widget: DashboardWidget) => React.ReactNode;
  /** Dashboard title */
  title?: string;
  /** Dashboard description */
  description?: string;
  /** Number of columns in the grid (default: 4) */
  columns?: number;
  /** Gap between widgets in pixels (default: 16) */
  gap?: number;
  /** Padding around the dashboard in pixels (default: 16) */
  padding?: number;
  /** Whether dashboard data is loading. */
  isLoading?: boolean;
  /**
   * Failed load. Wins over empty widgets; KPI/count chrome
   * in `chrome` is suppressed on failure.
   */
  error?: Error | ReactNode;
  /** Retry handler for the default error UI. */
  onRetry?: () => void;
  /** Message when widgets array is empty. */
  emptyMessage?: string;
}

// ============================================================================
// Shared card chrome
// ============================================================================

const useWidgetChrome = (onPress?: YStackProps['onPress']) => {
  const resolved = useResolvedKnobs();
  const { knobProps, control } = resolved;
  const nested = splitNestedControl(knobProps.nestedControl);
  const interactive = onPress
    ? {
        cursor: 'pointer' as const,
        hoverStyle: control.hoverKnobProps,
        pressStyle: control.pressKnobProps,
        focusVisibleStyle: control.focusVisibleKnobProps,
        onPress,
        role: 'button' as const,
      }
    : undefined;
  return { knobProps, control, nested, interactive };
};

type WidgetChrome = ReturnType<typeof useWidgetChrome>;

const NestedIconWell = ({
  color,
  box,
  px,
  radius,
  children,
}: {
  color?: string;
  box: ReturnType<typeof splitNestedControl>['box'];
  px: number;
  radius: object;
  children: ReactNode;
}) => (
  <YStack
    {...box}
    {...radius}
    alignItems="center"
    justifyContent="center"
    backgroundColor={orDefault(color, 'accentBackground')}
    overflow="hidden"
    data-nested-px={px}>
    {children}
  </YStack>
);

const TrendPill = ({
  symbol,
  value,
  color,
  px,
  radius,
  label,
}: {
  symbol: string;
  value?: string | number;
  color: string;
  px: number;
  radius: object;
  label: object;
}) => (
  <XStack
    height={px}
    minHeight={px}
    maxHeight={px}
    paddingHorizontal="2"
    alignItems="center"
    gap="1"
    backgroundColor={trendFill(color)}
    {...radius}
    data-nested-px={px}>
    <Text
      {...label}
      color={trendInk(color)}>
      {symbol}
    </Text>
    {value != null && value !== '' && (
      <Text
        {...label}
        color={trendInk(color)}>
        {value}
      </Text>
    )}
  </XStack>
);

// ============================================================================
// KPI Card Component
// ============================================================================

export interface KPICardProps extends Omit<YStackProps, 'children'> {
  config: KPICardConfig;
}

/**
 * The one sentinel resolver for trend sentiment color:
 * color encodes sentiment — `trend × goodDirection` —
 * never direction alone. Undeclared or `"none"` sentiment renders the
 * neutral tier; a metric whose polarity the system doesn't know must not
 * wear a verdict color.
 *
 * The neutral ink is passed in, not looked up. It is ordinary
 * secondary text, so the caller hands over `knobProps.textAccentColor` —
 * a static tier here could not see the `textAccent` knob.
 */
// oxlint-disable-next-line react-doctor/only-export-components -- pure helpers exported on the views barrel; co-located with the widgets that use them
export const resolveTrendColor = (
  trend: TrendDirection | undefined,
  goodDirection: KPICardConfig['goodDirection'],
  neutral: string,
): string => {
  if (!trend || trend === 'neutral') {
    return neutral;
  }
  if (!goodDirection || goodDirection === 'none') {
    return neutral;
  }
  return trend === goodDirection ? componentColors.semantic.success : componentColors.semantic.error;
};

const KPITrendRow = ({
  config,
  symbol,
  color,
  px,
  knobProps,
  formatMetric,
}: {
  config: KPICardConfig;
  symbol: string;
  color: string;
  px: number;
  knobProps: WidgetChrome['knobProps'];
  formatMetric: (num: number) => string;
}) => {
  const { t } = useTranslation();
  const { previousValue } = config;
  return (
    <XStack
      gap="2"
      alignItems="center"
      flexWrap="wrap">
      <TrendPill
        symbol={symbol}
        value={config.trendValue}
        color={color}
        px={px}
        radius={knobProps.borderRadius}
        label={knobProps.label}
      />
      {previousValue !== undefined && (
        <Text
          {...knobProps.label}
          color={knobProps.textAccentColor}>
          {t('vs {{previousValue}}', { previousValue: formatMetric(previousValue) })}
        </Text>
      )}
    </XStack>
  );
};

const TREND_SYMBOLS: Record<TrendDirection, string> = { up: '↑', down: '↓', neutral: '—' };

/** A trend pill shows for any declared direction or a meaningful (non-empty, non-zero) trend value. */
const hasTrendToShow = ({ trend, trendValue }: KPICardConfig): boolean =>
  trend !== undefined || (trendValue !== undefined && trendValue !== '' && trendValue !== 0);

const formatKpiMetric = (format: KPICardConfig['format'], currencySymbol: string | undefined, num: number): string => {
  if (format === 'currency') {
    return formatCurrency(num, { symbol: orDefault(currencySymbol, '$'), fractionDigits: 'auto' });
  }
  return format === 'percent' ? formatPercent(num) : formatNumber(num);
};

const activateOnEnterOrSpace = (event: React.KeyboardEvent<HTMLElement>) => {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return;
  }
  event.preventDefault();
  if (!event.repeat) {
    event.currentTarget.click();
  }
};

/** Web-only navigation props: a focusable, Enter/Space-activated card when it has a press handler. */
const kpiNavigationProps = (id: string, hasPress: boolean) => {
  if (!isWeb) {
    return {};
  }
  return {
    'data-mpo-kpi-navigation': id,
    tabIndex: hasPress ? 0 : undefined,
    onKeyDown: hasPress ? activateOnEnterOrSpace : undefined,
  };
};

interface KPIHeaderProps {
  config: KPICardConfig;
  chrome: WidgetChrome;
  /** Reserved space for the data-view action overlay; null when the card has no data view. */
  actionSize: { width: number; height: number } | null;
  /** Reports the measured header height (only while a data view reserves the action space). */
  onHeaderHeight: (height: number) => void;
}

/** Title, icon well and the placeholder that keeps the title clear of the data-view action. */
const KPIHeader = ({ config, chrome, actionSize, onHeaderHeight }: KPIHeaderProps) => {
  const { knobProps, nested } = chrome;
  return (
    <XStack
      justifyContent="space-between"
      alignItems="center"
      {...knobProps.gap}
      onLayout={
        actionSize
          ? (event) => {
              onHeaderHeight(event.nativeEvent.layout.height);
            }
          : undefined
      }>
      <Text
        {...knobProps.label}
        color={knobProps.textAccentColor}
        flex={1}>
        {config.title}
      </Text>
      {hasNode(config.icon) ? (
        <NestedIconWell
          color={config.color}
          box={nested.box}
          px={nested.px}
          radius={knobProps.borderRadius}>
          {config.icon}
        </NestedIconWell>
      ) : null}
      {actionSize ? (
        <YStack
          width={actionSize.width}
          height={actionSize.height}
          pointerEvents="none"
        />
      ) : null}
    </XStack>
  );
};

/**
 * KPI card — number card + Grafana Stat + Polaris metric.
 * Nested icon well and trend pill use `nestedControl`; the value
 * never takes `sizeToken` as fontSize (that token is a control height).
 */
export const KPICard = ({ config, ...stackProps }: KPICardProps) => {
  const { onPress: consumerOnPress, ...cardProps } = stackProps;
  const onPress = Object.hasOwn(stackProps, 'onPress') ? consumerOnPress : config.onClick;
  const chrome = useWidgetChrome(onPress);
  const { knobProps, nested, interactive } = chrome;
  const { px } = nested;
  const [dataActionSize, setDataActionSize] = useState({ width: 0, height: 44 });
  const [dataHeaderHeight, setDataHeaderHeight] = useState(44);
  const { sparkline } = config;
  const hasDataView = Boolean(sparkline?.length);

  const showTrend = hasTrendToShow(config);
  const { format, currencySymbol } = config;
  const formatMetric = useCallback(
    (num: number) => formatKpiMetric(format, currencySymbol, num),
    [format, currencySymbol],
  );
  const formattedValue = useMemo(
    () => (isString(config.value) ? config.value : formatMetric(config.value)),
    [config.value, formatMetric],
  );

  const trendColor = useMemo(
    () => resolveTrendColor(config.trend, config.goodDirection, knobProps.textAccentColor),
    [config.trend, config.goodDirection, knobProps.textAccentColor],
  );

  const trendSymbol = TREND_SYMBOLS[config.trend ?? 'neutral'];

  const content = (
    <>
      <KPIHeader
        config={config}
        chrome={chrome}
        actionSize={hasDataView ? dataActionSize : null}
        onHeaderHeight={setDataHeaderHeight}
      />

      <Text
        fontSize="8"
        color="color"
        {...knobProps.heading}>
        {formattedValue}
      </Text>

      {hasDataView && sparkline ? (
        <Sparkline
          data={sparkline}
          height={px}
          title={config.title}
          valueFormatter={formatMetric}
        />
      ) : null}

      {showTrend && (
        <KPITrendRow
          config={config}
          symbol={trendSymbol}
          color={trendColor}
          px={px}
          knobProps={knobProps}
          formatMetric={formatMetric}
        />
      )}
    </>
  );
  if (!hasDataView || sparkline === undefined) {
    return (
      <Card
        width="100%"
        {...elevationShadow(knobProps.elevation)}
        {...flattenStateStyles({ ...knobProps.surface, ...interactive })}
        {...stackProps}>
        {content}
      </Card>
    );
  }
  return (
    <ChartDataView
      data={sparkline}
      title={config.title}
      valueFormatter={formatMetric}>
      {({ action }) => (
        <Card
          width="100%"
          {...elevationShadow(knobProps.elevation)}
          {...knobProps.surface}
          {...cardProps}>
          <YStack position="relative">
            <YStack
              {...knobProps.gap}
              {...knobProps.containerRadius}
              {...flattenStateStyles({ ...interactive })}
              tabIndex={onPress ? 0 : undefined}
              {...kpiNavigationProps(config.id, Boolean(onPress))}>
              {content}
            </YStack>
            <YStack
              position="absolute"
              top={Math.max(0, (dataHeaderHeight - dataActionSize.height) / 2)}
              right={0}
              minHeight={44}
              justifyContent="center"
              onLayout={(event) => {
                const { width, height } = event.nativeEvent.layout;
                setDataActionSize((previous) =>
                  previous.width === width && previous.height === height ? previous : { width, height },
                );
              }}>
              {action}
            </YStack>
          </YStack>
        </Card>
      )}
    </ChartDataView>
  );
};
// ============================================================================
// Chart Card Component
// ============================================================================

export interface ChartCardProps extends Omit<YStackProps, 'children'> {
  config: ChartConfig;
  colors?: string[];
  /**
   * Semantic heading level for the card title. Defaults to 2 —
   * a card is a section under the page H1. Pass 3+ when nested so DOM heading
   * levels step without skips. Visual scale is pinned by `sectionHeading`.
   */
  headingLevel?: CardHeadingLevel;
}

/**
 * Chart card component for displaying a chart with a title.
 *
 * Page line: the title renders OUTSIDE the
 * painted card — a chart card is a section, and same-rank section headings
 * share one x with flush siblings (PageSection got the same fix shape).
 * Only the chart body earns the card's panelPadding inset.
 *
 * All chart modes render the universal charts family (`../charts`) —
 * chromeless plot surfaces (SF-CARD stays with this card wrapper) that
 * resolve the canonical `useChartPalette()` themselves:
 * single-series bar/line marks paint the theme identity (accent, or the
 * tint solid under a tinted theme); pie slices take the identity-led
 * categorical palette. Explicit `config.colors` / per-point `color`
 * values are data and pass through untouched (Axiom 11).
 */
export const ChartCard = ({ config, colors, headingLevel = 2, ...stackProps }: ChartCardProps) => {
  const { knobProps } = useResolvedKnobs();
  const HeadingTag = SECTION_HEADING_TAGS[headingLevel];
  const dataColors = config.colors ?? colors;
  const showXAxis = config.showLabels !== false;

  const renderChart = () => {
    if (config.type === 'pie') {
      return (
        <PieChart
          data={config.data}
          height={config.height}
          donut={0.5}
          colors={dataColors}
          showLegend={config.showLegend}
          title={config.title}
        />
      );
    }
    if (config.type === 'line') {
      return (
        <LineChart
          data={config.data}
          title={config.title}
          height={config.height}
          color={dataColors?.[0]}
          showPoints
          showXAxis={showXAxis}
          showYAxis={false}
        />
      );
    }
    return (
      <BarChart
        data={config.data}
        title={config.title}
        height={config.height}
        colors={dataColors}
        showXAxis={showXAxis}
        showYAxis={false}
      />
    );
  };

  const renderCard = (action?: ReactNode) => (
    <YStack
      {...knobProps.gap}
      width="100%"
      {...stackProps}>
      <XStack
        alignItems="center"
        justifyContent="space-between"
        {...knobProps.gap}>
        <HeadingTag
          flex={1}
          minWidth={0}
          margin={0}
          {...knobProps.heading}
          {...sectionHeading}>
          {config.title}
        </HeadingTag>
        {action}
      </XStack>
      <Card
        {...elevationShadow(knobProps.elevation)}
        {...knobProps.surface}>
        {renderChart()}
      </Card>
    </YStack>
  );
  return config.type === 'pie' && config.showLegend !== false ? (
    renderCard()
  ) : (
    <ChartDataView
      data={config.data}
      title={config.title}>
      {({ action }) => renderCard(action)}
    </ChartDataView>
  );
};

// ============================================================================
// Progress / Shortcut / List widgets
// ============================================================================

export interface ProgressCardProps extends Omit<YStackProps, 'children'> {
  config: ProgressConfig;
}

export const ProgressCard = ({ config, ...stackProps }: ProgressCardProps) => {
  const { knobProps } = useWidgetChrome();
  const max = config.max !== undefined && config.max > 0 ? config.max : 100;
  const pct = Math.max(0, Math.min(100, (config.value / max) * 100));
  const label = config.format === 'number' ? formatNumber(config.value) : formatPercent(Math.round(pct));

  return (
    <Card
      width="100%"
      {...elevationShadow(knobProps.elevation)}
      {...knobProps.surface}
      {...stackProps}>
      <Meter
        label={config.title}
        value={config.value}
        min={0}
        max={max}
        format={config.format ?? 'percent'}
        layout="adjacent"
        valueLabel={label}
      />
    </Card>
  );
};

export interface ShortcutCardProps extends Omit<YStackProps, 'children'> {
  config: ShortcutConfig;
}

export const ShortcutCard = ({ config, ...stackProps }: ShortcutCardProps) => {
  const { knobProps, nested, interactive } = useWidgetChrome(config.onClick);
  const { px, box, hitSlop } = nested;

  return (
    <Card
      width="100%"
      {...elevationShadow(knobProps.elevation)}
      {...flattenStateStyles({ ...knobProps.surface, ...interactive })}
      hitSlop={config.onClick ? hitSlop : undefined}
      {...stackProps}>
      <XStack
        alignItems="center"
        {...knobProps.gap}>
        {hasNode(config.icon) ? (
          <NestedIconWell
            color={config.color}
            box={box}
            px={px}
            radius={knobProps.borderRadius}>
            {config.icon}
          </NestedIconWell>
        ) : null}
        <Text
          {...knobProps.body}
          fontWeight="600"
          flex={1}
          numberOfLines={1}>
          {config.title}
        </Text>
        {config.count != null && config.count !== '' ? (
          <XStack
            height={px}
            minHeight={px}
            maxHeight={px}
            minWidth={px}
            paddingHorizontal="2"
            alignItems="center"
            justifyContent="center"
            backgroundColor="color4"
            {...knobProps.borderRadius}
            data-nested-px={px}>
            <Text
              {...knobProps.label}
              color={knobProps.textAccentColor}>
              {config.count}
            </Text>
          </XStack>
        ) : null}
      </XStack>
    </Card>
  );
};

const ListCardRow = ({
  item,
  knobProps,
  control,
  px,
  hitSlop,
}: {
  item: DashboardListItem;
  knobProps: WidgetChrome['knobProps'];
  control: WidgetChrome['control'];
  px: number;
  hitSlop: WidgetChrome['nested']['hitSlop'];
}) => {
  const handlePress = item.onClick;
  const clickableProps = handlePress
    ? {
        cursor: 'pointer' as const,
        hitSlop,
        hoverStyle: control.hoverKnobProps,
        pressStyle: control.pressKnobProps,
        focusVisibleStyle: control.focusVisibleKnobProps,
        role: 'button' as const,
      }
    : undefined;
  return (
    <XStack
      height={px}
      minHeight={px}
      maxHeight={px}
      alignItems="center"
      justifyContent="space-between"
      {...knobProps.gap}
      data-nested-px={px}
      {...flattenStateStyles({ ...clickableProps })}
      onPress={handlePress}>
      <Text
        {...knobProps.label}
        flex={1}
        numberOfLines={1}>
        {item.label}
      </Text>
      {isNonEmpty(item.meta) ? (
        <Text
          {...knobProps.label}
          color={knobProps.textAccentColor}>
          {item.meta}
        </Text>
      ) : null}
    </XStack>
  );
};

export interface ListCardProps extends Omit<YStackProps, 'children'> {
  config: ListConfig;
  headingLevel?: CardHeadingLevel;
}

export const ListCard = ({ config, headingLevel = 2, ...stackProps }: ListCardProps) => {
  const { knobProps, nested, control } = useWidgetChrome();
  const { px, hitSlop } = nested;
  const HeadingTag = SECTION_HEADING_TAGS[headingLevel];

  return (
    <YStack
      {...knobProps.gap}
      width="100%"
      {...stackProps}>
      <HeadingTag
        margin={0}
        {...knobProps.heading}
        {...sectionHeading}>
        {config.title}
      </HeadingTag>
      <Card
        {...elevationShadow(knobProps.elevation)}
        {...knobProps.surface}>
        {config.items.map((item) => (
          <ListCardRow
            key={item.id}
            item={item}
            knobProps={knobProps}
            control={control}
            px={px}
            hitSlop={hitSlop}
          />
        ))}
      </Card>
    </YStack>
  );
};

// oxlint-disable typescript/promise-function-async -- ReactNode includes Promise in React 19's types; these renderers are synchronous
const WIDGET_RENDERERS: Record<DashboardWidgetType, (widget: DashboardWidget) => ReactNode> = {
  kpi: (w) => (w.kpiConfig ? <KPICard config={w.kpiConfig} /> : null),
  chart: (w) => (w.chartConfig ? <ChartCard config={w.chartConfig} /> : null),
  progress: (w) => (w.progressConfig ? <ProgressCard config={w.progressConfig} /> : null),
  shortcut: (w) => (w.shortcutConfig ? <ShortcutCard config={w.shortcutConfig} /> : null),
  list: (w) => (w.listConfig ? <ListCard config={w.listConfig} /> : null),
  custom: (w) => w.content ?? null,
};

// Configs can arrive as untyped JSON: an unknown type renders nothing, as before, instead of throwing.
const DefaultWidget = ({ widget }: { widget: DashboardWidget }) =>
  Object.hasOwn(WIDGET_RENDERERS, widget.type) ? WIDGET_RENDERERS[widget.type](widget) : null;
// oxlint-enable typescript/promise-function-async

const DashboardHeader = ({ title, description }: Pick<DashboardProps, 'title' | 'description'>) => {
  const { knobProps } = useResolvedKnobs();
  if (!isNonEmpty(title) && !isNonEmpty(description)) {
    return null;
  }
  return (
    <YStack {...knobProps.gap}>
      {isNonEmpty(title) && (
        <H3
          margin={0}
          {...knobProps.heading}>
          {title}
        </H3>
      )}
      {isNonEmpty(description) && (
        <Text
          {...knobProps.body}
          {...knobProps.label}
          color={knobProps.textAccentColor}>
          {description}
        </Text>
      )}
    </YStack>
  );
};

const DashboardWidgetCell = ({
  widget,
  columns,
  gap,
  renderWidget,
}: {
  widget: DashboardWidget;
  columns: number;
  gap: number;
  renderWidget: DashboardProps['renderWidget'];
}) => {
  const span = Math.min(widget.colSpan === undefined || widget.colSpan === 0 ? 1 : widget.colSpan, columns);
  const widthPercent = (span / columns) * 100;
  const adjustedWidth = `calc(${widthPercent}% - ${gap}px)`;

  return (
    <YStack
      data-dashboard-widget={widget.type}
      {...(isWeb
        ? { gridColumn: `span ${span}`, minWidth: 0, width: '100%' }
        : {
            width: adjustedWidth,
            minWidth: 200,
            marginHorizontal: gap / 2,
            marginBottom: gap,
          })}>
      {renderWidget ? renderWidget(widget) : <DefaultWidget widget={widget} />}
    </YStack>
  );
};

// ============================================================================
// Main Dashboard Component
// ============================================================================

/**
 * Generic dashboard component.
 *
 * Renders a grid of KPI, progress, shortcut, list, and chart widgets using
 * the house Card surface. Accepts data purely through props — no fetching.
 *
 * @example
 * ```tsx
 * <Dashboard
 *   title="Sales Overview"
 *   widgets={[
 *     { id: 'revenue', type: 'kpi', kpiConfig: { ... } },
 *     { id: 'chart', type: 'chart', chartConfig: { ... }, colSpan: 2 },
 *   ]}
 * />
 * ```
 */
export const Dashboard = ({
  widgets,
  renderWidget,
  title,
  description,
  columns = 4,
  gap: gapProp,
  padding: paddingProp,
  isLoading = false,
  error = null,
  onRetry,
  emptyMessage: emptyMessageProp,
  ...stackProps
}: DashboardProps) => {
  const { t } = useTranslation();
  const emptyMessage = emptyMessageProp ?? t('No widgets to display');
  const { knobProps } = useResolvedKnobs();
  const gap = gapProp ?? 16;
  const hasError = Boolean(error);

  // CSS grid props are web-only and absent from the RN-flavored View type;
  // Tamagui forwards them to the DOM.
  const gridProps = isWeb
    ? webOnlyProps({ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` })
    : { marginHorizontal: -gap / 2 };

  return (
    <ScrollView>
      <YStack
        {...(paddingProp == null ? knobProps.panelPadding : { padding: paddingProp })}
        gap={gap}
        {...stackProps}>
        <DashboardHeader
          title={title}
          description={description}
        />
        <AsyncBoundary
          loading={!hasError && isLoading && widgets.length === 0}
          empty={!hasError && widgets.length === 0}
          error={error}
          onRetry={onRetry}
          layout="dashboard"
          emptyTitle={emptyMessage}>
          <XStack
            flexWrap="wrap"
            gap={gap}
            {...gridProps}>
            {widgets.map((widget) => (
              <DashboardWidgetCell
                key={widget.id}
                widget={widget}
                columns={columns}
                gap={gap}
                renderWidget={renderWidget}
              />
            ))}
          </XStack>
        </AsyncBoundary>
      </YStack>
    </ScrollView>
  );
};

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Calculate trend direction based on current and previous values.
 */
// oxlint-disable-next-line react-doctor/only-export-components -- pure helpers exported on the views barrel; co-located with the widgets that use them
export const calculateTrend = (current: number, previous: number): TrendDirection => {
  if (current > previous) {
    return 'up';
  }
  if (current < previous) {
    return 'down';
  }
  return 'neutral';
};

/**
 * Calculate percentage change between two values.
 */
// oxlint-disable-next-line react-doctor/only-export-components -- pure helpers exported on the views barrel; co-located with the widgets that use them
export const calculatePercentageChange = (current: number, previous: number): string => {
  if (previous === 0) {
    return current > 0 ? '+100%' : '0%';
  }
  const change = ((current - previous) / previous) * 100;
  const sign = change >= 0 ? '+' : '';
  return `${sign}${change.toFixed(1)}%`;
};

const sumOf = (values: number[]): number => values.reduce((a, b) => a + b, 0);

const AGGREGATORS: Record<'count' | 'sum' | 'avg', (values: number[]) => number> = {
  count: (values) => values.length,
  sum: sumOf,
  avg: (values) => sumOf(values) / values.length,
};

/**
 * Aggregate data for charts.
 */
// oxlint-disable-next-line react-doctor/only-export-components -- pure helpers exported on the views barrel; co-located with the widgets that use them
export const aggregateData = <T,>(
  data: T[],
  groupByField: keyof T,
  valueField: keyof T,
  operation: 'count' | 'sum' | 'avg' = 'count',
): ChartDataPoint[] => {
  const groups: Record<string, number[]> = {};

  for (const item of data) {
    const key = String(item[groupByField]);
    groups[key] ??= [];
    groups[key].push(operation === 'count' ? 1 : Number(item[valueField]) || 0);
  }

  return Object.entries(groups).map(([label, values]) => {
    const value = AGGREGATORS[operation](values);
    return { label, value };
  });
};
