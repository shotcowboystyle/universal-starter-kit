/**
 * The hooks behind `NodeGraphCanvas`, one per concern: the event channel,
 * node data edits, alignment snapping, the long-press lasso and the
 * imperative handle. The component keeps the wiring into React Flow.
 */

import { useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Ref, RefObject } from 'react';

import type { GraphEventWire } from '../dom/wire';
import type { SnapGuide } from '../interaction/snap-alignment';
import { applySnapToChanges, createSnapSession, snapContextOptions } from '../interaction/snap-changes';
import type { GraphSnappingOptions } from '../interaction/snap-changes';
import type { LassoLongPressOptions } from '../interaction/use-lasso-select';
import type { KnobEnvelope } from '../knobs/envelope';
import type { EdgeKindDefs, GraphCommand, NodeId, NodeKindDefs, Viewport } from '../model/index';

import { nodeRectOf, selectOnly } from './canvas-measure';
import type { GraphCommandSlot, GraphCommands, NodeGraphHandle } from './graph-handle';
import type { GraphActions } from './GraphActions';
import type { GraphController } from './use-graph-controller';
import type { NodeChange, useReactFlow } from './xy';

type ReactFlowApi = ReturnType<typeof useReactFlow>;

/**
 * The one channel. A stable identity even when the caller passes an inline
 * arrow, because the command bridge builds its handle once and a changing
 * `emit` would rebuild it mid-gesture.
 */
export const useStableEmit = (onGraphEvent: ((event: GraphEventWire) => void) | undefined) => {
  const graphEventRef = useRef(onGraphEvent);
  // oxlint-disable-next-line react/refs -- latest-value ref, written every render by design
  graphEventRef.current = onGraphEvent;
  return useCallback((event: GraphEventWire) => graphEventRef.current?.(event), []);
};

/**
 * The frame after React Flow's first render. It is what the native watchdog
 * times against, because `ready` waits `graphReadySettleMs` for its own
 * diagnostics to fill in and therefore cannot be the thing a liveness check
 * measures — on emulator-5592 the 12 s budget fired on a canvas that was
 * already on screen.
 */
export const usePaintEmit = (emit: (event: GraphEventWire) => void, readBootMs: (() => number | null) | undefined) => {
  const readBootMsRef = useRef(readBootMs);
  // oxlint-disable-next-line react/refs -- latest-value ref, written every render by design
  readBootMsRef.current = readBootMs;
  return useCallback(() => {
    emit({ t: 'paint', bootMs: readBootMsRef.current?.() ?? null });
  }, [emit]);
};

/**
 * Patches one node's `data`, merged over what it already holds, as one
 * `setNodeData` command. A patch for a node that is gone is dropped.
 */
export const useSetNodeData = <N extends NodeKindDefs, E extends EdgeKindDefs>(controller: GraphController<N, E>) =>
  useCallback(
    // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- matches GraphHost.setNodeData; node data is schema-defined per kind
    (id: string, patch: Record<string, unknown>) => {
      const node = controller.document.nodes.find((candidate) => candidate.id === id);
      if (!node) {
        return;
      }
      // SAFETY: node data is always a plain object (JSON record) per the document
      // model; the patch comes from the node's own body for this same kind.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/no-unsafe-dictionary-type -- see SAFETY above
      const data = { ...(node.data as Record<string, unknown>), ...patch };
      // SAFETY: `data` is the node's existing data merged with a patch for the same kind.
      controller.commit({ t: 'setNodeData', id, data } as GraphCommand<N, E>);
    },
    [controller],
  );

interface SnapAlignmentInput<N extends NodeKindDefs, E extends EdgeKindDefs> {
  readonly snapping: GraphSnappingOptions | undefined;
  readonly envelope: KnobEnvelope;
  readonly coarsePointer: boolean;
  readonly controller: GraphController<N, E>;
  readonly reactFlow: ReactFlowApi;
}

/**
 * Snapping sits BETWEEN React Flow and the controller: it rewrites the live
 * drag frames, and the controller still sees one `dragging: false` change and
 * commits once (design §4.5). The session is a ref, not state — it is the
 * drag's memory (S3) and re-rendering on it would rebuild the index it exists
 * to keep.
 */
export const useSnapAlignment = <N extends NodeKindDefs, E extends EdgeKindDefs>({
  snapping,
  envelope,
  coarsePointer,
  controller,
  reactFlow,
}: SnapAlignmentInput<N, E>) => {
  // oxlint-disable-next-line react/hook-use-state -- a mutable session created once; it never needs a setter
  const [snapSession] = useState(createSnapSession);
  const [guides, setGuides] = useState<readonly SnapGuide[]>([]);
  const snapOptions = snapContextOptions({
    snapping,
    // SAFETY: `animation` is a string-valued knob when present.
    animation: envelope.knobs.animation as string | undefined,
    reducedMotion: envelope.prefersReducedMotion,
    coarsePointer,
  });
  const { alignment: snapAlignmentOn, grid: snapGrid, thresholdScreenPx } = snapOptions;
  const controllerNodesRef = useRef(controller.nodes);
  // oxlint-disable-next-line react/refs -- latest-value ref, written every render by design
  controllerNodesRef.current = controller.nodes;
  const controllerChangeRef = useRef(controller.onNodesChange);
  // oxlint-disable-next-line react/refs -- latest-value ref, written every render by design
  controllerChangeRef.current = controller.onNodesChange;

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const snapped = applySnapToChanges(changes, {
        nodes: controllerNodesRef.current,
        zoom: reactFlow.getZoom(),
        session: snapSession,
        alignment: snapAlignmentOn,
        grid: snapGrid,
        thresholdScreenPx,
      });
      // Same reference when nothing fired, so an ordinary pan does not
      // re-render the guide layer 120 times a second.
      setGuides((previous) => (previous.length === 0 && snapped.guides.length === 0 ? previous : snapped.guides));
      // SAFETY: `applySnapToChanges` only rewrites positions of the changes it was given.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
      controllerChangeRef.current(snapped.changes as NodeChange[]);
    },
    [reactFlow, snapAlignmentOn, snapGrid, snapSession, thresholdScreenPx],
  );

  return { onNodesChange, guides, snapOptions };
};

interface LongPressInput {
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly enabled: boolean;
  readonly reactFlowApi: ReactFlowApi;
  readonly emit: (event: GraphEventWire) => void;
}

/**
 * The long press, design §7.3 L1-L7, mounted where the pane is.
 *
 * `useLassoSelect` is called with `mode` CONTROLLED, so it never changes the
 * toolbar's mode itself — the toolbar is a sibling and owns that. What this
 * call is for is `effectiveMode` and `marquee`: while armed the canvas must
 * take `panOnDrag={false}` whatever the toolbar says, or the interceptor
 * stops the gesture already running and the NEXT one pans anyway.
 */
export const useLongPressOptions = ({ rootRef, enabled, reactFlowApi, emit }: LongPressInput) =>
  useMemo<LassoLongPressOptions>(
    () => ({
      rootRef,
      enabled,
      viewport: {
        get: (): Viewport => reactFlowApi.getViewport(),
        set: (viewport: Viewport) => {
          void reactFlowApi.setViewport(viewport, { duration: 0 });
        },
      },
      getNodeRects: () => reactFlowApi.getNodes().map(nodeRectOf),
      onSelect: (ids: readonly NodeId[]) => {
        const wanted = new Set<string>(ids);
        reactFlowApi.setNodes((nodes) => selectOnly(nodes, wanted));
        emit({ t: 'lasso', phase: 'select', ids, haptic: null });
        // The ordinary selection event too, so a consumer that only cares WHAT
        // is selected does not have to know a lasso happened.
        emit({ t: 'selection', ids });
      },
      // A WebView cannot buzz. The shell can, so the canvas asks — a HINT, not
      // a command: whether a buzz is appropriate is the shell's call.
      onHaptic: () => {
        emit({ t: 'lasso', phase: 'arm', ids: [], haptic: 'selection' });
      },
      onCancel: () => {
        emit({ t: 'lasso', phase: 'cancel', ids: [], haptic: null });
      },
    }),
    [emit, enabled, reactFlowApi, rootRef],
  );

/**
 * The imperative handle, filled by `GraphCommandBridge`.
 *
 * `commandSlot` is the DOM shell's own ref when the canvas is inside a
 * WebView, and this local one on web. One slot either way, so the eleven
 * commands have exactly one implementation.
 *
 * The published handle is a stable forwarder, not the slot itself: the slot is
 * null until React Flow mounts, and a `graphRef` that handed out null would
 * make a sibling toolbar fail on the first press after every remount.
 */
export const useCommandSlot = (
  commandSlot: GraphCommandSlot | undefined,
  graphRef: Ref<NodeGraphHandle> | undefined,
): GraphCommandSlot => {
  const ownSlot = useRef<GraphCommands | null>(null);
  const slot = commandSlot ?? ownSlot;
  const handle = useMemo<NodeGraphHandle>(
    () => ({
      fitView: () => slot.current?.fitView(),
      relayout: () => slot.current?.relayout(),
      zoomTo: (zoom) => slot.current?.zoomTo(zoom),
      centerOn: (nodeId) => slot.current?.centerOn(nodeId),
      setSelection: (ids) => slot.current?.setSelection(ids),
      exportViewport: () => slot.current?.exportViewport(),
      undo: () => slot.current?.undo(),
      redo: () => slot.current?.redo(),
      perfStart: (label) => slot.current?.perfStart(label),
      perfStop: (label) => slot.current?.perfStop(label),
      perfMark: (label) => slot.current?.perfMark(label),
      setViewport: (x, y, zoom) => slot.current?.setViewport(x, y, zoom),
      synthPinch: (scale, steps) => slot.current?.synthPinch(scale, steps),
    }),
    [slot],
  );
  useImperativeHandle(graphRef, () => handle, [handle]);
  return slot;
};

/**
 * Published to `children`, which mount BELOW the controller. A Tidy or Undo
 * button has no other way to reach it — see `GraphActions.tsx`.
 */
export const useGraphActionsValue = <N extends NodeKindDefs, E extends EdgeKindDefs>(
  controller: GraphController<N, E>,
): GraphActions => {
  const nodeCount = controller.document.nodes.length;
  return useMemo<GraphActions>(
    () => ({
      relayout: controller.relayout,
      undo: controller.undo,
      redo: controller.redo,
      canUndo: controller.canUndo,
      canRedo: controller.canRedo,
      layoutRunner: controller.layoutRunner,
      lastLayoutMs: controller.lastLayoutMs,
      layoutPending: controller.layoutPending,
      nodeCount,
    }),
    [
      controller.relayout,
      controller.undo,
      controller.redo,
      controller.canUndo,
      controller.canRedo,
      controller.layoutRunner,
      controller.lastLayoutMs,
      controller.layoutPending,
      nodeCount,
    ],
  );
};
