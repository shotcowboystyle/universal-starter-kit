import type { ScaleBand, ScalePoint } from 'd3-scale';

import { XAxis } from './Axis';
import { thinCategories } from './compose-chart';
import type { ChartDatum, PlotArea } from './types';
import { useChartTheme } from './use-chart-theme';

interface CategoryXAxisProps {
  plot: PlotArea;
  scale: ScaleBand<string> | ScalePoint<string>;
  data: ChartDatum[];
}

/** The x axis of a categorical chart, thinning labels to what the plot width can hold. */
export const CategoryXAxis = ({ plot, scale, data }: CategoryXAxisProps) => {
  const { labelFontSize } = useChartTheme();
  return (
    <XAxis
      plot={plot}
      scale={scale}
      tickValues={thinCategories(
        data.map((datum) => datum.label),
        plot.width,
        labelFontSize,
      )}
    />
  );
};
