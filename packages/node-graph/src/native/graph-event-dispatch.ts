/**
 * One handler per wire event tag, so the protocol is a table and not a
 * thirteen-way switch. TypeScript checks the table is exhaustive over
 * `GraphEventWire['t']`: a tag added to the wire and forgotten here is a build
 * error.
 */

import { useMemo } from 'react';

import { recordGraphError } from '../diagnostics/last-error';
import type { BootStage } from '../dom/boot';
import { decodeGraphEvent } from '../dom/wire';
import type { GraphDiagnosticsWire, GraphEventWire, PerfReportWire } from '../dom/wire';
import type { NodeId, Viewport } from '../model/index';

import type { GraphFallbackReason } from './GraphFallback.native';

export interface GraphEventCallbacks {
  /** Commands the canvas proposes, already JSON. The host applies and re-stamps `rev`. */
  readonly onCommit?: (rev: number, commandsJson: string) => void;
  readonly onSelection?: (ids: readonly NodeId[]) => void;
  readonly onViewport?: (viewport: Viewport) => void;
  readonly onNodeActivate?: (id: NodeId) => void;
  readonly onConnectionRefused?: (code: string, message: string) => void;
  readonly onHaptic?: (kind: 'selection' | 'impact' | 'warning') => void;
  readonly onReady?: (diagnostics: GraphDiagnosticsWire) => void;
  readonly onError?: (event: Extract<GraphEventWire, { t: 'error' }>) => void;
  /**
   * The canvas painted. Milestone 6: this, and not `ready`, is what the
   * watchdog is measured against — see the effect below.
   */
  readonly onPaint?: (bootMs: number | null) => void;
  readonly onLayoutResult?: (result: {
    runner: string;
    ms: number;
    nodeCount: number;
    /** Present when the engine REJECTED. `runner` is `none` and `ms` is 0 there. */
    error?: string;
  }) => void;
  readonly onPerfReport?: (report: PerfReportWire) => void;
  readonly onLasso?: (event: Extract<GraphEventWire, { t: 'lasso' }>) => void;
  /**
   * EVERY decoded event, before the typed callbacks fire. One name that means
   * the same thing on both platforms, so one story file can serve both.
   */
  readonly onGraphEvent?: (event: GraphEventWire) => void;
}

export interface NativeFailure {
  readonly reason: GraphFallbackReason;
  readonly message?: string;
}

/** The host state a decoded event can move. */
export interface GraphEventState {
  readonly setReady: (ready: boolean) => void;
  readonly setPainted: (painted: boolean) => void;
  readonly setStage: (stage: BootStage | null) => void;
  readonly setFailure: (failure: NativeFailure) => void;
  /** The last thing the canvas said, whatever its phase. */
  readonly lastReport: { current: string | null };
}

type EventOf<K extends GraphEventWire['t']> = Extract<GraphEventWire, { t: K }>;

type Handlers = {
  readonly [K in GraphEventWire['t']]: (
    event: EventOf<K>,
    callbacks: GraphEventCallbacks,
    state: GraphEventState,
  ) => void;
};

const handlers: Handlers = {
  ready: (event, callbacks, state) => {
    state.setReady(true);
    state.setStage(event.diagnostics.stage);
    callbacks.onReady?.(event.diagnostics);
  },
  commit: (event, callbacks) => {
    callbacks.onCommit?.(event.rev, event.commandsJson);
  },
  selection: (event, callbacks) => {
    callbacks.onSelection?.(event.ids);
  },
  viewport: (event, callbacks) => {
    callbacks.onViewport?.(event.viewport);
  },
  nodeActivate: (event, callbacks) => {
    callbacks.onNodeActivate?.(event.id);
  },
  connectRefused: (event, callbacks) => {
    callbacks.onConnectionRefused?.(event.code, event.message);
  },
  haptic: (event, callbacks) => {
    callbacks.onHaptic?.(event.kind);
  },
  metrics: () => {
    // Carried for the diagnostics panel's own subscription; the host has nothing to do with it.
  },
  paint: (event, callbacks, state) => {
    state.setPainted(true);
    callbacks.onPaint?.(event.bootMs);
  },
  layoutResult: (event, callbacks) => {
    callbacks.onLayoutResult?.({
      runner: event.runner,
      ms: event.ms,
      nodeCount: event.nodeCount,
      error: event.error,
    });
  },
  perfReport: (event, callbacks) => {
    callbacks.onPerfReport?.(event.report);
  },
  lasso: (event, callbacks) => {
    callbacks.onLasso?.(event);
    // A lasso that armed is the moment design §7.3 L3 asks for a buzz,
    // and the shell is the only thing that can produce one. The hint
    // rides the event; acting on it is still the consumer's call.
    if (event.haptic) {
      callbacks.onHaptic?.(event.haptic);
    }
  },
  error: (event, callbacks, state) => {
    state.lastReport.current = `${event.phase}: ${event.message}`;
    // The canvas and this host are different JS realms, so the panel of
    // design 9.5 — which reads a global — can never see what the WebView
    // recorded. Copying it across is what makes `NodeGraph/Diagnostics`
    // able to report a DOM-side failure at all.
    recordGraphError({ phase: event.phase, message: event.message, stack: event.stack });
    // `module` and `render` are fatal to the canvas; `runtime` is not,
    // and replacing a working canvas with a fallback because one handler
    // threw would be the worse failure.
    if (event.phase !== 'runtime') {
      state.setFailure({ reason: event.phase === 'boot' ? 'no-ready' : event.phase, message: event.message });
    }
    callbacks.onError?.(event);
  },
};

export const dispatchGraphEvent = (
  event: GraphEventWire,
  callbacks: GraphEventCallbacks,
  state: GraphEventState,
): void => {
  // SAFETY: `handlers[event.t]` accepts exactly the variant its key names, and `event` is that variant.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- correlated-union indexing, which TypeScript cannot express
  const handle = handlers[event.t] as (
    event: GraphEventWire,
    callbacks: GraphEventCallbacks,
    state: GraphEventState,
  ) => void;
  handle(event, callbacks, state);
};

/**
 * Decodes one bridge message, or reports why it could not.
 *
 * A tag this build does not know means the DOM bundle and this host are out of
 * step. That is worth surfacing, not swallowing.
 */
export const decodeOrReport = (eventJson: string, onError: GraphEventCallbacks['onError']): GraphEventWire | null => {
  try {
    return decodeGraphEvent(eventJson);
  } catch (error) {
    onError?.({
      t: 'error',
      phase: 'runtime',
      message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
};

/** The callbacks of `props`, with an identity that only changes when one of them does. */
export const useGraphEventCallbacks = (props: GraphEventCallbacks): GraphEventCallbacks => {
  const {
    onCommit,
    onConnectionRefused,
    onError,
    onGraphEvent,
    onHaptic,
    onLasso,
    onLayoutResult,
    onNodeActivate,
    onPaint,
    onPerfReport,
    onReady,
    onSelection,
    onViewport,
  } = props;
  return useMemo(
    () => ({
      onCommit,
      onConnectionRefused,
      onError,
      onGraphEvent,
      onHaptic,
      onLasso,
      onLayoutResult,
      onNodeActivate,
      onPaint,
      onPerfReport,
      onReady,
      onSelection,
      onViewport,
    }),
    [
      onCommit,
      onConnectionRefused,
      onError,
      onGraphEvent,
      onHaptic,
      onLasso,
      onLayoutResult,
      onNodeActivate,
      onPaint,
      onPerfReport,
      onReady,
      onSelection,
      onViewport,
    ],
  );
};
