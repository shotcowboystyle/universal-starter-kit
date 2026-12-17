/** What the last `{ t: "layoutResult" }` said. */
export interface LayoutReading {
  readonly runner: string;
  readonly ms: number;
  readonly nodeCount: number;
  /** Set when the engine REJECTED — see the `layoutResult` note in `wire.ts`. */
  readonly error?: string;
}

/** The readout rows of the AutoLayout story, as plain strings so the page is only layout. */
export interface ReadoutParts {
  readonly runner: string;
  readonly runnerTheme: 'red' | undefined;
  readonly wrongRunnerNote: string | null;
  readonly rejectionNote: string | null;
  readonly engine: string;
  readonly nodes: string;
  readonly pendingNote: string | null;
}

export const hasMessage = (text?: string): text is string => text !== undefined && text !== '';

/**
 * `inline` where a `Worker` exists is a failed measurement, not a slow one.
 * `hasWorker` is read on the HOST side, which is the right side: the claim
 * design §13.2 makes is about the platform the canvas runs on.
 */
export const describeReading = (
  reading: LayoutReading | null,
  count: number,
  pending: boolean,
  hasWorker: boolean,
): ReadoutParts => {
  const wrongRunner = reading?.runner === 'inline' && hasWorker;
  return {
    runner: `runner ${reading?.runner ?? 'not run yet'}`,
    runnerTheme: wrongRunner ? 'red' : undefined,
    wrongRunnerNote: wrongRunner ? 'FAILED — this platform has Worker, so `inline` is not a valid measurement' : null,
    rejectionNote: hasMessage(reading?.error) ? `FAILED — the engine rejected: ${reading.error}` : null,
    engine: reading === null ? 'engine —' : `engine ${reading.ms.toFixed(1)} ms`,
    nodes: `${reading?.nodeCount ?? count} nodes`,
    pendingNote: pending ? 'laying out…' : null,
  };
};
