import { describe, expect, it } from 'vitest';

import type { PerfReportWire } from '../dom/wire';

import type { FrameStats } from './frame-sampler';
import { summarize } from './perf-summary';

const stats = (samples: number): FrameStats => ({
  samples,
  mean: 16.67,
  p50: 16.6,
  p95: 20.04,
  worst: 41.1,
  over16_7: 3,
  over33_3: 1,
  fps: 60,
});

const report = (overrides: Partial<PerfReportWire>): PerfReportWire => ({
  ok: true,
  label: 'run',
  nodeCount: 200,
  culling: true,
  layoutRunner: 'inline',
  didMove: true,
  durationMs: 1000,
  stats: stats(60),
  gesture: null,
  reportJson: '',
  ...overrides,
});

describe(summarize, () => {
  it('reads idle before any report', () => {
    expect(summarize(null)).toBe('idle');
  });

  it('names the reason a run was discarded', () => {
    expect(summarize(report({ ok: false, reason: 'empty', message: 'no frames' }))).toBe(
      'DISCARDED (empty) — no frames',
    );
  });

  it('counts the marked gestures on a discarded run', () => {
    const gesture = { segments: 2, unclosed: 0, idleFrames: 4, stats: stats(10) };
    expect(summarize(report({ ok: false, reason: 'didMove', gesture }))).toBe(
      'DISCARDED (didMove) —  · 2 gesture(s) marked',
    );
  });

  it('says so when a passing run carries no stats', () => {
    expect(summarize(report({ stats: null }))).toBe('reported, no stats');
  });

  it('labels an unbracketed run as the whole window', () => {
    expect(summarize(report({}))).toBe(
      'WHOLE WINDOW (no gesture marked) · 60 frames · p95 20.0 ms · mean 16.7 ms · worst 41.1 ms · >33.3 1 · didMove true',
    );
  });

  it('leads with the gesture cell and flags an unclosed bracket', () => {
    const gesture = { segments: 3, unclosed: 1, idleFrames: 7, stats: stats(24) };
    const text = summarize(report({ gesture }));
    expect(text).toContain('GESTURE 3× · 24 frames');
    expect(text).toContain('idle 7 · 1 UNCLOSED, closed at Stop');
    expect(text).toContain('\nwhole window · 60 frames');
  });

  it('omits the unclosed flag when every bracket closed', () => {
    const gesture = { segments: 1, unclosed: 0, idleFrames: 0, stats: stats(24) };
    expect(summarize(report({ gesture }))).not.toContain('UNCLOSED');
  });
});
