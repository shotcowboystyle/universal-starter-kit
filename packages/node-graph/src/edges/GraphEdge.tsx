/**
 * ONE registered React Flow edge type, switching on `edge.kind` internally.
 *
 * Design §4.4: the package registers exactly one `edgeType`. That keeps the
 * edge component count at one and the `d`-string building in one place, which
 * is where the merged single-path overview layer plugs in later — 1,968 `<svg>`
 * down to 1 in the engine-split spike. Registering four types would make that a
 * four-site change.
 *
 * `edge.kind` is the MODEL's kind and rides in `edge.data.kind`; React Flow's
 * own `edge.type` is always `graphEdgeType`.
 */

import { usePresetContext, useResolvedKnobs, defaultKnobs } from '@repo/theme';
import type { Animation, BorderWidth } from '@repo/theme';
import { memo } from 'react';
import { SizableText, useTheme, View } from 'tamagui';

import { BaseEdge, EdgeLabelRenderer, getBezierPath, getSmoothStepPath, getStraightPath } from '../react-flow/xy';
import type { EdgeProps } from '../react-flow/xy';

import { resolveEdgeStyle, themeTokenName } from './edge-style';
import type { EdgePathKind, EdgeStyle } from './edge-style';

export const graphEdgeType = 'mpGraphEdge';

export interface GraphEdgeData {
  /** The model's `edge.kind`. */
  readonly kind?: string;
  /** `EdgeKindSpec.appearance`, when the kind is not one of the four. */
  readonly appearance?: string;
  readonly label?: string;
}

interface PathGeometry {
  readonly sourceX: number;
  readonly sourceY: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly sourcePosition: EdgeProps['sourcePosition'];
  readonly targetPosition: EdgeProps['targetPosition'];
}

type EdgePathTuple = [d: string, labelX: number, labelY: number];
type RawPath = readonly [d: string, labelX: number, labelY: number, ...rest: number[]];

/**
 * `step` is `getSmoothStepPath` with a zero corner radius — React Flow has no
 * separate step builder, and the design's table names four path SHAPES, not
 * four functions.
 */
const pathBuilders: Record<EdgePathKind, (geometry: PathGeometry) => RawPath> = {
  bezier: ({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }) =>
    getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }),
  straight: ({ sourceX, sourceY, targetX, targetY }) => getStraightPath({ sourceX, sourceY, targetX, targetY }),
  step: ({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }) =>
    getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 0 }),
  smoothstep: ({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }) =>
    getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }),
};

export const buildEdgePath = (path: EdgePathKind, geometry: PathGeometry): EdgePathTuple => {
  // An unknown kind is a loud error, not a silent blank edge.
  if (!Object.hasOwn(pathBuilders, path)) {
    throw new Error(`buildEdgePath: unknown path kind ${path}`);
  }
  const [d, labelX, labelY] = pathBuilders[path](geometry);
  return [d, labelX, labelY];
};

/**
 * The raw knob values an edge paints from.
 *
 * `useResolvedKnobs` returns `knobProps`, not the knob NAMES, and the edge
 * needs the names because §11 remaps `borderWidth` rather than honoring the
 * resolved value. So this reads the same Preset context `useResolvedKnobs`
 * reads at its own step 1 — which means task 1.6's `KnobEnvelopeProvider`,
 * which rebuilds that context inside the WebView, feeds this hook with no
 * change here.
 */
export interface EdgeKnobs {
  readonly borderWidth: BorderWidth;
  readonly animation: Animation;
}

export const useEdgeKnobs = (): EdgeKnobs => {
  const preset = usePresetContext();
  const knobs = preset ? { ...preset.preset.knobs, ...preset.overrides } : defaultKnobs;
  return { borderWidth: knobs.borderWidth, animation: knobs.animation };
};

/**
 * A token is not a CSS value. `stroke: "$color9"` is an invalid declaration, so
 * the browser drops it and falls through to React Flow's own
 * `.react-flow__edge-path` rule — which resolves to nothing, because its
 * `--xy-edge-stroke` is undefined until task 1.7's bridge writes it. The result
 * is a canvas of invisible edges with visible arrowheads, which is what the
 * story showed before this existed.
 *
 * So the token is resolved through the live Tamagui theme here. Task 1.7's
 * `--mp-graph-edge-stroke` still wins when it lands, because it is the first
 * arm of the `var()` fallback below.
 */
const useStrokeValue = (stroke: string): string => {
  const theme = useTheme();
  // SAFETY: Tamagui's theme proxy maps every token name to an optional `{ get }`
  // gettable; a missing name yields undefined, which `entry?.get?.()` handles.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion, anti-slop/no-unknown-returns -- the theme's static type has no string index; the value is narrowed by the typeof check below
  const entry = (theme as unknown as Record<string, { get?: () => unknown } | undefined>)[themeTokenName(stroke)];
  const value = entry?.get?.();
  // `currentColor` rather than a hex fallback: a hex literal in this package is
  // exactly what `edge-style.test.ts` bans, and an edge that inherits the canvas
  // ink is still visible.
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- a theme value may be a string or a number; only a string is a paintable color
  return typeof value === 'string' ? value : 'currentColor';
};

/**
 * §11 radius: a chip inside the canvas frame steps down, so it remaps to
 * `borderRadiusNested`. Whole `knobProps.*` fragments only, per AGENTS.md — a
 * cherry-picked token is how a chip ends up half-themed.
 *
 * Padding is `panelPadding`, the only complete padding fragment the recipes
 * expose (`public/theme/src/theme/recipes.ts`). §11 rules the chip's RADIUS and
 * says nothing about its padding, so this is the nearest whole fragment rather
 * than an invented one.
 */
const EdgeLabel = ({ label, x, y }: { label: string; x: number; y: number }) => {
  const { knobProps } = useResolvedKnobs({ component: 'GraphEdge' });
  return (
    <EdgeLabelRenderer>
      <View
        className="mp-graph-edge-label"
        position="absolute"
        transform={`translate(-50%, -50%) translate(${x}px, ${y}px)`}
        pointerEvents="none"
        {...knobProps.surface}
        {...knobProps.borderRadiusNested}
        {...knobProps.panelPadding}>
        <SizableText {...knobProps.body}>{label}</SizableText>
      </View>
    </EdgeLabelRenderer>
  );
};

// SAFETY: every edge registered under `graphEdgeType` is built with
// GraphEdgeData (or no data at all), and every field of it is optional.
const readEdgeData = (data: EdgeProps['data']): GraphEdgeData => (data ?? {}) as GraphEdgeData;

/** `data.label` wins; a string React Flow `label` is the fallback; anything else paints no chip. */
const edgeLabelText = (data: GraphEdgeData, label: EdgeProps['label']): string | undefined =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- React Flow's `label` is a ReactNode; only a string fits the text chip
  data.label ?? (typeof label === 'string' ? label : undefined);

const useEdgeStyle = (data: GraphEdgeData): EdgeStyle => {
  const { borderWidth, animation } = useEdgeKnobs();
  return resolveEdgeStyle({ kind: data.kind ?? 'flow', appearance: data.appearance, borderWidth, animation });
};

export const GraphEdgeComponent = (props: EdgeProps) => {
  const data = readEdgeData(props.data);
  const style = useEdgeStyle(data);
  const strokeValue = useStrokeValue(style.stroke);
  const [d, labelX, labelY] = buildEdgePath(style.path, props);
  const label = edgeLabelText(data, props.label);

  return (
    <>
      <BaseEdge
        id={props.id}
        path={d}
        // Already a resolved `url(#...)`: React Flow builds the marker defs
        // from the edges array, so the TYPE is chosen by `edgeMarkerEnd` where
        // the edge is built, not here.
        markerEnd={props.markerEnd}
        style={{
          stroke: `var(--mp-graph-edge-stroke, ${strokeValue})`,
          strokeWidth: style.strokeWidth,
          strokeDasharray: style.strokeDasharray,
          animation: style.animation,
          ...props.style,
        }}
      />
      {label === undefined || label === '' ? null : (
        <EdgeLabel
          label={label}
          x={labelX}
          y={labelY}
        />
      )}
    </>
  );
};

export const GraphEdge = memo(GraphEdgeComponent);

/** The whole registration. One entry, on purpose. */
export const graphEdgeTypes = { [graphEdgeType]: GraphEdge } as const;
