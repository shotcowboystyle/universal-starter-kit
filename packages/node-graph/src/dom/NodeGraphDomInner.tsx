/**
 * The real tree, behind the dynamic import.
 *
 * Everything that can throw at module-eval time lives here rather than in the
 * entry, so a throw is a caught `{ t: "error", phase: "module" }` instead of a
 * blank WebView. That is the whole reason this file is separate from
 * `node-graph-dom.ts`.
 *
 * It renders exactly one code path: `KnobEnvelopeProvider` rebuilds the real
 * Preset / Surface / Intent stack out of the envelope the host serialized, and
 * `NodeGraphWeb` — the same component the web Storybook mounts — resolves its
 * own knobs from that rebuilt stack. There is no DOM-specific canvas. Design
 * 6.1's claim is that the rehydrated `ResolvedKnobs` deep-equals the host's,
 * and `envelope.test.tsx` is what holds it to that.
 *
 * A fresh React root has no `TamaguiProvider` above it, so this file supplies
 * the config. It takes it as a PROP from the app's `'use dom'` entry and falls
 * back to whatever `createTamagui` already installed: the config is not JSON
 * and cannot cross the bridge, so it has to come from a module the consumer's
 * DOM entry imports — the same constraint that makes schemas register by id,
 * and the one that had this canvas dying of `Missing theme.` on both platforms
 * until design §9.3 was amended to say who owns the entry.
 */

import { useMemo } from 'react';

import { KnobEnvelopeProvider } from '../knobs/KnobEnvelopeProvider';
import type { EdgeKindDefs, NodeKindDefs } from '../model/index';
import { NodeGraphWeb } from '../react-flow/NodeGraphWeb';
import { GraphFaces } from '../theme/GraphFaces';

import { readBootElapsedMs, stampBootStage } from './boot';
import {
  useCanvasCallbacks,
  useEnvelopeResult,
  useFaceDelivery,
  useGraphEmitter,
  useInboundDocument,
  useReadyEmission,
  useRenderProblem,
  useResolvedSchema,
  useRevEchoGate,
  useRuntimeErrorReporting,
  useTamaguiConfig,
} from './dom-inner-hooks';
import { GraphDomLayout } from './GraphDomLayout';
import type { NodeGraphDomInnerProps, NodeGraphDomOptions } from './node-graph-dom-shell';

// Module eval got here, which is the stage the fallback names when the failure
// is further in. `faces` is stamped by `GraphFaces` in task 2.5; until that
// lands, boot goes `script -> module -> provider -> flow -> ready` and the
// forward-only stamp makes the skip harmless.
stampBootStage('module');

const parseOptions = (json: string): NodeGraphDomOptions => {
  try {
    const parsed: unknown = JSON.parse(json);
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- this IS the I/O-boundary parse of the options blob
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    // SAFETY: a non-array object; every option is optional and read defensively by NodeGraphWeb
    return parsed as NodeGraphDomOptions;
  } catch {
    // Options are decoration around a canvas, never the canvas itself. A
    // malformed blob takes the defaults rather than the whole render.
    return {};
  }
};

/**
 * `flow` — React Flow mounted and is reachable. Stamped from the command
 * bridge's own mount effect, which is the first moment that is true; it used
 * to be stamped by the bridge itself when the bridge lived in this file.
 */
const stampFlowStage = (): void => {
  stampBootStage('flow');
};

export const NodeGraphDomInner = (props: NodeGraphDomInnerProps) => {
  const { commands, documentJson, envelopeJson, onEvent, optionsJson, rev, schemaId } = props;

  const emit = useGraphEmitter(onEvent);
  const gate = useRevEchoGate();

  const options = useMemo(() => parseOptions(optionsJson), [optionsJson]);

  const schema = useResolvedSchema(schemaId, props.schema, props.schemas);
  const envelope = useEnvelopeResult(envelopeJson);
  const [document, setDocument] = useInboundDocument({
    documentJson,
    rev,
    schema,
    dropUnknownKinds: options.dropUnknownKinds,
    gate,
    emit,
  });

  const { onDocumentChange, onConnectionRefused } = useCanvasCallbacks({ rev, gate, emit, setDocument });

  useRuntimeErrorReporting(emit);
  const config = useTamaguiConfig(props.config);
  const hasProblem = useRenderProblem(config, envelope, schema, schemaId, emit);
  const { faceDelivery, onFaceStatus } = useFaceDelivery();
  useReadyEmission({
    document,
    envelope: 'value' in envelope ? envelope.value : null,
    hasProblem,
    culling: options.onlyRenderVisibleElements !== false,
    faceDelivery,
    emit,
  });

  if (hasProblem || !('value' in envelope) || !schema || !document) {
    return null;
  }

  // Stamped in the render body, not an effect: child effects run BEFORE parent
  // effects, so `flow` would be stamped first and the forward-only rule would
  // then drop `provider` from the history the fallback reads. The write is
  // idempotent and touches no React state, so a double render costs nothing.
  stampBootStage('provider');

  return (
    <KnobEnvelopeProvider
      envelope={envelope.value}
      config={config}>
      {/*
        Design 6.3's faces, INSIDE the WebView, which is the only place they can
        do anything. Task 2.5 built the payload and mounted it only in the web
        `FontProof` story, so on device the canvas painted in whatever the
        WKWebView fell back to — the `$body` face was not reaching the one
        renderer the whole mechanism exists for. It is a `<style>` element and
        nothing else, so it costs no layout and cannot move a node.

        No `assetUris`: a `require()`d asset URL is the host's to supply and the
        canvas has no way to reach one across the bridge, so the base64 path
        carries every face here. That is the path the gate proved.
      */}
      {/*
        Without these four rules the canvas below is laid out correctly and
        painted nowhere: `NodeGraphWeb` sizes itself `height: 100%` against an
        auto-height `html > body > #root`, so React Flow's pane collapses and
        clips every node. Measured on the iPhone 16e and emulator-5592 — no
        error, no fallback, boot through to `ready`, and a white rectangle.
      */}
      <GraphDomLayout />
      <GraphFaces onStatus={onFaceStatus} />
      {/*
        MILESTONE 6. Everything that used to be a `children` of this canvas is
        now either a prop or a command, because native drops children by
        contract and every device-facing control in the story set was one.

        `commandSlot` is the shell's own ref, so `useDOMImperativeHandle`
        forwards straight into the same eleven commands the web canvas
        publishes through `graphRef`. `onGraphEvent` is the one channel. And
        `longPressLasso` is a boolean rather than a hook, because the gesture
        needs the pane element and the pane exists only in HERE.
      */}
      <NodeGraphWeb<NodeKindDefs, EdgeKindDefs>
        schema={schema}
        document={document}
        onDocumentChange={onDocumentChange}
        onConnectionRefused={onConnectionRefused}
        readOnly={options.readOnly}
        presetName={envelope.value.presetName}
        intent={envelope.value.intent}
        coarsePointer={options.coarsePointer}
        onlyRenderVisibleElements={options.onlyRenderVisibleElements}
        fitView={options.fitView}
        overviewZoom={options.overviewZoom}
        longPressLasso={options.longPressLasso}
        interactionMode={options.interactionMode}
        commandSlot={commands}
        onGraphEvent={emit}
        renderer="react-flow-dom"
        readBootMs={readBootElapsedMs}
        onCanvasMounted={stampFlowStage}
      />
    </KnobEnvelopeProvider>
  );
};
