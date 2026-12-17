import { getStroke } from 'perfect-freehand';

import { decodeBase64, encodeBase64 } from './base64';

export type Point = [number, number, number];
export type Stroke = Point[];

export const signatureDataPrefix = 'data:application/json;base64,';

// Minimum distance between points - lower = more points = better speed capture
export const minPointDistance = 1;

// Base stroke size at reference dimensions - scales with canvas
const baseStrokeSize = 8;
const referenceWidth = 500;
const referenceHeight = 200;

// Base options - size is set dynamically based on canvas dimensions for scaling
const strokeOptionsBase = {
  // Moderate pressure effect (fast=thin, slow=thick)
  thinning: 0.65,
  smoothing: 0.2,
  // No streamline = preserve point spacing for pressure
  streamline: 0,
  easing: (progress: number) => progress,
  start: { taper: 0, cap: true },
  end: { taper: 0, cap: true },
};

const rescaleStroke = (
  stroke: Stroke,
  width: number,
  height: number,
  project: (value: number, size: number) => number,
): Stroke => {
  if (width <= 0 || height <= 0) {
    return stroke;
  }
  return stroke.map(([x, y, p]): Point => [project(x, width), project(y, height), p]);
};

// Normalize stroke to 0-1 range for resolution-independent storage
export const normalizeStroke = (stroke: Stroke, width: number, height: number): Stroke =>
  rescaleStroke(stroke, width, height, (value, size) => value / size);

// Denormalize stroke from 0-1 to canvas dimensions
const denormalizeStroke = (stroke: Stroke, width: number, height: number): Stroke =>
  rescaleStroke(stroke, width, height, (value, size) => value * size);

// Stroke size scaled to canvas - maintains consistent visual thickness across screen sizes
const getScaledStrokeSize = (width: number, height: number): number => {
  const scale = Math.sqrt((width * height) / (referenceWidth * referenceHeight));
  return Math.max(4, Math.round(baseStrokeSize * scale));
};

// Calculate distance between two points
export const pointDistance = (p1: Point, p2: Point): number => Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);

// Check if stroke has real stylus pressure (vs mouse/touch default 0.5)
const hasRealPressure = (points: Stroke): boolean =>
  points.some((p) => p[2] !== undefined && p[2] !== 0.5 && p[2] > 0 && p[2] < 1);

// Fixed thresholds (px) - consistent mapping regardless of stroke
// Points closer than this = slow = thick
const slowDistance = 4;
// Points farther than this = fast = thin
const fastDistance = 25;

// Infer pressure from point spacing: close = slow = thick, far = fast = thin
const pressureFromSpacing = (points: Stroke): Stroke => {
  if (points.length < 2) {
    return points;
  }
  if (hasRealPressure(points)) {
    return points;
  }

  // Fixed thresholds: d < SLOW = thick, d > FAST = thin, linear between (narrower range)
  return points.map((p, i): Point => {
    // The first point borrows the first segment's spacing (length >= 2 here).
    const d = i === 0 ? pointDistance(points[1], points[0]) : pointDistance(p, points[i - 1]);
    const speed = Math.max(0, Math.min(1, (d - slowDistance) / (fastDistance - slowDistance)));
    // 0.35 (fast) to 0.7 (slow) - subtler variation
    const pressure = 0.7 - speed * 0.35;
    return [p[0], p[1], Math.max(0.3, Math.min(0.8, pressure))];
  });
};

// Get stroke options with size scaled to canvas dimensions
const getStrokeOptions = (_points: Stroke, strokeSize: number) => ({
  ...strokeOptionsBase,
  size: strokeSize,
  simulatePressure: false,
});

const getSvgPathFromStroke = (stroke: number[][]): string => {
  if (stroke.length === 0) {
    return '';
  }

  const d: (string | number)[] = ['M', ...stroke[0], 'Q'];
  for (const [i, [x0, y0]] of stroke.entries()) {
    const [x1, y1] = stroke[(i + 1) % stroke.length];
    d.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }

  d.push('Z');
  return d.join(' ');
};

/** Strokes decoded from a stored value; `normalized` is false for the legacy pixel-space format. */
interface DecodedSignature {
  strokes: Stroke[];
  normalized: boolean;
}

/** Strokes of a decoded JSON payload: the legacy bare array, or `{ v: 2, s }`; undefined for anything else. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const strokesOfPayload = (payload: JsonValue): DecodedSignature | undefined => {
  if (Array.isArray(payload)) {
    // SAFETY: the legacy (v1) format stored a bare Stroke[] array in canvas pixels; malformed entries are caught by the caller.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
    return { strokes: payload as Stroke[], normalized: false };
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- boundary parser for the untyped JSON payload decoded from the stored value
  if (typeof payload !== 'object' || payload === null || !('v' in payload) || !('s' in payload)) {
    return undefined;
  }
  if (payload.v !== 2 || !Array.isArray(payload.s)) {
    return undefined;
  }
  // SAFETY: v2 payloads ({ v: 2, s }) are only written by encodeSignature, which serializes normalized Stroke[] under `s`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
  return { strokes: payload.s as Stroke[], normalized: true };
};

/** Decode a stored signature data URL; undefined when absent or malformed. */
const decodeSignature = (value: string): DecodedSignature | undefined => {
  if (!value.startsWith(signatureDataPrefix)) {
    return undefined;
  }
  try {
    // oxlint-disable-next-line typescript/no-unsafe-assignment -- JSON.parse boundary: strokesOfPayload validates the shape structurally
    const payload: JsonValue = JSON.parse(decodeBase64(value.slice(signatureDataPrefix.length)));
    return strokesOfPayload(payload);
  } catch {
    // Safe to continue: a malformed stored value renders as an empty pad
    return undefined;
  }
};

/** Normalized strokes of a v2 value; [] for empty, malformed or legacy values. */
export const getV2Strokes = (value: string): Stroke[] => {
  const decoded = decodeSignature(value);
  return decoded?.normalized === true ? decoded.strokes : [];
};

/** Parse signature value (base64 JSON) into normalized strokes. Returns [] if invalid. */
export const parseSignatureValue = (value: string): Stroke[] => {
  const decoded = decodeSignature(value);
  if (decoded === undefined) {
    return [];
  }
  if (decoded.normalized) {
    return decoded.strokes;
  }
  try {
    const legacy = decoded.strokes;
    const allX = legacy.flatMap((s) => s.map((p) => p[0]));
    const allY = legacy.flatMap((s) => s.map((p) => p[1]));
    const maxX = Math.max(...allX, 1);
    const maxY = Math.max(...allY, 1);
    return legacy.map((stroke) => stroke.map(([x, y, p]): Point => [x / maxX, y / maxY, p]));
  } catch {
    // Safe to continue: malformed legacy strokes render as an empty signature
    return [];
  }
};

/** The filled SVG path of one stroke (pressure inferred from spacing when the device gave none). */
export const strokeToPath = (stroke: Stroke, strokeSize: number): string => {
  const pointsWithPressure = pressureFromSpacing(stroke);
  const outlinePoints = getStroke(pointsWithPressure, getStrokeOptions(pointsWithPressure, strokeSize));
  return getSvgPathFromStroke(outlinePoints);
};

/** The stored value for `strokes` (a v2 data URL), or '' when nothing is drawn. */
export const encodeSignature = (strokes: Stroke[]): string => {
  if (strokes.length === 0) {
    return '';
  }
  return `${signatureDataPrefix}${encodeBase64(JSON.stringify({ v: 2, s: strokes }))}`;
};

/** Paths for the committed (normalized) strokes plus the in-progress pixel-space one, on a `width` x `height` canvas. */
export const renderPadPaths = (
  strokes: Stroke[],
  currentStroke: Stroke | null,
  width: number,
  height: number,
): string[] => {
  const strokeSize = getScaledStrokeSize(width, height);
  const completed = strokes.map((stroke) => strokeToPath(denormalizeStroke(stroke, width, height), strokeSize));
  const current = currentStroke ? strokeToPath(currentStroke, strokeSize) : '';
  return current === '' ? completed : [...completed, current];
};
