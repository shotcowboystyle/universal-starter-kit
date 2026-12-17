import type { PointerEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GestureResponderEvent } from 'react-native';
import { isWeb } from 'tamagui';

import { encodeSignature, getV2Strokes, minPointDistance, normalizeStroke, pointDistance } from './signature-strokes';
import type { Point, Stroke } from './signature-strokes';

export type DrawEvent = GestureResponderEvent | PointerEvent<SVGSVGElement>;

// The pad wires pointer handlers on web and responder handlers on native
// (see padSvgProps), so the platform alone tells which event shape arrived.
const isWebPointerEvent = (_event: DrawEvent): _event is PointerEvent<SVGSVGElement> => isWeb;

const isPrimaryDrawPointer = (event: DrawEvent): boolean => {
  if (!isWebPointerEvent(event)) {
    return true;
  }
  if (!event.isPrimary) {
    return false;
  }
  if (event.pointerType === 'mouse' && event.button !== 0) {
    return false;
  }
  return true;
};

const getPoint = (event: DrawEvent): Point => {
  if (isWebPointerEvent(event)) {
    const rect = event.currentTarget.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top, event.pressure ?? 0.5];
  }
  const { nativeEvent } = event;
  return [nativeEvent.locationX, nativeEvent.locationY, 0.5];
};

/** The stroke after `point`, or `previous` when the pointer barely moved. */
const extendStroke = (base: Stroke | null, previous: Stroke | null, point: Point): Stroke | null => {
  if (!base) {
    return [point];
  }
  const lastPoint = base.at(-1);
  if (lastPoint !== undefined && pointDistance(point, lastPoint) < minPointDistance) {
    return previous ?? base;
  }
  return [...base, point];
};

export interface PadSize {
  width: number;
  height: number;
}

interface SignatureStrokesInput {
  value: string;
  onValueChange: (value: string) => void;
  canDraw: boolean;
  /** The measured canvas; strokes are stored normalized against it. */
  dimensions: PadSize;
}

/** Committed + in-progress strokes of the pad, and the pointer/responder handlers that edit them. */
export const useSignatureStrokes = ({ value, onValueChange, canDraw, dimensions }: SignatureStrokesInput) => {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [currentStroke, setCurrentStroke] = useState<Stroke | null>(null);
  const isDrawing = useRef(false);
  const strokesRef = useRef<Stroke[]>([]);
  const currentStrokeRef = useRef<Stroke | null>(null);

  const setCommittedStrokes = useCallback((next: Stroke[]) => {
    strokesRef.current = next;
    setStrokes(next);
  }, []);

  // Restore strokes from v2 normalized format
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- local strokes (mirrored in strokesRef for the pointer handlers) must reset when the stored value changes; deriving them from `value` would drop ink when the parent does not feed onChange back
    setCommittedStrokes(getV2Strokes(value));
  }, [value, setCommittedStrokes]);

  const handleStart = useCallback(
    (event: DrawEvent) => {
      if (!canDraw || !isPrimaryDrawPointer(event)) {
        return;
      }
      isDrawing.current = true;
      const point = getPoint(event);
      currentStrokeRef.current = [point];
      setCurrentStroke([point]);

      if (isWebPointerEvent(event)) {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
    },
    [canDraw],
  );

  const handleMove = useCallback(
    (event: DrawEvent) => {
      if (!isDrawing.current || !canDraw) {
        return;
      }
      const point = getPoint(event);
      setCurrentStroke((prev) => {
        const next = extendStroke(prev ?? currentStrokeRef.current, prev, point);
        // A skipped (too-close) point leaves the ref as it was.
        if (next !== prev && next !== currentStrokeRef.current) {
          currentStrokeRef.current = next;
        }
        return next;
      });
    },
    [canDraw],
  );

  const handleEnd = useCallback(() => {
    if (!isDrawing.current) {
      return;
    }
    isDrawing.current = false;
    const stroke = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setCurrentStroke(null);
    if (stroke && stroke.length > 0 && dimensions.width > 0 && dimensions.height > 0) {
      const newStrokes = [...strokesRef.current, normalizeStroke(stroke, dimensions.width, dimensions.height)];
      setCommittedStrokes(newStrokes);
      onValueChange(encodeSignature(newStrokes));
    }
  }, [dimensions, onValueChange, setCommittedStrokes]);

  const handleClear = useCallback(() => {
    isDrawing.current = false;
    currentStrokeRef.current = null;
    setCurrentStroke(null);
    setCommittedStrokes([]);
    onValueChange('');
  }, [onValueChange, setCommittedStrokes]);

  const hasInkToClear = useCallback(() => strokesRef.current.length > 0 || Boolean(currentStrokeRef.current), []);

  return { strokes, currentStroke, handleStart, handleMove, handleEnd, handleClear, hasInkToClear };
};
