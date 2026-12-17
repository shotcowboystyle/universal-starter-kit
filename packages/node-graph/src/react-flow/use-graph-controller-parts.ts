/**
 * The three concerns `useGraphController` hands off: connecting two ports,
 * auto-layout, and the undo journal. Each is a hook over the controller's
 * shared refs, so the controller itself is left holding the React Flow
 * callbacks and the document state.
 */

import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';

import type { LayoutRunnerKind } from '../diagnostics/types';
import { layout, reconcilePositions } from '../layout/layout';
import type { LayoutResult } from '../layout/types';
import { validateConnection, validateDrop } from '../model/connect';
import type { NodeId, Size, XY } from '../model/document';
import type { GraphHistory } from '../model/history';
import type {
  ConnectionVerdict,
  EdgeKindDefs,
  GraphCommand,
  GraphDocument,
  GraphEdgeOf,
  GraphSchema,
  NodeKindDefs,
} from '../model/index';
import type { GraphNodeSizeKnob } from '../nodes/node-measure';

import type { GraphFlowNodeData } from './flow-adapter';
import { preserveFlowState, toFlowEdges, toFlowNodes } from './flow-adapter';
import type { GraphRelayoutOptions } from './use-graph-controller';
import { applyEdgeChanges, applyNodeChanges } from './xy';
import type { Connection, Edge, EdgeChange, Node, NodeChange } from './xy';

/**
 * Which kind a fresh connection becomes.
 *
 * `"flow"` when the schema has it — control moving is the neutral reading of a
 * plain drag — otherwise the first declared kind, because a schema that omits
 * `flow` has said what its own default is by declaration order.
 */
const defaultEdgeKind = <N extends NodeKindDefs, E extends EdgeKindDefs>(
  schema: GraphSchema<N, E>,
): string | undefined => {
  const names = Object.keys(schema.edges);
  return names.includes('flow') ? 'flow' : names[0];
};

interface ConnectionHandlersInput<N extends NodeKindDefs, E extends EdgeKindDefs> {
  readonly schema: GraphSchema<N, E>;
  readonly documentRef: RefObject<GraphDocument<N, E>>;
  readonly readOnly: boolean;
  readonly commit: (command: GraphCommand<N, E>) => void;
  readonly onConnectionRefused: ((verdict: ConnectionVerdict) => void) | undefined;
}

export const useConnectionHandlers = <N extends NodeKindDefs, E extends EdgeKindDefs>({
  schema,
  documentRef,
  readOnly,
  commit,
  onConnectionRefused,
}: ConnectionHandlersInput<N, E>) => {
  const connectionContext = useCallback(
    (connection: Connection | Edge) => {
      if (!connection.source || !connection.target) {
        return null;
      }
      // A handle id is the PORT id. React Flow allows a node with one unnamed
      // handle, but this package always names them (`GraphPort` requires an
      // `id`), so a null handle here is a half-built drag, not a default.
      const sourcePort = connection.sourceHandle ?? '';
      const targetPort = connection.targetHandle ?? '';
      if (sourcePort === '' || targetPort === '') {
        return null;
      }
      return {
        document: documentRef.current,
        schema,
        source: { node: connection.source, port: sourcePort },
        target: { node: connection.target, port: targetPort },
      };
    },
    [documentRef, schema],
  );

  const isValidConnection = useCallback(
    (connection: Connection | Edge) => {
      if (readOnly) {
        return false;
      }
      const ctx = connectionContext(connection);
      if (!ctx) {
        return false;
      }
      // `validateConnection`, NEVER `validateDrop`: this runs on every pointer
      // tick of a connection drag, and the drop rules are the O(V+E) ones
      // (design §4.4). The type refuses a drop-only rule here; the spec pins
      // that the drop rules do not run.
      return validateConnection(ctx).ok;
    },
    [connectionContext, readOnly],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (readOnly) {
        return;
      }
      const ctx = connectionContext(connection);
      if (!ctx) {
        return;
      }
      const verdict = validateDrop(ctx);
      if (!verdict.ok) {
        onConnectionRefused?.(verdict);
        return;
      }
      const kind = defaultEdgeKind(schema);
      if (kind === undefined || kind === '') {
        return;
      }
      // SAFETY: `schema.edges` is an object keyed by edge kind name; widening
      // it to a string-keyed record only loses the per-kind data typing.
      const spec = (schema.edges as Record<string, { defaultData?: unknown } | undefined>)[kind];
      // SAFETY: `kind` is a declared key of `schema.edges` and `data` is that kind's
      // own `defaultData`, which is the shape `GraphEdgeOf<E>` requires for it.
      // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- see SAFETY above
      const edge = {
        id: `${ctx.source.node}:${ctx.source.port}->${ctx.target.node}:${ctx.target.port}`,
        kind,
        source: ctx.source,
        target: ctx.target,
        // The kind's own `defaultData`. `E[kind]` cannot be proven from a
        // runtime string, so the cast is at the ONE place the kind is chosen,
        // not spread through the command type.
        data: spec?.defaultData ?? {},
      } as unknown as GraphEdgeOf<E>;
      commit({ t: 'addEdges', edges: [edge] });
    },
    [commit, connectionContext, onConnectionRefused, readOnly, schema],
  );

  return { isValidConnection, onConnect };
};

interface RelayoutInput<N extends NodeKindDefs, E extends EdgeKindDefs> {
  readonly documentRef: RefObject<GraphDocument<N, E>>;
  readonly schemaRef: RefObject<GraphSchema<N, E>>;
  readonly readMeasuredSizes: (() => Readonly<Record<NodeId, Size>> | undefined) | undefined;
  readonly size: GraphNodeSizeKnob;
  readonly coarsePointer: boolean;
  readonly readOnly: boolean;
  readonly commit: (command: GraphCommand<N, E>) => void;
}

export const useRelayout = <N extends NodeKindDefs, E extends EdgeKindDefs>({
  documentRef,
  schemaRef,
  readMeasuredSizes,
  size,
  coarsePointer,
  readOnly,
  commit,
}: RelayoutInput<N, E>) => {
  // Relayout bookkeeping. `layoutTouchedRef` is handed back so `onNodesChange`
  // can record the nodes the user moves while a layout is in flight.
  const measuredRef = useRef(readMeasuredSizes);
  // oxlint-disable-next-line react/refs -- latest-value ref, written every render by design
  measuredRef.current = readMeasuredSizes;
  const layoutGenerationRef = useRef(0);
  const layoutTouchedRef = useRef<Set<NodeId> | null>(null);
  const [layoutRunner, setLayoutRunner] = useState<LayoutRunnerKind>('none');
  const [lastLayoutMs, setLastLayoutMs] = useState<number | null>(null);
  const [layoutPending, setLayoutPending] = useState(false);

  /**
   * Auto-layout, design §8. The whole point of this function is that a tidy is
   * ONE history entry: `setPositions` carries absolutes, so its inverse holds
   * the whole prior arrangement and one undo puts the graph back exactly.
   *
   * The staleness rules are two, and they are different:
   *
   *  - A NEWER relayout supersedes an older one outright. Two arrangements
   *    landing one after the other would be two undo entries for one button
   *    press, and the first is not an arrangement anybody asked to keep.
   *  - A node the user TOUCHED mid-flight is skipped, and the rest of the
   *    result still applies. Discarding everything because one node moved
   *    makes a relayout feel like it silently failed.
   */
  const relayout = useCallback(
    async (layoutOptions: GraphRelayoutOptions = {}): Promise<LayoutResult | null> => {
      const source = documentRef.current;
      if (source.nodes.length === 0) {
        return null;
      }

      layoutGenerationRef.current += 1;
      const generation = layoutGenerationRef.current;
      layoutTouchedRef.current = new Set<NodeId>();
      setLayoutPending(true);

      let result: LayoutResult;
      // oxlint-disable-next-line react/todo -- React Compiler cannot analyze try/finally; the finally clears the pending flag on every exit
      try {
        result = await layout(source, schemaRef.current, {
          ...layoutOptions,
          size,
          coarsePointer,
          measured: layoutOptions.measured ?? measuredRef.current?.(),
        });
      } finally {
        if (layoutGenerationRef.current === generation) {
          setLayoutPending(false);
        }
      }

      // A later relayout already went out; this one's arrangement is not the
      // one the user is waiting for.
      if (layoutGenerationRef.current !== generation) {
        return result;
      }

      const touched = layoutTouchedRef.current ?? new Set<NodeId>();
      layoutTouchedRef.current = null;
      setLayoutRunner(result.runner ?? 'inline');
      setLastLayoutMs(result.ms);
      if (readOnly) {
        return result;
      }

      const positions = reconcilePositions(result, touched);
      if (Object.keys(positions).length === 0) {
        return result;
      }

      // `startTransition`, so React never paints a half-laid-out graph and the
      // 200-node commit cannot preempt the frame the user is panning in.
      startTransition(() => {
        commit({ t: 'setPositions', positions });
      });
      return result;
    },
    // oxlint-disable-next-line react/memo-dependencies -- the refs are stable, listed for exhaustive-deps; the compiler sees them as unused
    [coarsePointer, commit, documentRef, readOnly, schemaRef, size],
  );

  return { relayout, layoutTouchedRef, layoutRunner, lastLayoutMs, layoutPending };
};

interface HistoryActionsInput<N extends NodeKindDefs, E extends EdgeKindDefs> {
  readonly history: GraphHistory<N, E>;
  readonly historyVersion: number;
  readonly setHistoryVersion: (update: (version: number) => number) => void;
  readonly documentRef: RefObject<GraphDocument<N, E>>;
  readonly controlled: boolean;
  readonly setOwnDocument: (document: GraphDocument<N, E>) => void;
  readonly onDocumentChange: ((document: GraphDocument<N, E>, command: GraphCommand<N, E>) => void) | undefined;
}

export const useHistoryActions = <N extends NodeKindDefs, E extends EdgeKindDefs>({
  history,
  historyVersion,
  setHistoryVersion,
  documentRef,
  controlled,
  setOwnDocument,
  onDocumentChange,
}: HistoryActionsInput<N, E>) => {
  const publishHistoryChange = useCallback(
    (next: GraphDocument<N, E>, command: GraphCommand<N, E>) => {
      if (next === documentRef.current) {
        return;
      }
      if (!controlled) {
        setOwnDocument(next);
      }
      documentRef.current = next;
      onDocumentChange?.(next, command);
    },
    [controlled, documentRef, onDocumentChange, setOwnDocument],
  );

  const undo = useCallback(() => {
    history.undo(documentRef.current, publishHistoryChange);
    setHistoryVersion((version) => version + 1);
  }, [documentRef, history, publishHistoryChange, setHistoryVersion]);

  const redo = useCallback(() => {
    history.redo(documentRef.current, publishHistoryChange);
    setHistoryVersion((version) => version + 1);
  }, [documentRef, history, publishHistoryChange, setHistoryVersion]);

  return {
    undo,
    redo,
    // `historyVersion` is what makes these re-read after a commit; the journal
    // itself is a stable object, so nothing else would tell React to look.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- historyVersion is the deliberate invalidation key
    canUndo: useMemo(() => history.canUndo(), [history, historyVersion]),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- historyVersion is the deliberate invalidation key
    canRedo: useMemo(() => history.canRedo(), [history, historyVersion]),
  };
};

/** The deltas a finished drag actually produced, zero-movement nodes dropped. */
const dragDeltas = <N extends NodeKindDefs, E extends EdgeKindDefs>(
  document: GraphDocument<N, E>,
  nodes: readonly Node<GraphFlowNodeData>[],
): Readonly<Record<NodeId, XY>> => {
  const live = new Map<string, XY>(nodes.map((node) => [node.id, node.position]));
  const deltas: Record<NodeId, XY> = {};
  for (const node of document.nodes) {
    const to = live.get(node.id);
    if (to === undefined) {
      continue;
    }
    const dx = to.x - node.position.x;
    const dy = to.y - node.position.y;
    if (dx !== 0 || dy !== 0) {
      deltas[node.id] = { x: dx, y: dy };
    }
  }
  return deltas;
};

/** A `position` change that closes a drag. */
const isDragEnd = (change: NodeChange): boolean => change.type === 'position' && change.dragging === false;

/** The generation guard's other half (design §8): remember nodes moved while a layout is in flight. */
const recordTouched = (touched: Set<NodeId> | null, changes: readonly NodeChange[]): void => {
  if (!touched) {
    return;
  }
  for (const change of changes) {
    if (change.type === 'position') {
      touched.add(change.id);
    }
  }
};

interface FlowElementsInput<N extends NodeKindDefs, E extends EdgeKindDefs> {
  readonly document: GraphDocument<N, E>;
  readonly schema: GraphSchema<N, E>;
  readonly schemaRef: RefObject<GraphSchema<N, E>>;
  readonly mapping: Parameters<typeof toFlowNodes>[2];
  readonly documentRef: RefObject<GraphDocument<N, E>>;
  readonly layoutTouchedRef: RefObject<Set<NodeId> | null>;
  readonly readOnly: boolean;
  readonly commit: (command: GraphCommand<N, E>) => void;
}

/**
 * The live React Flow arrays and the two callbacks that move them. The arrays
 * follow the authoritative document; only the END of a drag (or an edge
 * removal) is written back to it.
 */
export const useFlowElements = <N extends NodeKindDefs, E extends EdgeKindDefs>({
  document,
  schema,
  schemaRef,
  mapping,
  documentRef,
  layoutTouchedRef,
  readOnly,
  commit,
}: FlowElementsInput<N, E>) => {
  const [nodes, setNodes] = useState<Node<GraphFlowNodeData>[]>(() => toFlowNodes(document, schema, mapping));
  const [edges, setEdges] = useState<Edge[]>(() => toFlowEdges(document, schema));
  // Latest-value ref: the change callback reads the live array without
  // re-subscribing on every render.
  const nodesRef = useRef(nodes);
  // oxlint-disable-next-line react/refs -- latest-value ref, written every render by design
  nodesRef.current = nodes;
  // Re-derive when the AUTHORITATIVE document changes — a controlled prop, or
  // our own commit. Never mid-drag: `onNodesChange` writes the live array
  // directly and the document does not move until the drag ends, so this
  // effect does not fire and cannot fight the pointer.
  //
  // The schema is keyed by `schema.id`, NOT by object identity. `createGraphSchema`
  // returns a fresh object every call, so `useGraphController({ schema:
  // makeSchema(), … })` — the obvious way to write it, and what the spec does —
  // would otherwise re-derive, re-render, build another schema and never
  // settle. Measured: the first version of this effect hung the spec run
  // outright. `schema.id` is already the schema's identity in this package
  // (design §4.3: it is what crosses the bridge), so keying on it is not a
  // workaround, it is the declared identity. A schema mutated in place under
  // the same id does not re-derive, which is the documented cost.
  useEffect(() => {
    const { current } = schemaRef;
    setNodes((previous) => preserveFlowState(toFlowNodes(document, current, mapping), previous));
    setEdges(toFlowEdges(document, current));
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- keyed by `schema.id` on purpose, see above
  }, [document, schema.id, schemaRef, mapping]);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      // SAFETY: the input array is Node<GraphFlowNodeData>[] and React Flow's
      // changes only move/select/measure existing nodes, so every node keeps its data shape.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
      const next = applyNodeChanges(changes, nodesRef.current) as Node<GraphFlowNodeData>[];
      nodesRef.current = next;
      setNodes(next);
      // The generation guard's other half (design §8). Every node the user
      // moves while a layout is in flight is remembered, so the arriving
      // result can skip it instead of yanking it back under the pointer.
      recordTouched(layoutTouchedRef.current, changes);
      if (readOnly) {
        return;
      }
      // The END of a drag, and only that, is a document edit.
      if (!changes.some(isDragEnd)) {
        return;
      }
      const deltas = dragDeltas(documentRef.current, next);
      if (Object.keys(deltas).length === 0) {
        return;
      }
      commit({ t: 'moveNodes', deltas });
    },
    [commit, documentRef, layoutTouchedRef, readOnly],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      const next = applyEdgeChanges(changes, edges);
      setEdges(next);
      if (readOnly) {
        return;
      }
      const removed = changes
        .filter((change): change is EdgeChange & { type: 'remove'; id: string } => change.type === 'remove')
        .map((change) => change.id);
      if (removed.length === 0) {
        return;
      }
      commit({ t: 'removeEdges', ids: removed });
    },
    [commit, edges, readOnly],
  );

  return { nodes, edges, onNodesChange, onEdgesChange };
};
