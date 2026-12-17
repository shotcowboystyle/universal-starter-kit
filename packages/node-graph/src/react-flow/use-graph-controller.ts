/**
 * The controller: one document, one undo journal, and the four React Flow
 * callbacks that keep them honest.
 *
 * The rule that shapes everything here: **mid-drag is not a document state.**
 * React Flow emits a `position` change per animation frame, so a two-second
 * drag is ~120 of them. Committing each one would fire `onDocumentChange` 120
 * times, hand a consumer 120 autosaves, and bury the undo stack. So the live
 * React Flow array moves on every frame (the drag has to look right) while the
 * DOCUMENT moves once, when React Flow marks the last change `dragging: false`.
 * `use-graph-controller.test.tsx` pins that at 30 changes → 1 commit → 1 undo.
 *
 * Controlled and uncontrolled are the same code path with a different source of
 * truth: `commit` always computes the next document and always calls
 * `onDocumentChange`; it only WRITES to local state when uncontrolled. A
 * controlled parent that ignores the callback simply sees nothing move, which
 * is the behavior every controlled React input has.
 *
 * Design: docs/design/node-graph-editor.md §4.5, §5.
 */

import { useCallback, useMemo, useRef, useState } from 'react';

import type { LayoutRunnerKind } from '../diagnostics/types';
import type { GraphLayoutOptions } from '../layout/layout';
import type { LayoutResult } from '../layout/types';
import { applyCommand } from '../model/commands';
import type { NodeId, Size } from '../model/document';
import { createHistory } from '../model/history';
import type {
  ConnectionVerdict,
  EdgeKindDefs,
  GraphCommand,
  GraphDocument,
  GraphSchema,
  HistoryOptions,
  NodeKindDefs,
} from '../model/index';
import { FINE_PORT_PITCH, portSpacing } from '../nodes/node-measure';
import type { GraphNodeSizeKnob } from '../nodes/node-measure';

import type { GraphFlowNodeData } from './flow-adapter';
import { useConnectionHandlers, useFlowElements, useHistoryActions, useRelayout } from './use-graph-controller-parts';
import type { Connection, Edge, EdgeChange, Node, NodeChange } from './xy';

/**
 * Dev-only, and genuinely once — a message repeated on every frame of a drag is
 * how a console gets trained out of a team.
 */
const warned = new Set<string>();
const warnOnce = (message: string): void => {
  if (process.env.NODE_ENV === 'production') {
    return;
  }
  if (warned.has(message)) {
    return;
  }
  warned.add(message);
  console.warn(`[@repo/node-graph] ${message}`);
};

/** Test seam. A module-level dedupe set outlives a test file otherwise. */
export const resetControllerWarnings = (): void => {
  warned.clear();
};

/** The document-facing props `useGraphController` and `NodeGraphWeb` both take. */
export interface GraphDocumentProps<N extends NodeKindDefs, E extends EdgeKindDefs> {
  readonly schema: GraphSchema<N, E>;
  /** Controlled. Wins over `defaultDocument`, with a warning, when both are passed. */
  readonly document?: GraphDocument<N, E>;
  /** Uncontrolled seed. Read once, at mount. */
  readonly defaultDocument?: GraphDocument<N, E>;
  readonly onDocumentChange?: (document: GraphDocument<N, E>, command: GraphCommand<N, E>) => void;
  /** Called when a DROP is refused, with the verdict `validateDrop` returned. */
  readonly onConnectionRefused?: (verdict: ConnectionVerdict) => void;
  /** Selection still works; nothing else commits. */
  readonly readOnly?: boolean;
}

export interface UseGraphControllerOptions<N extends NodeKindDefs, E extends EdgeKindDefs> extends GraphDocumentProps<
  N,
  E
> {
  readonly history?: HistoryOptions;
  /** The resolved `size` knob, for the node measure seed. */
  readonly size?: GraphNodeSizeKnob;
  /** Touch surface: widens the port pitch, which raises the node height floor. */
  readonly coarsePointer?: boolean;
  /** The React Flow node type name `NodeGraphWeb` registers. */
  readonly nodeType?: string;
  /**
   * Reads the boxes React Flow has MEASURED, at the moment a relayout starts.
   *
   * A getter rather than a prop: measured sizes change on every observer
   * callback, and holding 200 of them in state would re-render the canvas for
   * a value only `relayout()` ever reads.
   */
  readonly readMeasuredSizes?: () => Readonly<Record<NodeId, Size>> | undefined;
}

export interface GraphController<N extends NodeKindDefs, E extends EdgeKindDefs> {
  readonly document: GraphDocument<N, E>;
  readonly nodes: Node<GraphFlowNodeData>[];
  readonly edges: Edge[];
  readonly onNodesChange: (changes: NodeChange[]) => void;
  readonly onEdgesChange: (changes: EdgeChange[]) => void;
  readonly onConnect: (connection: Connection) => void;
  readonly isValidConnection: (connection: Connection | Edge) => boolean;
  readonly commit: (command: GraphCommand<N, E>) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /**
   * Tidy the graph. ONE `setPositions` command, one undo, design §8.
   *
   * Resolves with the engine's result even when nothing was committed (an
   * empty document, `readOnly`, or a superseded generation), so a caller can
   * report the runner and the ms without inferring them from a side effect.
   * `null` means there was nothing to lay out.
   */
  readonly relayout: (options?: GraphRelayoutOptions) => Promise<LayoutResult | null>;
  /** `none` until the first relayout has resolved a runner. */
  readonly layoutRunner: LayoutRunnerKind;
  /** Engine milliseconds of the last relayout. `null` before the first. */
  readonly lastLayoutMs: number | null;
  /** True from the call until its result has been applied. */
  readonly layoutPending: boolean;
}

/** Everything `layout()` takes except the measure knobs, which the canvas owns. */
export type GraphRelayoutOptions = Omit<GraphLayoutOptions, 'size' | 'coarsePointer'>;

export const defaultGraphNodeType = 'mpGraphNode';

const emptyDocument = <N extends NodeKindDefs, E extends EdgeKindDefs>(): GraphDocument<N, E> => ({
  version: 1,
  nodes: [],
  edges: [],
});

export const useGraphController = <N extends NodeKindDefs, E extends EdgeKindDefs>(
  options: UseGraphControllerOptions<N, E>,
): GraphController<N, E> => {
  const {
    schema,
    document: controlledDocument,
    defaultDocument,
    onDocumentChange,
    onConnectionRefused,
    readOnly = false,
    size = 'medium',
    coarsePointer = false,
    nodeType = defaultGraphNodeType,
    readMeasuredSizes,
  } = options;

  const controlled = controlledDocument !== undefined;
  if (controlled && defaultDocument !== undefined) {
    warnOnce(
      'useGraphController received both `document` and `defaultDocument`. ' +
        '`document` wins; drop `defaultDocument` to silence this.',
    );
  }

  const [ownDocument, setOwnDocument] = useState<GraphDocument<N, E>>(
    () => defaultDocument ?? controlledDocument ?? emptyDocument<N, E>(),
  );
  const document = controlled ? controlledDocument : ownDocument;

  // The journal is per-controller, not per-render. Rebuilding it on an
  // inline `{ limit: 100 }` literal would silently erase the undo stack on
  // every render of the parent, so it is created once, lazily.
  // oxlint-disable-next-line react/hook-use-state -- the journal is mutated through its own methods; it never needs a setter
  const [history] = useState(() => createHistory<N, E>(options.history));
  const [historyVersion, setHistoryVersion] = useState(0);

  const portSpacingPx = coarsePointer ? portSpacing({ coarsePointer }) : FINE_PORT_PITCH;
  const mapping = useMemo(() => ({ size, portSpacingPx, nodeType }), [size, portSpacingPx, nodeType]);

  // Latest-value refs: the callbacks below read the current value without
  // re-subscribing on every render.
  const documentRef = useRef(document);
  // oxlint-disable-next-line react/refs -- latest-value ref, written every render by design
  documentRef.current = document;

  const schemaRef = useRef(schema);
  // oxlint-disable-next-line react/refs -- latest-value ref, written every render by design
  schemaRef.current = schema;

  const commit = useCallback(
    (command: GraphCommand<N, E>) => {
      const { current } = documentRef;
      const next = history.commit(current, command);
      setHistoryVersion((version) => version + 1);
      if (!controlled) {
        setOwnDocument(next);
      }
      documentRef.current = next;
      onDocumentChange?.(next, command);
    },
    [controlled, history, onDocumentChange],
  );

  const { relayout, layoutTouchedRef, layoutRunner, lastLayoutMs, layoutPending } = useRelayout({
    documentRef,
    schemaRef,
    readMeasuredSizes,
    size,
    coarsePointer,
    readOnly,
    commit,
  });

  const { nodes, edges, onNodesChange, onEdgesChange } = useFlowElements({
    document,
    schema,
    schemaRef,
    mapping,
    documentRef,
    layoutTouchedRef,
    readOnly,
    commit,
  });

  const { isValidConnection, onConnect } = useConnectionHandlers({
    schema,
    documentRef,
    readOnly,
    commit,
    onConnectionRefused,
  });
  const { undo, redo, canUndo, canRedo } = useHistoryActions({
    history,
    historyVersion,
    setHistoryVersion,
    documentRef,
    controlled,
    setOwnDocument,
    onDocumentChange,
  });

  return {
    document,
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    isValidConnection,
    commit,
    undo,
    redo,
    canUndo,
    canRedo,
    relayout,
    layoutRunner,
    lastLayoutMs,
    layoutPending,
  };
};

/** Applying a command without a controller — the model half, for a consumer. */
export const applyGraphCommand = <N extends NodeKindDefs, E extends EdgeKindDefs>(
  document: GraphDocument<N, E>,
  command: GraphCommand<N, E>,
): GraphDocument<N, E> => applyCommand(document, command);
