import type { PerfReportWire } from '../dom/wire';

import type { FrameStats } from './frame-sampler';

const line = (stats: FrameStats): string =>
  `${stats.samples} frames · p95 ${stats.p95.toFixed(1)} ms · mean ${stats.mean.toFixed(1)} ms · ` +
  `worst ${stats.worst.toFixed(1)} ms · >33.3 ${stats.over33_3}`;

const summarizeDiscarded = (report: PerfReportWire): string => {
  const bracket = report.gesture ? ` · ${report.gesture.segments} gesture(s) marked` : '';
  return `DISCARDED (${report.reason}) — ${report.message ?? ''}${bracket}`;
};

const summarizeGesture = (gesture: NonNullable<PerfReportWire['gesture']>, stats: FrameStats): string => {
  const open = gesture.unclosed > 0 ? ' · 1 UNCLOSED, closed at Stop' : '';
  return (
    `GESTURE ${gesture.segments}× · ${line(gesture.stats)} · idle ${gesture.idleFrames}${open}\n` +
    `whole window · ${line(stats)} · didMove true`
  );
};

/**
 * The GESTURE cell when the run bracketed one, and only then.
 *
 * Design §13.2's cell is the frames a gesture produced. The m6 iOS number was
 * the whole Start-to-Stop window, six scripted pans and every idle frame
 * between them, and it shipped with that caveat attached because there was no
 * way to subtract them. A run with no marks still prints the whole window,
 * labeled as one, rather than pretending to be something it is not.
 */
export const summarize = (report: PerfReportWire | null): string => {
  if (!report) {
    return 'idle';
  }
  if (!report.ok) {
    return summarizeDiscarded(report);
  }
  const { stats, gesture } = report;
  if (!stats) {
    return 'reported, no stats';
  }
  return gesture
    ? summarizeGesture(gesture, stats)
    : `WHOLE WINDOW (no gesture marked) · ${line(stats)} · didMove true`;
};
