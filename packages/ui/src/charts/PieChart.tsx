import { useResolvedKnobs } from '@repo/theme';
import { Text, XStack, YStack } from 'tamagui';
import type { YStackProps } from 'tamagui';

import { useTranslation } from '../shared/i18n';

import { chartDatumText, describeChart, describeDatum } from './accessibility';
import { ChartDataFrame } from './ChartDataView';
import { ChartSurface } from './ChartSurface';
import { resolveSeriesFills } from './compose-chart';
import { formatChartValue, pieSlices, canMaskPieSlices, uniqueKeys } from './math';
import { PieSeries } from './series';
import { chartDatumTextProps, chartWebProps } from './svg';
import type { ChartDatum, ChartDatumEvents, ChartSize } from './types';
import { useChartTheme } from './use-chart-theme';

export interface PieChartProps extends ChartDatumEvents, Omit<YStackProps, 'children' | 'width' | 'height'> {
  data: ChartDatum[];
  /** Pie diameter in px (default 200). */
  height?: number;
  /**
   * Donut mode: `true` uses the default hole ratio (0.55); a number sets the
   * inner-radius ratio (0–1). The hole is genuinely transparent (d3 arc
   * innerRadius) — the card surface shows through on every platform.
   */
  donut?: boolean | number;
  /** Explicit radians between slices. Omit for the default boundary mask. */
  padAngle?: number;
  /** Explicit slice colors (data values — pass through untouched). */
  colors?: string[];
  /** Legend rows beside the pie (default true). */
  showLegend?: boolean;
  valueFormatter?: (value: number) => string;
  /** Chart title used in the generated accessible summary. */
  title?: string;
  /** Override the generated accessible summary. */
  label?: string;
}

const DEFAULT_DONUT_RATIO = 0.55;

/**
 * Pie/donut chart. Slices are categorical data, so defaults come from the
 * identity-led categorical palette; per-datum and prop colors pass
 * through untouched. Legend rows carry the accessible per-slice values and
 * remain the reliable interaction surface for thin slices.
 *
 * Containment: the root shrinks with its frame instead of holding
 * its intrinsic width, so in narrow cards the legend wraps below the pie —
 * it never paints past the frame. Inside a legend row the label truncates
 * first (ellipsis); the value is data and never truncates (Axiom 11).
 */
const resolveInnerRatio = (donut: boolean | number): number => {
  if (donut === false) {
    return 0;
  }
  if (donut === true) {
    return DEFAULT_DONUT_RATIO;
  }
  return Math.min(Math.max(donut, 0), 0.9);
};

const PieLegend = ({
  data,
  fills,
  format,
}: {
  data: ChartDatum[];
  fills: string[];
  format: (value: number) => string;
}) => {
  const { knobProps } = useResolvedKnobs();
  const datumKeys = uniqueKeys(data.map((datum) => datum.label));
  return (
    <YStack
      flex={1}
      minWidth={140}
      justifyContent="center"
      gap="$2"
      {...{ 'data-pie-legend': 'true' }}>
      {data.map((datum, index) => (
        <XStack
          key={datumKeys[index]}
          {...chartDatumTextProps(index)}
          gap="$2"
          alignItems="center"
          minWidth={0}>
          {/* Legend keys are chart CHROME, not marks: the swatch follows
              the radius knob and goes square in the `none` world (Axiom 3
              NULL). The pinned $2 arc was knob-dead. */}
          <YStack
            width={12}
            height={12}
            borderRadius={knobProps.borderRadius.borderRadius}
            flexShrink={0}
            backgroundColor={fills[index]}
          />
          {/* The label yields (truncates) before the value — values are
              data and never truncate (Axiom 11). */}
          <Text
            {...chartWebProps({ 'data-mpo-chart-datum-label': 'true' })}
            {...knobProps.body}
            fontSize="$2"
            color={knobProps.textAccentColor}
            flex={1}
            numberOfLines={1}>
            {datum.label}
          </Text>
          <Text
            {...chartWebProps({ 'data-mpo-chart-datum-value': 'true' })}
            {...knobProps.body}
            fontSize="$2"
            flexShrink={0}>
            {format(datum.value)}
          </Text>
        </XStack>
      ))}
    </YStack>
  );
};

const PieMarks = ({
  size,
  data,
  innerRatio,
  padAngle,
  fills,
  events,
  valueFormatter,
}: {
  size: ChartSize;
  data: ChartDatum[];
  innerRatio: number;
  padAngle: number | undefined;
  fills: string[];
  events: ChartDatumEvents;
  valueFormatter: ((value: number) => string) | undefined;
}) => {
  const outerRadius = Math.min(size.width, size.height) / 2;
  const total = data.reduce((sum, datum) => sum + datum.value, 0);
  const { onDatumPress, onDatumHoverIn, onDatumHoverOut } = events;
  const interactive = onDatumPress !== undefined || onDatumHoverIn !== undefined || onDatumHoverOut !== undefined;
  return (
    <PieSeries
      data={data}
      cx={size.width / 2}
      cy={size.height / 2}
      outerRadius={outerRadius}
      innerRadius={outerRadius * innerRatio}
      padAngle={padAngle}
      fills={fills}
      onDatumPress={onDatumPress}
      onDatumHoverIn={onDatumHoverIn}
      onDatumHoverOut={onDatumHoverOut}
      datumLabel={interactive ? (datum) => describeDatum({ datum, total, formatValue: valueFormatter }) : undefined}
    />
  );
};

export const PieChart = (allProps: PieChartProps) => {
  const {
    data,
    height = 200,
    donut = false,
    padAngle,
    colors,
    showLegend = true,
    valueFormatter,
    title,
    label,
    onDatumPress,
    onDatumHoverIn,
    onDatumHoverOut,
    ...stackProps
  } = allProps;
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  const { palette } = useChartTheme();
  const fills = resolveSeriesFills(data, palette, { colors, categorical: true });
  const format = valueFormatter ?? formatChartValue;
  const ariaLabel =
    label ??
    describeChart({
      typeLabel: donut === false || donut === 0 ? t('Pie chart') : t('Donut chart'),
      title,
      data,
      formatValue: valueFormatter,
      includeShare: true,
    });
  const innerRatio = resolveInnerRatio(donut);

  const chart = (
    // `flexShrink` + `minWidth 0` let a row parent (e.g. Card.Footer)
    // constrain the chart below its intrinsic width — the wrap then stacks
    // the legend under the pie instead of painting past the frame.
    <XStack
      flexWrap="wrap"
      alignItems="center"
      flexShrink={1}
      minWidth={0}
      {...knobProps.gap}
      {...chartWebProps({ 'data-mpo-chart-owner': 'true' })}
      {...stackProps}>
      <YStack
        width={height}
        height={height}>
        <ChartSurface
          label={ariaLabel}
          proof={{
            kind: innerRatio > 0 ? 'donut' : 'pie',
            separated:
              padAngle === undefined
                ? canMaskPieSlices(pieSlices(data), (height / 2) * innerRatio, height / 2)
                : padAngle > 0,
            datumText: showLegend,
            datumValues: chartDatumText(data, valueFormatter),
            datumCount: data.length,
          }}
          height={height}
          width={height}>
          {(size) => (
            <PieMarks
              size={size}
              data={data}
              innerRatio={innerRatio}
              padAngle={padAngle}
              fills={fills}
              events={{ onDatumPress, onDatumHoverIn, onDatumHoverOut }}
              valueFormatter={valueFormatter}
            />
          )}
        </ChartSurface>
      </YStack>

      {showLegend ? (
        <PieLegend
          data={data}
          fills={fills}
          format={format}
        />
      ) : null}
    </XStack>
  );
  return showLegend ? (
    chart
  ) : (
    <ChartDataFrame
      data={data}
      title={title}
      valueFormatter={valueFormatter}>
      {chart}
    </ChartDataFrame>
  );
};
