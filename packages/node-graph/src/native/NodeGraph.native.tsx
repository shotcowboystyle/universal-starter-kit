/**
 * The native host: the WebView, the watchdog, and the fallback.
 *
 * Design 9.4 layer 4. A DOM component that never comes up is, by default, a
 * blank rectangle — the parse error that caused it happened before any error
 * boundary existed, and there is no console on a phone to find it in. So this
 * file starts a timer at mount and, if no `{ t: "ready" }` arrives inside
 * `readyTimeoutMs`, draws `GraphFallback` naming the last boot stage the
 * WebView managed to stamp.
 *
 * The retry is a REMOUNT under a new key, not a reload: the boot record is a
 * global inside the WebView, and a new key gives boot a fresh one rather than
 * a second attempt reading the first one's stages.
 *
 * The host owns `rev`. Every commit the canvas emits proposes `rev + 1`; this
 * file applies the commands, stamps the new rev and hands the document back.
 * The canvas's own echo gate then refuses the document it caused, so a drag
 * does not fight itself. `wire.ts` holds the gate and the reasoning.
 *
 * WHAT IT NO LONGER OWNS (design §9.3, MPO-211): the `'use dom'` entry. It used
 * to render the package's own, and the package's own can never see a consumer's
 * Tamagui config or schema — both are live objects, so both can only arrive
 * from a module the DOM BUNDLE imports, and a DOM bundle is rooted at the file
 * carrying the directive. Measured on the iPhone 16e simulator and on
 * emulator-5592: `render: Missing theme.`, identically on both platforms,
 * because `getConfig()` threw inside the WebView. So the entry is a PROP now,
 * and a host given none draws `GraphFallback` naming that rather than booting a
 * WebView that is guaranteed to fail four seconds later.
 */

import { createElement, useCallback, useMemo } from 'react';
import type { Ref } from 'react';

import type { NodeGraphDomOptions, NodeGraphDomProps } from '../dom/node-graph-dom-shell';
import type { KnobEnvelope } from '../knobs/envelope';
import type { NodeGraphHandle } from '../react-flow/graph-handle';

import { getNodeGraphDomEntry } from './dom-entry-registry';
import type { NodeGraphDomEntry } from './dom-entry-registry';
import { decodeOrReport, dispatchGraphEvent, useGraphEventCallbacks } from './graph-event-dispatch';
import type { GraphEventCallbacks } from './graph-event-dispatch';
import { GraphFallback } from './GraphFallback.native';
import { useEntryRef, useNativeBoot } from './use-native-boot';

/**
 * The watchdog budget. Design 9.4 said 4000; this is the measured replacement.
 *
 * 4000 was never measured — the design's own words were that "a cold WKWebView
 * start with a first-run font fetch is comfortably under it". On emulator-5590,
 * rebooted fresh, it was not: the watchdog fired, the fallback blamed a parse
 * error, and Retry rendered the canvas immediately. Nothing had failed. A
 * watchdog cannot tell a dead canvas from a slow one, so the only safe budget
 * is one set from a real cold start with headroom over it.
 *
 * Two things go into the number now:
 *
 *  - the cold WebView start itself, which the canvas MEASURES and reports as
 *    `bootMs` in design 9.5's panel, so this constant can be re-set from a
 *    device instead of from a guess;
 *  - `graphReadySettleMs` (1800), which the canvas deliberately waits before
 *    stamping `ready` so its own diagnostics are filled in rather than
 *    reporting `nodesMounted: 0` and every face `pending`.
 *
 * This MUST stay comfortably above their sum. A watchdog that undercut the
 * settle grace would declare a healthy canvas dead while it was filling in its
 * own panel, which is a worse version of exactly the bug this replaces.
 */
export const readyTimeoutMs = 12_000;

export interface NodeGraphNativeProps extends GraphEventCallbacks {
  readonly documentJson: string;
  readonly rev: number;
  readonly envelope: KnobEnvelope;
  readonly schemaId: string;
  readonly options?: NodeGraphDomOptions;
  /**
   * The imperative handle, forwarded to the DOM component. It is the ONLY way a
   * native sibling can drive this canvas, so it is a prop and not an internal
   * ref — which is what it was, and which is why nothing on a device could ever
   * press Tidy.
   */
  readonly graphRef?: Ref<NodeGraphHandle>;
  /** Overridable so a test can make the watchdog fire without waiting four seconds. */
  readonly readyTimeoutMs?: number;
  /**
   * D1 is unruled. The gate that passed used Expo's OWN DOM WebView, and
   * `@expo/dom-webview` is what this repo carries — `react-native-webview` is in
   * no package.json here. So the default is `useExpoDOMWebView: true`, which is
   * exactly what was proven, and a consumer who adds `react-native-webview` can
   * override the whole `dom` prop.
   */
  readonly dom?: NonNullable<NodeGraphDomProps['dom']>;
  /**
   * The app's `'use dom'` entry. Design §9.3: it imports the app's tamagui
   * config and its schema registration and renders `NodeGraphDomShell`, and
   * nothing inside this package can stand in for it.
   *
   * Falls back to `getNodeGraphDomEntry()` so a story that lives in this
   * package — which cannot import an app's config — still gets a canvas once
   * the app has registered one.
   */
  readonly domEntry?: NodeGraphDomEntry;
}

const defaultDomProps = { matchContents: false, useExpoDOMWebView: true } as const;

const NoEntryFallback = () => (
  <GraphFallback
    message={
      'no DOM entry supplied — pass `domEntry`, or call `setNodeGraphDomEntry` ' +
      "with a module whose first statement is 'use dom' and which imports the " +
      "app's tamagui config and schema registration."
    }
    reason="no-dom-entry"
    stage={null}
    started={false}
  />
);

export const NodeGraphNative = (props: NodeGraphNativeProps) => {
  const { documentJson, envelope, options, rev, schemaId } = props;
  const timeout = props.readyTimeoutMs ?? readyTimeoutMs;

  const boot = useNativeBoot(timeout);
  const handleRetry = boot.retry;
  const { attempt, failure, restarting, setStarted, eventState } = boot;
  const entryRef = useEntryRef(props.graphRef, attempt);
  const callbacks = useGraphEventCallbacks(props);

  const onEvent = useCallback(
    async (eventJson: string) => {
      setStarted(true);
      const event = decodeOrReport(eventJson, callbacks.onError);
      if (!event) {
        return;
      }
      // Before the dispatch, and before any typed callback: a consumer reading the
      // raw channel should see an event even when a handler below throws.
      callbacks.onGraphEvent?.(event);
      dispatchGraphEvent(event, callbacks, eventState);
    },
    [callbacks, eventState, setStarted],
  );

  const envelopeJson = useMemo(() => JSON.stringify(envelope), [envelope]);
  const optionsJson = useMemo(() => JSON.stringify(options ?? {}), [options]);
  const domProps = useMemo(() => ({ ...defaultDomProps, ...props.dom }), [props.dom]);
  const entry = props.domEntry ?? getNodeGraphDomEntry();

  /**
   * No entry is not a timeout and must not read like one. Reported before a
   * WebView is even created, because there is nothing to wait for: the canvas
   * would come up, fail to find a config, and say so four seconds later.
   */
  if (!entry) {
    return <NoEntryFallback />;
  }

  if (failure) {
    return (
      <GraphFallback
        message={failure.message}
        onRetry={handleRetry}
        reason={failure.reason}
        stage={boot.stage}
        started={boot.started}
        // Only the timeout waited. A reported `module` or `render` failure came
        // back when it came back, and printing a budget beside it would read as
        // if the budget were the cause.
        waitedMs={failure.reason === 'no-ready' ? timeout : undefined}
      />
    );
  }

  // The one commit with no WebView. See `restarting`: a new `key` alone did not
  // recover emulator-5590, because the old WebView was still tearing down.
  if (restarting) {
    return null;
  }

  // `createElement`, not JSX: `entry` is a value chosen at runtime and JSX on a
  // lowercase-bound component reads as an intrinsic element.
  return createElement(entry, {
    key: attempt,
    dom: domProps,
    documentJson,
    envelopeJson,
    onEvent,
    optionsJson,
    // This component's own, one per attempt. Never `props.graphRef`: see
    // `useEntryRef` — a ref object the entry writes into is a ref object
    // only the entry may own, and the consumer reaches the same commands
    // through the forwarder `useImperativeHandle` publishes.
    ref: entryRef,
    rev,
    schemaId,
  });
};
