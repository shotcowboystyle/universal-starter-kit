import { useCallback, useRef, useState } from 'react';
import type { DragEvent } from 'react';

/**
 * Drag-over highlight for a drop zone. A depth counter keeps the dragenter /
 * dragleave pairs fired by nested children from cancelling the highlight.
 */
export const useDragDepth = (enabled: boolean) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  const handleDragEnter = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      if (!enabled) {
        return;
      }
      dragDepthRef.current += 1;
      setIsDragOver(true);
    },
    [enabled],
  );

  const handleDragLeave = useCallback((e: DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  }, []);

  /** Clears the highlight once a drop lands. */
  const resetDrag = useCallback(() => {
    dragDepthRef.current = 0;
    setIsDragOver(false);
  }, []);

  return { isDragOver, setIsDragOver, handleDragEnter, handleDragLeave, resetDrag };
};
