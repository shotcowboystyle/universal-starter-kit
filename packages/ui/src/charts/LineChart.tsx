import type { YStackProps } from 'tamagui';

import { useTranslation } from '../shared/i18n';

import { chartDatumText, describeChart } from './accessibility';
import { YAxis } from './Axis';
import { CategoryXAxis } from './CategoryXAxis';
import { ChartDataFrame } from './ChartDataView';
import { ChartSurface } from './ChartSurface';
import { datumEventProps, resolveCartesianPlot } from './compose-chart';
import { createLinearScale, createPointScale, formatChartValue, valueDomain } from './math';
import { AreaSeries, LineSeries } from './series';
import type { ChartCurve, ChartDatum, ChartDatumEvents, ChartSize } from './types';
import { useChartTheme } from './use-chart-theme';

export interface LineChartProps extends ChartDatumEvents, Omit<YStackProps, 'children' | 'width' | 'height'> {
  data: ChartDatum[];
  /** Drawing height in px (default 200). */
  height?: number;
  /** Explicit width bypasses responsive measurement. */
  width?: number;
  /** Explicit series color (data value — passes through untouched). */
  color?: string;
  /** Fill the area under the line (AreaChart preset). */
  showArea?: boolean;
  /** Area fill opacity (default 0.18). */
  areaOpacity?: number;
  curve?: ChartCurve;
  /** Dot on each datum (default true). */
  showPoints?: boolean;
  strokeWidth?: number;
  showXAxis?: boolean;
  showYAxis?: boolean;
  showGrid?: boolean;
  yTicks?: number;
  valueFormatter?: (value: number) => string;
  /** Chart title used in the generated accessible summary. */
  title?: string;
  /** Override the generated accessible summary. */
  label?: string;
  /** Accessible type label override (AreaChart passes its own). */
  typeLabel?: string;
}

interface LinePlotProps {
  size: ChartSize;
  data: ChartDatum[];
  yTicks: number;
  showXAxis: boolean;
  showYAxis: boolean;
  showGrid: boolean;
  format: (value: number) => string;
  fontSize: number;
  showArea: boolean;
  areaOpacity: number | undefined;
  stroke: string;
  strokeWidth: number;
  curve: ChartCurve;
  showPoints: boolean;
  datumProps: ReturnType<typeof datumEventProps>;
}

const LinePlot = (allProps: LinePlotProps) => {
  const {
    size,
    data,
    yTicks,
    showXAxis,
    showYAxis,
    showGrid,
    format,
    fontSize,
    showArea,
    areaOpacity,
    stroke,
    strokeWidth,
    curve,
    showPoints,
    datumProps,
  } = allProps;
  const domain = valueDomain(data.map((datum) => datum.value));
  const plot = resolveCartesianPlot({
    size,
    domain,
    yTicks,
    showXAxis,
    showYAxis,
    format,
    fontSize,
    count: data.length,
  });
  if (!plot) {
    return null;
  }
  const xScale = createPointScale({
    domain: data.map((datum) => datum.label),
    range: [plot.x, plot.x + plot.width],
    padding: 0.5,
  });
  const yScale = createLinearScale({
    domain,
    range: [plot.y + plot.height, plot.y],
  });
  const points = data.map((datum) => ({
    x: xScale(datum.label) ?? plot.x,
    y: yScale(datum.value),
  }));
  return (
    <>
      {showYAxis || showGrid ? (
        <YAxis
          plot={plot}
          scale={yScale}
          ticks={yTicks}
          tickFormat={(value) => format(value)}
          showLabels={showYAxis}
          showGrid={showGrid}
        />
      ) : null}
      {showArea ? (
        <AreaSeries
          points={points}
          baseline={plot.y + plot.height}
          color={stroke}
          opacity={areaOpacity}
          curve={curve}
        />
      ) : null}
      <LineSeries
        data={data}
        points={points}
        color={stroke}
        strokeWidth={strokeWidth}
        curve={curve}
        showPoints={showPoints}
        bounds={size}
        {...datumProps}
      />
      {showXAxis ? (
        <CategoryXAxis
          plot={plot}
          scale={xScale}
          data={data}
        />
      ) : null}
    </>
  );
};

/**
 * Single-series line chart over category points: d3 point/linear scales,
 * knob-driven chrome, palette identity stroke, 44px point hit targets.
 */
export const LineChart = (allProps: LineChartProps) => {
  const {
    data,
    height = 200,
    width,
    color,
    showArea = false,
    areaOpacity,
    curve = 'linear',
    showPoints = true,
    strokeWidth = 2,
    showXAxis = true,
    showYAxis = true,
    showGrid = true,
    yTicks = 4,
    valueFormatter,
    title,
    label,
    typeLabel,
    onDatumPress,
    onDatumHoverIn,
    onDatumHoverOut,
    ...stackProps
  } = allProps;
  const { t } = useTranslation();
  const { palette, labelFontSize } = useChartTheme();
  // One line = one series: explicit `color` is a data value and passes
  // through; the default is the theme identity.
  const stroke = color ?? palette.single;
  const format = valueFormatter ?? formatChartValue;
  const ariaLabel =
    label ??
    describeChart({
      typeLabel: typeLabel ?? (showArea ? t('Area chart') : t('Line chart')),
      title,
      data,
      formatValue: valueFormatter,
    });
  const datumProps = datumEventProps({ onDatumPress, onDatumHoverIn, onDatumHoverOut }, valueFormatter);

  return (
    <ChartDataFrame
      data={data}
      title={title}
      valueFormatter={valueFormatter}
      width={width}>
      <ChartSurface
        label={ariaLabel}
        proof={{
          kind: showArea ? 'area' : 'line',
          separated: false,
          datumText: false,
          datumValues: chartDatumText(data, valueFormatter),
          datumCount: data.length,
        }}
        height={height}
        width={width}
        {...stackProps}>
        {(size) => (
          <LinePlot
            size={size}
            data={data}
            yTicks={yTicks}
            showXAxis={showXAxis}
            showYAxis={showYAxis}
            showGrid={showGrid}
            format={format}
            fontSize={labelFontSize}
            showArea={showArea}
            areaOpacity={areaOpacity}
            stroke={stroke}
            strokeWidth={strokeWidth}
            curve={curve}
            showPoints={showPoints}
            datumProps={datumProps}
          />
        )}
      </ChartSurface>
    </ChartDataFrame>
  );
};

export type AreaChartProps = Omit<LineChartProps, 'showArea'>;

/** Area chart — the LineChart family with the area fill on by default. */
export const AreaChart = (props: AreaChartProps) => (
  <LineChart
    showArea
    {...props}
  />
);
