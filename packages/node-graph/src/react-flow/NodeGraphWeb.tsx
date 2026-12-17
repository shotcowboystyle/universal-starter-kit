/**
 * The web canvas: `GraphVars` + `KnobEnvelopeProvider` + `ReactFlow`, in that
 * order, under one root that carries the package's scope class.
 *
 * The order is the whole composition:
 *
 *  1. `GraphVars` writes the `--xy-*` / `--mpo-graph-*` layer onto the root, so
 *     React Flow's OWN stylesheet paints from mpo tokens instead of its
 *     defaults. Nothing else in the package touches a `.react-flow__` selector
 *     (`checkGraphVarsCoverage` in public/config/lint.mjs fails the build if it
 *     does, outside `css/graph.css`).
 *  2. `KnobEnvelopeProvider` rebuilds the Preset / Surface / Intent stack from
 *     the envelope. On web that is the degenerate case — the host stack is
 *     already above us — and it is HERE anyway, because milestone 2's WebView
 *     entry must run the same code path. One path, not two that drift.
 *  3. `ReactFlow` with exactly two registrations: one node type and one edge
 *     type, both switching on the model kind internally.
 *
 * Two stylesheets are imported. `@xyflow/react/dist/style.css` is required and
 * is NOT restated by this package — `css/graph.css` deliberately carries only
 * the handle `position: absolute` the 44pt region needs, not the edge
 * placement rules. Importing it here means a consumer cannot forget.
 */

import '@xyflow/react/dist/style.css';
import '../../css/graph.css';

import { isTouchSurface, useResolvedKnobs } from '@repo/theme';
import type { Knobs } from '@repo/theme';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { CSSProperties, ReactNode, Ref, RefObject } from 'react';

import type { GraphEventWire } from '../dom/wire';
import { graphEdgeTypes } from '../edges/GraphEdge';
import type { GraphSnappingOptions } from '../interaction/snap-changes';
import { useLassoSelect } from '../interaction/use-lasso-select';
import type { GraphInteractionMode } from '../interaction/use-lasso-select';
import type { KnobEnvelope } from '../knobs/envelope';
import { KnobEnvelopeProvider } from '../knobs/KnobEnvelopeProvider';
import { useKnobEnvelope } from '../knobs/use-knob-envelope';
import type { EdgeKindDefs, GraphSchema, NodeKindDefs } from '../model/index';
import { portConnectionRadius } from '../nodes/handle-geometry';
import { defaultOverviewZoom } from '../nodes/lod';
import type { GraphNodeSizeKnob } from '../nodes/node-measure';
import { GraphVars, graphRootClassName } from '../theme/GraphVarsStyle';

import { collectMeasuredSizes } from './canvas-measure';
import { ConnectionPuck } from './ConnectionPuck';
import type { GraphCommandSlot, NodeGraphHandle } from './graph-handle';
import { GraphActionsProvider } from './GraphActions';
import { GraphCommandBridge } from './GraphCommandBridge';
import { GraphHostProvider, GraphNodeHost } from './GraphNodeHost';
import { GraphPaintProbe } from './GraphPaintProbe';
import { GraphZoomVar } from './GraphZoomVar';
import { LassoOverlay } from './LassoOverlay';
import { SnapGuides } from './SnapGuides';
import {
  useCommandSlot,
  useGraphActionsValue,
  useLongPressOptions,
  useSetNodeData,
  useSnapAlignment,
  useStableEmit,
  usePaintEmit,
} from './use-graph-canvas';
import { defaultGraphNodeType, useGraphController } from './use-graph-controller';
import type { GraphDocumentProps } from './use-graph-controller';
import { ReactFlow, ReactFlowProvider, useReactFlow, useStore } from './xy';
import type { NodeTypes } from './xy';

/**
 * The canvas decisions this package makes, spelled once so they can be read
 * and asserted without mounting anything.
 *
 * `onlyRenderVisibleElements` is true, against React Flow's own `false`. It is
 * measured: node drag 25.71 ms → 10.58 ms at 200 nodes / 4× throttle (design
 * §5). It costs nothing at small graphs and is the single largest win at large
 * ones, so the default is the measured one and a consumer opts OUT.
 */
export const graphCanvasDefaults = {
  onlyRenderVisibleElements: true,
  fitView: true,
  /** Below this zoom a node draws in `overview` mode. Design §5. */
  overviewZoom: defaultOverviewZoom,
  /**
   * React Flow's own default is **0.5**, which is ABOVE `overviewZoom`.
   *
   * Measured in Chrome on `NodeGraph/Overview` at 500 nodes: the zoom-out
   * control bottomed out at 0.5, `fitView` clamped there and showed 50 of the
   * 500 nodes, and the overview mode this milestone builds was unreachable —
   * not broken, unreachable, which is worse, because every unit spec around it
   * was green. A level of detail below a floor the user cannot cross is dead
   * code with a passing test suite.
   *
   * `graphCanvasDefaults.minZoom < graphCanvasDefaults.overviewZoom` is
   * asserted in `lod.test.tsx`, so the two cannot drift back into that state.
   */
  minZoom: 0.05,
  maxZoom: 2,
} as const;

/**
 * Re-fit once React Flow has MEASURED the nodes, not just seeded them.
 *
 * Measured in Chrome on `Main`: the seed (design §5) makes React Flow consider
 * every node initialized on the first frame, so its own `fitView` runs against
 * the SEEDED box — 72 px tall — and never runs again. The observer then reports
 * the real 147 px and the bottom row hangs out of the pane. Seeding and
 * fitting are both right; what was missing is that fitting has to happen after
 * the correction, once.
 *
 * Not asserted in a spec: happy-dom measures nothing, so `measured` never turns
 * true there and the effect can only be exercised in a browser. It is what the
 * browser found, and it is checked there.
 */
const FitOnFirstMeasure = ({ enabled }: { enabled: boolean }) => {
  const { fitView } = useReactFlow();
  const allMeasured = useStore((state) => {
    let total = 0;
    let measured = 0;
    for (const node of state.nodeLookup.values()) {
      total += 1;
      if ((node.measured?.height ?? 0) > 0) {
        measured += 1;
      }
    }
    return total > 0 && total === measured;
  });
  const fitted = useRef(false);
  useEffect(() => {
    if (!enabled || fitted.current || !allMeasured) {
      return;
    }
    fitted.current = true;
    void fitView();
  }, [enabled, allMeasured, fitView]);
  return null;
};

export interface NodeGraphWebProps<N extends NodeKindDefs, E extends EdgeKindDefs> extends GraphDocumentProps<N, E> {
  /** Merged on top of the whole Preset chain, and carried across the bridge. */
  readonly knobs?: Partial<Knobs>;
  /** The name the host mounted `<Preset preset=…>` with. See `KnobEnvelope.presetName`. */
  readonly presetName?: string;
  readonly intent?: string | null;
  /**
   * Touch surface: widens the port pitch, raises the handle hit region to the
   * 44 px press floor, and makes fields display-only.
   *
   * Defaults to `isTouchSurface()` (design 7.1 H3). It used to default to
   * `false`, which meant a canvas mounted inside the WebView with nobody
   * passing the prop painted 24 px targets and set `--mpo-graph-handle-hit`
   * to 24 — the press floor missed by twenty pixels, silently, on the one
   * surface the floor is for.
   */
  readonly coarsePointer?: boolean;
  /**
   * `pan` (the default) is React Flow's ordinary canvas. `select` swaps the
   * one-finger pan for a marquee by setting `panOnDrag={false}`, which is the
   * only value that opens the touch guard at `Pane/index.tsx:146` — design
   * §7.3, and `lassoFlowProps` carries the reasoning.
   *
   * Controlled on purpose: the toolbar that flips it lives in the native shell
   * (`GraphToolbar`), outside the WebView, so the canvas is told the mode
   * rather than owning it.
   */
  readonly interactionMode?: GraphInteractionMode;
  readonly onlyRenderVisibleElements?: boolean;
  readonly fitView?: boolean;
  readonly overviewZoom?: number;
  /**
   * Alignment snapping and the optional grid, design §7.2. Alignment is on;
   * pass `{ alignment: false }` to turn the whole thing off, or a `grid` in
   * flow units to compose one with it.
   */
  readonly snapping?: GraphSnappingOptions;
  /**
   * Defaults to 0.05, well under `overviewZoom`. React Flow's own 0.5 sits
   * ABOVE it, which makes overview mode unreachable — see
   * `graphCanvasDefaults.minZoom`. Raising this above `overviewZoom` turns the
   * level of detail off, and that is the consumer's call to make explicitly.
   */
  readonly minZoom?: number;
  readonly maxZoom?: number;
  /** Extra node types a consumer registers alongside the built-in one. */
  readonly nodeTypes?: NodeTypes;
  readonly className?: string;
  readonly style?: CSSProperties;
  /**
   * The one overlay that says what a connection drag is currently over
   * (design §7.4). On by default: it exists only while a drag is in progress,
   * and on a phone the finger occludes the port it is aiming at, which the
   * native spike named the hardest touch item verbatim.
   */
  readonly connectionPuck?: boolean;
  /** Names a node for the puck. Defaults to the node id. */
  readonly nodeLabel?: (nodeId: string) => string | undefined;
  /**
   * The long press, design §7.3, INSIDE the canvas.
   *
   * It used to be a hook a consumer called and wired to a DOM ref of its own
   * (`NodeGraph/Lasso` → `LongPress` did exactly that). On native that story
   * could not mount at all — `View config getter callback for component 'div'
   * must be a function` — because the ref hung off the React Native host tree
   * while the pane it must intercept lives in the WebView's realm, which a
   * host-side ref can never reach.
   *
   * So the gesture moved in here, where the pane exists on both platforms, and
   * a native consumer arms it with a serializable option instead of a hook.
   * Off by default: design §7.3 L7 says nothing changes on a fine pointer.
   */
  readonly longPressLasso?: boolean;
  /**
   * The single channel, on web.
   *
   * Design §9.1's `onEvent`, unwrapped: on native the same union crosses the
   * bridge as JSON, and on web it is handed straight to the caller. One prop
   * rather than six callbacks, for the reason the bridge has one channel —
   * adding an event is then a change to a type and to nothing else.
   */
  readonly onGraphEvent?: (event: GraphEventWire) => void;
  /**
   * The imperative handle, design §9.1.
   *
   * The same eleven commands the native shell forwards across the bridge, so a
   * toolbar written as a sibling drives the canvas identically on both
   * platforms. That is milestone 6's whole rule: a native consumer cannot put
   * children inside the canvas, so the handle is the surface, and a handle that
   * existed only on native would be a surface the web story could not rehearse.
   */
  readonly graphRef?: Ref<NodeGraphHandle>;
  /**
   * The DOM shell's own slot, threaded down so `useDOMImperativeHandle` can
   * forward into it. Consumers use `graphRef`; this is the bridge's door and it
   * is documented so nobody mistakes it for one.
   */
  readonly commandSlot?: GraphCommandSlot;
  /**
   * Which realm this canvas is painting in. Recorded on every perf report, so a
   * device run and a desktop run are distinguishable in the data rather than in
   * someone's memory.
   */
  readonly renderer?: 'react-flow-web' | 'react-flow-dom';
  /**
   * Milliseconds from the DOM bundle's first line to now, when there is a boot
   * record to read. Rides the `paint` event, which is what the native watchdog
   * is measured against (design §9.4). Web has no boot record and passes none.
   */
  readonly readBootMs?: () => number | null;
  /** The DOM realm stamps its boot stage here. Web passes nothing. */
  readonly onCanvasMounted?: () => void;
  /** `Background`, `Controls`, `MiniMap` — React Flow children. */
  readonly children?: ReactNode;
}

/**
 * The canvas CHROME's knobs. A node's own paint comes from its body's
 * `useResolvedKnobs`, not from here; this is the `size` the measure seed
 * reads and the pointer class the var layer needs.
 */
const useCanvasKnobs = (
  { knobs, presetName, intent }: Pick<NodeGraphWebProps<NodeKindDefs, EdgeKindDefs>, 'knobs' | 'presetName' | 'intent'>,
  coarsePointer: boolean,
) => {
  const { knobProps } = useResolvedKnobs();
  // SAFETY: `size` is a declared size knob; `useResolvedKnobs` only ever resolves it to a GraphNodeSizeKnob value.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
  const size = knobProps.size as GraphNodeSizeKnob;
  const envelope = useKnobEnvelope({
    knobs,
    presetName,
    intent: intent ?? undefined,
    pointer: coarsePointer ? 'coarse' : 'fine',
  });
  return { size, envelope };
};

/** The controller over React Flow's instance, and the two contexts the node bodies read it through. */
const useCanvasController = <N extends NodeKindDefs, E extends EdgeKindDefs>(
  props: NodeGraphWebProps<N, E>,
  size: GraphNodeSizeKnob,
  coarsePointer: boolean,
) => {
  const { schema, overviewZoom = graphCanvasDefaults.overviewZoom, readOnly = false } = props;
  const reactFlowApi = useReactFlow();
  /**
   * The boxes React Flow's ResizeObserver has actually reported, read on
   * demand. See `GraphLayoutOptions.measured`: laying a graph out on the seed
   * puts ranks 18 flow units apart where `rankSpacing` asked for 90, because
   * the demo kinds seed 72 px and paint 144-192.
   */
  const readMeasuredSizes = useCallback(() => collectMeasuredSizes(reactFlowApi.getNodes()), [reactFlowApi]);

  const controller = useGraphController<N, E>({
    schema,
    document: props.document,
    defaultDocument: props.defaultDocument,
    onDocumentChange: props.onDocumentChange,
    onConnectionRefused: props.onConnectionRefused,
    readOnly,
    size,
    coarsePointer,
    readMeasuredSizes,
  });
  const setNodeData = useSetNodeData(controller);

  const host = useMemo(
    () => ({
      // SAFETY: the host only reads kind specs by runtime name; erasing N/E loses no runtime information.
      // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- see SAFETY above
      schema: schema as unknown as GraphSchema<NodeKindDefs, EdgeKindDefs>,
      overviewZoom,
      coarsePointer,
      readOnly,
      setNodeData,
    }),
    [schema, overviewZoom, coarsePointer, readOnly, setNodeData],
  );
  const actions = useGraphActionsValue(controller);

  return { reactFlowApi, controller, host, actions };
};

/** The ways a user acts on the canvas besides the controller: snapping, the long-press lasso, and the command slot. */
const useCanvasInteractions = <N extends NodeKindDefs, E extends EdgeKindDefs>(
  props: NodeGraphWebProps<N, E>,
  deps: {
    readonly rootRef: RefObject<HTMLDivElement | null>;
    readonly envelope: KnobEnvelope;
    readonly coarsePointer: boolean;
    readonly controller: ReturnType<typeof useCanvasController<N, E>>['controller'];
    readonly reactFlowApi: ReturnType<typeof useReactFlow>;
    readonly emit: (event: GraphEventWire) => void;
  },
) => {
  const { rootRef, envelope, coarsePointer, controller, reactFlowApi, emit } = deps;
  const { onNodesChange, guides, snapOptions } = useSnapAlignment({
    snapping: props.snapping,
    envelope,
    coarsePointer,
    controller,
    reactFlow: reactFlowApi,
  });
  const longPress = useLongPressOptions({
    rootRef,
    enabled: props.longPressLasso ?? false,
    reactFlowApi,
    emit,
  });
  const lasso = useLassoSelect({ mode: props.interactionMode ?? 'pan', longPress });
  const slot = useCommandSlot(props.commandSlot, props.graphRef);
  return { onNodesChange, guides, snapOptions, lasso, slot };
};

const useCanvasView = <N extends NodeKindDefs, E extends EdgeKindDefs>(props: NodeGraphWebProps<N, E>) => {
  const { coarsePointer = isTouchSurface() } = props;
  /**
   * The canvas root element, needed by three things that all have to agree on
   * WHICH canvas they mean: the zoom variable H7 reads, the frame sampler's
   * transform probe, and the long press's hunt for `.react-flow__pane`. Two
   * canvases on one page is exactly the `NodeGraph/Perf200` layout, so scoping
   * them to a root is not hypothetical tidiness.
   */
  const rootRef = useRef<HTMLDivElement | null>(null);
  const emit = useStableEmit(props.onGraphEvent);
  const onPaint = usePaintEmit(emit, props.readBootMs);
  const { size, envelope } = useCanvasKnobs(props, coarsePointer);
  const { reactFlowApi, controller, host, actions } = useCanvasController(props, size, coarsePointer);
  const interactions = useCanvasInteractions(props, {
    rootRef,
    envelope,
    coarsePointer,
    controller,
    reactFlowApi,
    emit,
  });
  const types = useMemo<NodeTypes>(
    () => ({ [defaultGraphNodeType]: GraphNodeHost, ...props.nodeTypes }),
    [props.nodeTypes],
  );

  return {
    props,
    rootRef,
    emit,
    onPaint,
    size,
    coarsePointer,
    envelope,
    controller,
    host,
    actions,
    types,
    ...interactions,
  };
};

type CanvasViewModel<N extends NodeKindDefs, E extends EdgeKindDefs> = ReturnType<typeof useCanvasView<N, E>>;

/** The root `<div>` class: the package's own, plus the consumer's when given. */
const rootClass = (className: string | undefined): string =>
  className !== undefined && className !== '' ? `${graphRootClassName} ${className}` : graphRootClassName;

const CanvasView = <N extends NodeKindDefs, E extends EdgeKindDefs>({
  props,
  rootRef,
  emit,
  onPaint,
  size,
  coarsePointer,
  envelope,
  controller,
  host,
  actions,
  types,
  onNodesChange,
  guides,
  snapOptions,
  lasso,
  slot,
}: CanvasViewModel<N, E>) => {
  const {
    schema,
    readOnly = false,
    onlyRenderVisibleElements = graphCanvasDefaults.onlyRenderVisibleElements,
    fitView = graphCanvasDefaults.fitView,
    minZoom = graphCanvasDefaults.minZoom,
    maxZoom = graphCanvasDefaults.maxZoom,
    connectionPuck = true,
    nodeLabel,
    className,
    style,
    children,
  } = props;
  /**
   * H5. The magnetic drop radius is the hit DIAMETER, not React Flow's 20 px
   * default, so what snaps a connection is the same circle the user can see
   * and press. 20 px under a 44 px target means a drop that looks on the port
   * and refuses; 44 under a 24 px target means one that looks off it and takes.
   */
  const connectionRadius = portConnectionRadius({ size, coarsePointer });
  const { onEdgesChange, onConnect } = controller;

  return (
    <div
      ref={rootRef}
      className={rootClass(className)}
      data-graph-scheme={envelope.scheme}
      style={{ width: '100%', height: '100%', ...style }}>
      <GraphVars
        vars={envelope.vars}
        scheme={envelope.scheme}
        revision={envelope.revision}
      />
      <KnobEnvelopeProvider envelope={envelope}>
        <GraphActionsProvider value={actions}>
          <GraphHostProvider value={host}>
            <ReactFlow
              nodes={controller.nodes}
              edges={controller.edges}
              nodeTypes={types}
              edgeTypes={graphEdgeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              isValidConnection={controller.isValidConnection}
              connectionRadius={connectionRadius}
              onlyRenderVisibleElements={onlyRenderVisibleElements}
              fitView={fitView}
              minZoom={minZoom}
              maxZoom={maxZoom}
              {...lasso.flowProps}
              // The scheme the envelope resolved, so the canvas chrome and the
              // Tamagui bodies inside it cannot disagree about which theme is on.
              colorMode={envelope.scheme}
              nodesDraggable={!readOnly}
              nodesConnectable={!readOnly}
              elementsSelectable
              proOptions={{ hideAttribution: true }}>
              <FitOnFirstMeasure enabled={fitView} />
              <GraphZoomVar rootRef={rootRef} />
              <GraphPaintProbe onPaint={onPaint} />
              <GraphCommandBridge
                commands={slot}
                culling={onlyRenderVisibleElements}
                emit={emit}
                host={props.renderer ?? 'react-flow-web'}
                rootRef={rootRef}
                onMounted={props.onCanvasMounted}
              />
              <SnapGuides
                guides={guides}
                animated={snapOptions.animateGuides}
              />
              {/* INSIDE the canvas, so the `--xy-selection-*` layer is in scope.
                  Outside it the rectangle is the right size and invisible. */}
              <LassoOverlay rect={lasso.marquee} />
              {connectionPuck ? (
                <ConnectionPuck
                  document={controller.document}
                  schema={schema}
                  nodeLabel={nodeLabel}
                />
              ) : null}
              {children}
            </ReactFlow>
          </GraphHostProvider>
        </GraphActionsProvider>
      </KnobEnvelopeProvider>
    </div>
  );
};

const NodeGraphCanvas = <N extends NodeKindDefs, E extends EdgeKindDefs>(props: NodeGraphWebProps<N, E>) => {
  const view = useCanvasView(props);
  return <CanvasView {...view} />;
};

/**
 * `ReactFlowProvider` is mounted by the package, not asked of the consumer.
 *
 * `GraphNodeHost` reads the store for the live zoom and `GraphNode` calls
 * `useUpdateNodeInternals`; both throw outside a provider. Making the consumer
 * remember it is a failure mode with a confusing message.
 */
export const NodeGraphWeb = <N extends NodeKindDefs, E extends EdgeKindDefs>(props: NodeGraphWebProps<N, E>) => (
  <ReactFlowProvider>
    <NodeGraphCanvas {...props} />
  </ReactFlowProvider>
);
