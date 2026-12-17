/**
 * The state machinery behind `NodeGraphDomInner`, one hook per concern.
 *
 * Split out of the component so each piece reads on its own and the component
 * is left holding only the wiring. Everything here ships in the same DOM
 * bundle as `NodeGraphDomInner`, so it takes no import that file does not.
 */

import { getConfig } from '@tamagui/web';
import type { TamaguiInternalConfig } from '@tamagui/web';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { parseKnobEnvelope } from '../knobs/envelope';
import type { KnobEnvelope } from '../knobs/envelope';
import type {
  ConnectionVerdict,
  EdgeKindDefs,
  GraphCommand,
  GraphDocument,
  GraphSchema,
  NodeKindDefs,
} from '../model/index';
import { getGraphSchema } from '../model/schema';
import { parseDocument } from '../model/serialize';
import { demoGraphSchema } from '../react-flow/demo-node-body';
import { demoGraphSchemaId } from '../react-flow/fixtures';
import { mountedNodeCount, subscribeNodeCensus } from '../react-flow/node-census';
import { xyflowVersion } from '../react-flow/xy';
import { probeRenderedFamily } from '../theme/faces';

import { readBootElapsedMs, graphReadySettleMs as settleGraceMs, stampBootStage } from './boot';
import type { NodeGraphDomInnerProps } from './node-graph-dom-shell';
import { createGraphEventEmitter, createRevEchoGate, isBenignCanvasError } from './wire';
import type { FaceProbeWire, GraphEventWire, GraphFaceDeliveryWire } from './wire';

export type AnyDocument = GraphDocument<NodeKindDefs, EdgeKindDefs>;
export type AnySchema = GraphSchema<NodeKindDefs, EdgeKindDefs>;
export type EnvelopeResult = { value: KnobEnvelope } | { error: string };

export const useGraphEmitter = (onEvent: NodeGraphDomInnerProps['onEvent']): ((event: GraphEventWire) => void) => {
  const emitter = useMemo(
    () =>
      createGraphEventEmitter({
        send: (json) => {
          void onEvent(json);
        },
      }),
    [onEvent],
  );
  useEffect(
    () => () => {
      emitter.dispose();
    },
    [emitter],
  );
  return useCallback(
    (event: GraphEventWire) => {
      emitter.emit(event);
    },
    [emitter],
  );
};

/** The stable gate that suppresses a document echoing back from the host. */
export const useRevEchoGate = () => {
  // oxlint-disable-next-line react/hook-use-state -- a lazily built, render-stable gate; it is never replaced, so there is no setter
  const [gate] = useState(createRevEchoGate);
  return gate;
};

/**
 * The schemas the app's own `'use dom'` entry supplied by value, keyed by id.
 * The single-schema prop is written LAST so it wins a tie: an app that passes
 * both has said the singular one is the answer for its id.
 */
const pickSupplied = (
  schemaId: string,
  single: NodeGraphDomInnerProps['schema'],
  list: NodeGraphDomInnerProps['schemas'],
): AnySchema | undefined => {
  const byId = new Map<string, AnySchema>();
  for (const candidate of [...(list ?? []), ...(single ? [single] : [])]) {
    // SAFETY: the shell already erased N/E; the map is keyed by id and the canvas re-validates documents against it
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- deliberate type erasure at the id-keyed boundary
    byId.set(candidate.id, candidate as unknown as AnySchema);
  }
  return byId.get(schemaId);
};

/**
 * By id first, by value second — and BY VALUE IS A LIST.
 *
 * `schemaId` is the only thing that crosses the bridge, so every mechanism
 * here is a lookup keyed by it. Three sources, in this order:
 *
 *  1. `registerGraphSchema`, the process-wide registry, for an app that would
 *     rather import a registration module than thread a prop;
 *  2. `schemas` / `schema` from the app's own `'use dom'` entry;
 *  3. the package's own demo schema, only on a miss.
 *
 * `schemas` is the milestone-6 device-pass fix. The entry could supply
 * exactly ONE schema by value, so an app with two canvases had one that could
 * not render on device: measured on the iPhone 16e, `NodeGraph/Perf200` →
 * `Control` reported `no graph schema registered as "node-graph-demo-control"`
 * and painted nothing, and design §13.2 mandates that control condition in
 * every measurement session.
 *
 * The id MUST match. A silent substitution would render the wrong nodes and
 * report nothing, which is strictly worse than the fallback saying what is
 * missing — so this is a `Map` lookup and never a "take the first one".
 */
export const useResolvedSchema = (
  schemaId: string,
  single: NodeGraphDomInnerProps['schema'],
  list: NodeGraphDomInnerProps['schemas'],
): AnySchema | undefined => {
  /**
   * The package's own demo schema, registered HERE or nowhere.
   *
   * A schema's `render` is a component, so it cannot be JSON and cannot cross
   * the bridge: the only way a canvas gets one is a module the DOM BUNDLE
   * imports, and a DOM bundle is rooted at `node-graph-dom.ts`. That is a real
   * constraint on every consumer — each app writes its own `'use dom'` entry
   * that imports its schema registration — but it left the package's own
   * `NodeGraph/NodeGraph` story with no canvas on device, because a story
   * cannot inject a module into a bundle rooted in this package.
   *
   * Exactly one id is special-cased, and only on a MISS, so a consumer who
   * registers their own schema is never shadowed.
   *
   * STATIC, and it was a dynamic import until it was measured. A second
   * dynamic import makes Metro emit a shared `__common` chunk, and
   * `expo export`'s html serializer then dies with
   * `Asset not found: _expo/static/js/web/__common-<hash>.js` — exiting 0 and
   * writing nothing, which `verify-dom-bundle.mjs` catches and CI would not.
   * The embed build showed the chunk this bought: `demoNodeBody-<hash>.js` at
   * 5.6 KB. Five kilobytes is not worth a broken export.
   */
  // SAFETY: the demo schema's N/E are a subset of the open NodeKindDefs/EdgeKindDefs this view erases to
  const demoSchema = useMemo(
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- deliberate type erasure at the id-keyed boundary
    () => (schemaId === demoGraphSchemaId ? (demoGraphSchema() as unknown as AnySchema) : undefined),
    [schemaId],
  );
  const supplied = useMemo(() => pickSupplied(schemaId, single, list), [single, list, schemaId]);
  // SAFETY: the registry stores erased schemas keyed by id; this restores the open view the canvas works in
  return useMemo(
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- deliberate type erasure at the id-keyed boundary
    () => (getGraphSchema(schemaId) as unknown as AnySchema | undefined) ?? supplied ?? demoSchema,
    [demoSchema, schemaId, supplied],
  );
};

const parseEnvelopeResult = (envelopeJson: string): EnvelopeResult => {
  try {
    return { value: parseKnobEnvelope(envelopeJson) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
};

export const useEnvelopeResult = (envelopeJson: string): EnvelopeResult =>
  useMemo(() => parseEnvelopeResult(envelopeJson), [envelopeJson]);

interface InboundDocumentInput {
  readonly documentJson: string;
  readonly rev: number;
  readonly schema: AnySchema | undefined;
  readonly dropUnknownKinds: boolean | undefined;
  readonly gate: ReturnType<typeof createRevEchoGate>;
  readonly emit: (event: GraphEventWire) => void;
}

/**
 * The inbound half of echo suppression. A document whose rev this canvas
 * emitted itself is its own commit coming back, and applying it would fight
 * the drag that produced it.
 */
export const useInboundDocument = ({
  documentJson,
  rev,
  schema,
  dropUnknownKinds,
  gate,
  emit,
}: InboundDocumentInput) => {
  const [document, setDocument] = useState<AnyDocument | null>(null);
  useEffect(() => {
    if (!schema || !gate.acceptInbound(rev)) {
      return;
    }
    const parsed = parseDocument<NodeKindDefs, EdgeKindDefs>(documentJson, schema, { dropUnknownKinds });
    if (parsed.ok) {
      // oxlint-disable-next-line react/set-state-in-effect -- the inbound document must pass the echo gate, which mutates; it cannot be derived during render
      setDocument(parsed.value);
      return;
    }
    // oxlint-disable-next-line react-doctor/no-pass-data-to-parent -- the `error` bridge event IS this effect's purpose; the host is another realm, not a parent
    emit({
      t: 'error',
      phase: 'render',
      message: `document rejected: ${parsed.error.map((problem) => problem.message).join('; ')}`,
    });
  }, [documentJson, dropUnknownKinds, emit, gate, rev, schema]);
  return [document, setDocument] as const;
};

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- receives whatever a catch or boundary was handed; narrowed right here
const stackOf = (error: unknown): string | undefined => (error instanceof Error ? error.stack : undefined);

/**
 * `window.onerror` and `unhandledrejection`, design 9.4 layer 5.
 *
 * The filter is the hard-won part: React Flow's own ResizeObserver trips its
 * loop notice on every layout pass, and treating that as fatal blanked the
 * canvas mid-drag in the gate.
 */
export const useRuntimeErrorReporting = (emit: (event: GraphEventWire) => void): void => {
  useEffect(() => {
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- receives whatever the error event carried; only `stackOf` reads it
    const report = (message: string, error: unknown) => {
      if (!isBenignCanvasError(message)) {
        emit({ t: 'error', phase: 'runtime', message, stack: stackOf(error) });
      }
    };
    const onError = (event: ErrorEvent) => {
      report(event.message, event.error);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason: unknown = event.reason;
      report(reason instanceof Error ? reason.message : String(reason), reason);
    };
    globalThis.addEventListener('error', onError);
    globalThis.addEventListener('unhandledrejection', onRejection);
    return () => {
      globalThis.removeEventListener('error', onError);
      globalThis.removeEventListener('unhandledrejection', onRejection);
    };
  }, [emit]);
};

/**
 * The one `createTamagui` already installed, not a new one.
 *
 * A fresh React root has no `TamaguiProvider` above it, and the config is not
 * JSON so it cannot cross the bridge — it has to come from a module the
 * consumer's DOM entry imports, the same constraint that makes schemas
 * register by id. `getConfig` THROWS when `createTamagui` has not run, and
 * `@tamagui/web`'s index does not re-export the `Maybe` variant, so the
 * try/catch is the supported way to ask.
 */
const readTamaguiConfig = (supplied: TamaguiInternalConfig | undefined): TamaguiInternalConfig | undefined => {
  if (supplied) {
    return supplied;
  }
  try {
    return getConfig();
  } catch {
    // Safe to continue: getConfig throws when createTamagui never ran, and
    // `describeRenderProblem` reports the missing config instead.
    return undefined;
  }
};

export const useTamaguiConfig = (supplied: TamaguiInternalConfig | undefined): TamaguiInternalConfig | undefined =>
  useMemo(() => readTamaguiConfig(supplied), [supplied]);

/**
 * The two ways this file can refuse to render, computed rather than thrown,
 * so the refusal is reportable instead of a blank rectangle.
 */
const describeRenderProblem = (
  config: TamaguiInternalConfig | undefined,
  envelope: EnvelopeResult,
  schema: AnySchema | undefined,
  schemaId: string,
): string | null => {
  if ('error' in envelope) {
    return envelope.error;
  }
  // Measured, not guessed: without this the first Tamagui component throws
  // `Missing theme.` from somewhere three components deep, and the reader has
  // no way to get from that to "the DOM entry never imported a config".
  if (!config) {
    return (
      "no Tamagui config inside the DOM bundle — the app's `'use dom'` entry " +
      'must import its own tamagui config module and pass it to ' +
      'NodeGraphDomShell as `config`, because a config is a live object and ' +
      'cannot cross the bridge.'
    );
  }
  // Still fetching the chunk that would supply it. Reporting now would draw
  // the fallback over a canvas that is about to work.
  if (!schema) {
    return (
      `no graph schema registered as ${JSON.stringify(schemaId)} — ` +
      'pass it to NodeGraphDomShell as `schema` or in `schemas`, or register it ' +
      'with `registerGraphSchema` in a module BOTH the native screen and the DOM ' +
      "entry import, because a node's `render` is a component and cannot cross " +
      'the bridge. An entry that renders more than one kind of canvas needs ' +
      '`schemas`: only the id crosses.'
    );
  }
  return null;
};

/** The render refusal, if any, reported once to the host as a `render` error. */
export const useRenderProblem = (
  config: TamaguiInternalConfig | undefined,
  envelope: EnvelopeResult,
  schema: AnySchema | undefined,
  schemaId: string,
  emit: (event: GraphEventWire) => void,
): boolean => {
  const problem = useMemo(
    () => describeRenderProblem(config, envelope, schema, schemaId),
    [config, envelope, schema, schemaId],
  );
  const hasProblem = problem !== null && problem !== '';
  useEffect(() => {
    if (problem !== null && problem !== '') {
      emit({ t: 'error', phase: 'render', message: problem });
    }
  }, [emit, problem]);
  return hasProblem;
};

/** The element whose rendered family is probed: a node title if one mounted, else the body. */
const faceProbeTarget = (): Element | null => {
  if (globalThis.document === undefined) {
    return null;
  }
  return globalThis.document.querySelector('[data-graph-node-title]') ?? globalThis.document.body;
};

/**
 * Design §6.3's control, run WHERE IT HAS TO RUN.
 *
 * The `FontProof` story runs the same probe, but a story renders on the
 * Hermes side and the canvas renders in a WebView — two font stacks, two
 * renderers, and only one of them is the thing AC-3 asks about. Measured on
 * the iPhone 16e: mounting `GraphFaces` in a native story throws
 * `View config getter callback for component 'style' must be a function`,
 * because a `<style>` element is not a React Native component. So on device
 * the probe can only run in here, and its result can only reach a reader
 * through the `ready` event.
 *
 * It probes a rendered node's TITLE rather than the canvas root: the root
 * inherits nothing from `GraphNode`'s resolved `$body` stack, and the title is
 * the element that stack exists for. The target is the package's own
 * `data-graph-node-title` attribute rather than a `.react-flow__` class,
 * which is both the house rule (`lint-conventions.mjs`'s GRAPH VARS COVERAGE)
 * and the right coupling: the probe should break when OUR node changes, not
 * when @xyflow renames an internal. If no node has mounted (the `Empty`
 * story), the body is honest — `conclusive: false` falls out of `probeFamily`
 * on its own when a measurement is worthless.
 */
const probeFaces = (): readonly FaceProbeWire[] => {
  const el = faceProbeTarget();
  if (!el) {
    return [];
  }
  const probe = probeRenderedFamily(el);
  return probe.stack ? [probe] : [];
};

/**
 * Which mechanism delivered each face, lifted out of `GraphFaces`.
 *
 * `GraphFaces` has always known this and has always reported it to a
 * callback; nothing on a device ever saw the answer, so "did the asset URL
 * work or did the base64 carry it" was unanswerable from a screenshot. It
 * rides the `ready` event now (MPO-211, design 6.3).
 */
export const useFaceDelivery = () => {
  const [faceDelivery, setFaceDelivery] = useState<readonly GraphFaceDeliveryWire[]>([]);
  return { faceDelivery, onFaceStatus: setFaceDelivery };
};

const facesSettled = (delivery: readonly GraphFaceDeliveryWire[]): boolean =>
  delivery.length > 0 && delivery.every((face) => face.source !== 'pending');

/**
 * The ready gate: the settle grace has run out, or the faces have all been
 * delivered and the canvas has painted a node. An EMPTY document satisfies
 * the node half immediately — zero mounted is the correct number there, and
 * waiting for the grace would make `NodeGraph/NodeGraph` -> `Empty` slow for
 * no information.
 */
const isSettled = (
  settleExpired: boolean,
  delivery: readonly GraphFaceDeliveryWire[],
  nodesInDocument: number,
  nodesMounted: number,
): boolean => settleExpired || (facesSettled(delivery) && (nodesInDocument === 0 || nodesMounted > 0));

/**
 * The wake-ups the ready gate waits on: a node mounting, and the settle grace
 * running out. Both are subscribed only until `ready` — a live subscription
 * would re-render this root on every cull and uncull, which is every frame of
 * a pan.
 */
const useReadyWakeUps = (isReady: boolean) => {
  const [censusTick, setCensusTick] = useState(0);
  const [settleExpired, setSettleExpired] = useState(false);

  useEffect(() => {
    if (isReady) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- typescript/consistent-return needs the explicit value
      return undefined;
    }
    return subscribeNodeCensus(() => {
      setCensusTick((tick) => tick + 1);
    });
  }, [isReady]);

  useEffect(() => {
    if (isReady) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- typescript/consistent-return needs the explicit value
      return undefined;
    }
    const timer = setTimeout(() => {
      setSettleExpired(true);
    }, settleGraceMs);
    return () => {
      clearTimeout(timer);
    };
  }, [isReady]);

  return { censusTick, settleExpired };
};

interface ReadyGateInput {
  readonly document: AnyDocument | null;
  readonly envelope: KnobEnvelope | null;
  readonly hasProblem: boolean;
  /** Whether `onlyRenderVisibleElements` is on; reported in the `ready` record. */
  readonly culling: boolean;
  readonly faceDelivery: readonly GraphFaceDeliveryWire[];
  readonly emit: (event: GraphEventWire) => void;
}

const buildReadyEvent = (
  { document, envelope, culling, faceDelivery }: ReadyGateInput & { document: AnyDocument; envelope: KnobEnvelope },
  nodesMounted: number,
): GraphEventWire => ({
  t: 'ready',
  diagnostics: {
    stage: stampBootStage('ready'),
    // Measured, not budgeted: this is the number the native watchdog's
    // 4000 ms was supposed to be set from and never was.
    bootMs: readBootElapsedMs(),
    renderer: 'react-flow-dom',
    /**
     * WHY THIS WAS EMPTY, and it is worth writing down because the panel
     * beside it was right the whole time.
     *
     * The comment here said `useGraphDiagnostics` would fill it in at task
     * 2.6. That reading was of the WEB path: on web the panel calls the
     * hook itself and the hook reads `xy.ts`. Inside the WebView the panel
     * is on the other side of the bridge and can only render what this
     * object carries, so the field stayed the literal empty string it was
     * seeded with — which is why `Diagnostics -> Live` printed nothing for
     * `xyflow:` on both platforms while `Diagnostics -> Main` printed
     * 12.11.5 from the same constant.
     *
     * `xy.ts` is the only file allowed to reach `@xyflow`, and it exports
     * the version as a plain string for exactly this. Reading it here is
     * one import, not an invention.
     */
    xyflowVersion,
    layoutRunner: 'none',
    faces: probeFaces(),
    faceDelivery,
    // The census, not the document. `onlyRenderVisibleElements` is on by
    // default, so a 12-node document paints ten bodies at the default
    // viewport and the two numbers are different facts.
    nodesMounted,
    nodesInDocument: document.nodes.length,
    culling,
    renderMode: 'detail',
    scheme: envelope.scheme,
    lastError: null,
  },
});

/**
 * Emits `ready` exactly once, when the canvas has actually painted.
 *
 * `ready` carries design 9.5's whole record, and two of its fields are not
 * knowable at the instant the document lands: React Flow has not measured
 * the pane yet, so with culling on NO node body has mounted, and
 * `GraphFaces` has not heard back from `document.fonts`. Emitting then
 * reported `nodesMounted: 0` and every face `pending` — numbers that read as
 * a broken canvas on a canvas that was about to paint correctly.
 *
 * So the gate waits for the canvas to actually paint, bounded by
 * `settleGraceMs` so a canvas that never mounts a node still reports rather
 * than hanging until the native watchdog fires.
 */
export const useReadyEmission = (input: ReadyGateInput): void => {
  const { document, envelope, hasProblem, culling, faceDelivery, emit } = input;
  const [isReady, setIsReady] = useState(false);
  const { censusTick, settleExpired } = useReadyWakeUps(isReady);
  const ready = useRef(false);

  useEffect(() => {
    if (ready.current || hasProblem || !document || !envelope) {
      return;
    }
    // `censusTick` is read so this effect re-runs when a node mounts; the count
    // itself is read imperatively, because the value is what matters and the
    // tick is only the wake-up.
    void censusTick;
    const nodesMounted = mountedNodeCount();
    if (!isSettled(settleExpired, faceDelivery, document.nodes.length, nodesMounted)) {
      return;
    }
    ready.current = true;
    // oxlint-disable-next-line react/set-state-in-effect, react-doctor/no-adjust-state-on-prop-change -- readiness depends on imperative reads (node census, fonts) only an effect can make
    setIsReady(true);
    // oxlint-disable-next-line react-doctor/no-pass-data-to-parent -- the `ready` bridge event IS this effect's purpose; the host is another realm, not a parent
    emit(buildReadyEvent({ document, envelope, culling, hasProblem, faceDelivery, emit }, nodesMounted));
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the tick is the deliberate wake-up when a node mounts (see above)
    censusTick,
    culling,
    document,
    emit,
    envelope,
    faceDelivery,
    hasProblem,
    settleExpired,
  ]);
};

interface CanvasCallbacksInput {
  readonly rev: number;
  readonly gate: ReturnType<typeof createRevEchoGate>;
  readonly emit: (event: GraphEventWire) => void;
  readonly setDocument: (document: AnyDocument) => void;
}

/** What the canvas reports back across the bridge: a committed edit, and a refused connection. */
export const useCanvasCallbacks = ({ rev, gate, emit, setDocument }: CanvasCallbacksInput) => {
  const onDocumentChange = useCallback(
    (next: AnyDocument, command: GraphCommand<NodeKindDefs, EdgeKindDefs>) => {
      setDocument(next);
      const proposed = rev + 1;
      gate.markEmitted(proposed);
      emit({ t: 'commit', rev: proposed, commandsJson: JSON.stringify([command]) });
    },
    [emit, gate, rev, setDocument],
  );

  const onConnectionRefused = useCallback(
    (verdict: ConnectionVerdict) => {
      if (verdict.ok) {
        return;
      }
      emit({ t: 'connectRefused', code: verdict.code, message: verdict.message });
    },
    [emit],
  );

  return { onDocumentChange, onConnectionRefused };
};
