import { describe, expect, it } from 'vitest';

import { describeReading, hasMessage } from './layout-reading';
import type { LayoutReading } from './layout-reading';

const reading = (overrides: Partial<LayoutReading> = {}): LayoutReading => ({
  runner: 'worker-blob',
  ms: 6.04,
  nodeCount: 12,
  ...overrides,
});

describe(hasMessage, () => {
  it('treats undefined and the empty string as no message', () => {
    expect(hasMessage()).toBe(false);
    expect(hasMessage('')).toBe(false);
    expect(hasMessage('boom')).toBe(true);
  });
});

describe(describeReading, () => {
  it('reads as not run yet before any layoutResult, and falls back to the document count', () => {
    const parts = describeReading(null, 200, false, true);
    expect(parts.runnerTheme).toBeUndefined();
    expect(parts).toMatchObject({
      runner: 'runner not run yet',
      wrongRunnerNote: null,
      rejectionNote: null,
      engine: 'engine —',
      nodes: '200 nodes',
      pendingNote: null,
    });
  });

  it('reports a healthy worker run', () => {
    const parts = describeReading(reading(), 200, false, true);
    expect(parts.runner).toBe('runner worker-blob');
    expect(parts.engine).toBe('engine 6.0 ms');
    expect(parts.nodes).toBe('12 nodes');
    expect(parts.wrongRunnerNote).toBeNull();
    expect(parts.runnerTheme).toBeUndefined();
  });

  it('fails an inline run on a platform that has a Worker', () => {
    const parts = describeReading(reading({ runner: 'inline' }), 12, false, true);
    expect(parts.runnerTheme).toBe('red');
    expect(parts.wrongRunnerNote).toContain('FAILED');
  });

  it('accepts an inline run where there is no Worker', () => {
    const parts = describeReading(reading({ runner: 'inline' }), 12, false, false);
    expect(parts.runnerTheme).toBeUndefined();
    expect(parts.wrongRunnerNote).toBeNull();
  });

  it('names the engine rejection, and ignores an empty one', () => {
    expect(describeReading(reading({ error: 'cycle' }), 12, false, true).rejectionNote).toBe(
      'FAILED — the engine rejected: cycle',
    );
    expect(describeReading(reading({ error: '' }), 12, false, true).rejectionNote).toBeNull();
  });

  it('flags a pending layout', () => {
    expect(describeReading(null, 12, true, true).pendingNote).toBe('laying out…');
  });
});
