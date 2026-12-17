/**
 * The boot / watchdog / retry state machine of the native host, as one hook.
 *
 * Every piece of state here is per-attempt: a Retry is a brand new WebView, so
 * everything the last one reported is stale.
 */

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Ref } from 'react';

import { resetGraphError } from '../diagnostics/last-error';
import type { BootStage } from '../dom/boot';
import type { NodeGraphDomHandle } from '../dom/node-graph-dom-shell';
import type { NodeGraphHandle } from '../react-flow/graph-handle';

import type { GraphEventState, NativeFailure } from './graph-event-dispatch';

export const useNativeBoot = (timeout: number) => {
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  /**
   * The canvas PAINTED. Milestone 6, and the fix for a watchdog that fired on a
   * working canvas.
   *
   * `ready` is deliberately late: the canvas waits `graphReadySettleMs` (1800)
   * so the diagnostics it carries are filled in rather than reporting
   * `nodesMounted: 0` and every face `pending`. That is right for the panel and
   * wrong for a liveness check. Measured on emulator-5592: the 12 s budget
   * fired on a canvas that was already on screen, and on emulator-5590 Retry
   * did not recover it. The watchdog was timing the clock that is allowed to be
   * slow.
   *
   * So the budget is now measured against `paint`, the frame after React Flow's
   * first render. The budget itself is UNCHANGED — 12000 was set from a real
   * cold start and nothing about that measurement has been re-taken — but it is
   * now spent on the question it was always meant to answer: are there pixels.
   */
  const [painted, setPainted] = useState(false);
  /**
   * A retry that re-CREATES the WebView, in two phases.
   *
   * Bumping `attempt` gave the entry a new `key`, which is a remount of the
   * React element — and on emulator-5590 that was not enough to recover: the
   * old WebView was still being torn down as the new one mounted. Rendering
   * nothing for one commit forces the unmount to complete before the next
   * `createElement` runs, so the second attempt gets a genuinely new WebView
   * with a fresh boot record rather than a second pass over the first one's.
   */
  const [restarting, setRestarting] = useState(false);
  /**
   * Whether ANY event has crossed the bridge on this attempt.
   *
   * The host only learns a boot STAGE from `ready`, so a failure before that
   * leaves `stage` null — which the fallback used to render as "it never
   * started". Measured on the simulator: the canvas reported a render error,
   * so it had plainly started, and the message sent the reader hunting a parse
   * error that did not exist.
   */
  const [started, setStarted] = useState(false);
  /**
   * The last thing the canvas said, whatever its phase.
   *
   * A `runtime` error is deliberately NOT fatal — replacing a working canvas
   * because one handler threw would be the worse failure — but when the
   * WATCHDOG then fires, this is the only description of what went wrong that
   * exists on this side of the bridge, and it was being thrown away. Measured
   * on the iPhone 16e simulator: the fallback read "it started and reported a
   * problem" while holding the problem's text and printing none of it.
   */
  const lastReport = useRef<string | null>(null);
  const [stage, setStage] = useState<BootStage | null>(null);
  const [failure, setFailure] = useState<NativeFailure | null>(null);

  // A new attempt is a new WebView, so everything the last one reported is
  // stale. Resetting here rather than in the retry handler keeps the two in
  // step even if a consumer remounts us for its own reasons.
  /* oxlint-disable react/set-state-in-effect, react-doctor/no-chain-state-updates -- a per-attempt reset keyed on `attempt` by design (see comment above) */
  useEffect(() => {
    setReady(false);
    setPainted(false);
    setStage(null);
    setStarted(false);
    setFailure(null);
    lastReport.current = null;
    // A new attempt must not be judged on the previous one's failure; the
    // diagnostics panel reads this slot on the Hermes side.
    resetGraphError();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `attempt` is the trigger: a new attempt is what makes the reset stale-proof
  }, [attempt]);
  /* oxlint-enable react/set-state-in-effect, react-doctor/no-chain-state-updates */

  /**
   * The watchdog. It stops on the FIRST of paint or ready, which in practice is
   * always paint — `ready` cannot arrive before the canvas has painted, and it
   * is held back another 1800 ms after that on purpose.
   *
   * `ready` stays in the condition anyway rather than being replaced by it: a
   * canvas that somehow reported ready without a paint marker is alive, and a
   * watchdog that killed it on a missing marker would be a new way to fail.
   */
  useEffect(() => {
    if (ready || painted || restarting) {
      return;
    }
    const timer = setTimeout(() => {
      setFailure({ reason: 'no-ready', message: lastReport.current ?? undefined });
    }, timeout);
    // oxlint-disable-next-line typescript/consistent-return -- an effect returns a cleanup only when it armed a timer
    return () => {
      clearTimeout(timer);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `attempt` re-arms the watchdog for each new WebView
  }, [attempt, painted, ready, restarting, timeout]);

  /**
   * Phase two of the retry: one commit with no WebView, then a new one.
   *
   * `setRestarting(false)` in an effect rather than in the click handler is the
   * whole mechanism — the render between them is the one that unmounts.
   */
  useEffect(() => {
    if (!restarting) {
      return;
    }
    // oxlint-disable-next-line react/set-state-in-effect -- the render between the two phases is the mechanism (see above)
    setRestarting(false);
  }, [restarting]);

  const retry = useCallback(() => {
    setRestarting(true);
    setAttempt((value) => value + 1);
  }, []);

  /** What a decoded bridge event is allowed to move. Every member is stable. */
  const eventState = useMemo<GraphEventState>(() => ({ setReady, setPainted, setStage, setFailure, lastReport }), []);

  return { attempt, started, setStarted, stage, failure, restarting, retry, eventState };
};

/**
 * THE DOM ENTRY GETS A REF THIS COMPONENT OWNS, AND NEVER THE CONSUMER'S.
 *
 * `expo/dom`'s `RawWebView` installs its imperative proxy in the RENDER body,
 * guarded by `ref.current == null`, and nothing nulls it afterwards — React
 * does not manage a ref a component assigns to itself. Hand it the same ref
 * object twice and the second WebView never publishes a proxy: the first
 * one's is still sitting there, the guard is false, and every command goes on
 * forwarding into a WebView that has been torn down. Nothing throws. The
 * canvas paints and pans. The buttons stop working.
 *
 * That is one bug behind two of the m6 device findings. `Tidy` never answered
 * on either Android emulator — and BOTH had come up through the watchdog +
 * Retry path, which is `attempt + 1`, a keyed remount, while iOS never did.
 * `Perf200`'s culling toggle was a `key` on `<NodeGraph>`, so culling-off was
 * only reachable through a remount, and its `perfStart` / `perfStop` both went
 * to the dead proxy — leaving the readout on `sampling…` forever.
 *
 * Nulling the shared ref is NOT the fix: React renders the new subtree before
 * it runs the old one's cleanups, so a null on unmount lands after the new
 * instance has already skipped its install, and wipes the proxy that was
 * about to work. The fix is to stop sharing. A fresh object per `attempt`, so
 * a Retry-recreated WebView always sees `null` and installs; and the
 * consumer's `graphRef` is published through a stable forwarder below — the
 * same shape `NodeGraphWeb` uses for `commandSlot`, for the same reason.
 */
export const useEntryRef = (graphRef: Ref<NodeGraphHandle> | undefined, attempt: number) => {
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- `attempt` is the whole point: a FRESH ref object per attempt (see above)
  const entryRef = useMemo<{ current: NodeGraphDomHandle | null }>(() => ({ current: null }), [attempt]);
  // Read through a ref so the forwarder can be built ONCE. A forwarder rebuilt
  // per attempt would hand a sibling toolbar a new object mid-session.
  const liveRef = useRef(entryRef);
  liveRef.current = entryRef;

  /**
   * The consumer's handle: stable, and null-safe by construction.
   *
   * Written out rather than looped over `graphCommandNames`, for the reason the
   * shell writes its thirteen out — annotating the literal `NodeGraphHandle` is
   * what makes a command added to the interface and forgotten here a BUILD
   * error rather than a button that silently does nothing on a phone.
   */
  const handle = useMemo<NodeGraphHandle>(
    () => ({
      fitView: () => liveRef.current.current?.fitView(),
      relayout: () => liveRef.current.current?.relayout(),
      zoomTo: (zoom) => liveRef.current.current?.zoomTo(zoom),
      centerOn: (nodeId) => liveRef.current.current?.centerOn(nodeId),
      setSelection: (ids) => liveRef.current.current?.setSelection(ids),
      exportViewport: () => liveRef.current.current?.exportViewport(),
      undo: () => liveRef.current.current?.undo(),
      redo: () => liveRef.current.current?.redo(),
      perfStart: (label) => liveRef.current.current?.perfStart(label),
      perfStop: (label) => liveRef.current.current?.perfStop(label),
      perfMark: (label) => liveRef.current.current?.perfMark(label),
      setViewport: (x, y, zoom) => liveRef.current.current?.setViewport(x, y, zoom),
      synthPinch: (scale, steps) => liveRef.current.current?.synthPinch(scale, steps),
    }),
    [],
  );
  useImperativeHandle(graphRef, () => handle, [handle]);
  return entryRef;
};
