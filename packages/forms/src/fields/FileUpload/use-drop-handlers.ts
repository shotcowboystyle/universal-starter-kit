import { useCallback, useRef } from 'react';
import type { DragEvent } from 'react';

import { useDragDepth } from '../../shared/use-drag-depth';
import { useKeyActivation } from '../../shared/use-key-activation';

interface ZoneEvent {
  target: EventTarget | null;
  currentTarget: EventTarget | null;
}

/**
 * DROPZONE-FULL-TARGET: the whole dropzone surface opens the file chooser.
 * Interactive children (Choose File button, per-file remove buttons, links)
 * handle their own press and are excluded here so remove never opens the chooser.
 * Only wired on web (see `zoneInteractionProps`), so the targets are DOM nodes.
 */
const isInteractiveChild = ({ target, currentTarget }: ZoneEvent): boolean => {
  if (!(target instanceof Element) || currentTarget == null) {
    return false;
  }
  const interactive = target.closest('button, a, input, select, textarea, [role="button"]');
  return interactive !== null && interactive !== currentTarget;
};

interface DropHandlersInput<TData> {
  dragDrop: boolean;
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  handleFileSelect: (files: FileList, onValueChange?: (nextValue: TData) => void, rawFileList?: FileList) => void;
}

/** Drag/drop depth, the hidden file input, and the zone's press/keyboard activation. */
export const useDropHandlers = <TData>({
  dragDrop,
  disabled,
  readOnly,
  handleFileSelect,
}: DropHandlersInput<TData>) => {
  const { isDragOver, setIsDragOver, handleDragEnter, handleDragLeave, resetDrag } = useDragDepth(dragDrop);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openFileDialog = useCallback(() => {
    if (disabled || readOnly) {
      return;
    }
    fileInputRef.current?.click();
  }, [disabled, readOnly]);

  const handleDragOver = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      if (dragDrop) {
        setIsDragOver(true);
      }
    },
    [dragDrop, setIsDragOver],
  );

  const handleDrop = useCallback(
    (e: DragEvent, onValueChange?: (nextValue: TData) => void) => {
      e.preventDefault();
      resetDrag();
      if (dragDrop && e.dataTransfer.files != null) {
        handleFileSelect(e.dataTransfer.files, onValueChange, e.dataTransfer.files);
      }
    },
    [dragDrop, handleFileSelect, resetDrag],
  );

  const handleZoneClick = useCallback(
    (e: ZoneEvent) => {
      if (isInteractiveChild(e)) {
        return;
      }
      openFileDialog();
    },
    [openFileDialog],
  );

  const handleZoneKeyDown = useKeyActivation(openFileDialog);

  return {
    isDragOver,
    handleDragEnter,
    handleDragLeave,
    fileInputRef,
    openFileDialog,
    handleDragOver,
    handleDrop,
    handleZoneClick,
    handleZoneKeyDown,
  };
};
