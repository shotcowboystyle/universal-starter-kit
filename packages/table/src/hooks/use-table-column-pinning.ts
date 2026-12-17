import type { ColumnPinningState } from '@tanstack/react-table';
import { useCallback, useState } from 'react';

export interface UseTableColumnPinningOptions {
  initialPinning?: ColumnPinningState;
}

export interface UseTableColumnPinningReturn {
  columnPinning: ColumnPinningState;
  setColumnPinning: React.Dispatch<React.SetStateAction<ColumnPinningState>>;
  pinColumn: (columnId: string, position: 'left' | 'right') => void;
  unpinColumn: (columnId: string) => void;
}

/** Move `columnId` to `position`, removing it from the other side first. */
export const pinColumnInState = (
  prev: ColumnPinningState,
  columnId: string,
  position: 'left' | 'right',
): { left: string[]; right: string[] } => {
  const left = (prev.left ?? []).filter((id) => id !== columnId);
  const right = (prev.right ?? []).filter((id) => id !== columnId);
  return position === 'left' ? { left: [...left, columnId], right } : { left, right: [...right, columnId] };
};

export const useTableColumnPinning = ({
  initialPinning = { left: [], right: [] },
}: UseTableColumnPinningOptions = {}): UseTableColumnPinningReturn => {
  const [columnPinning, setColumnPinning] = useState<ColumnPinningState>(initialPinning);

  const pinColumn = useCallback((columnId: string, position: 'left' | 'right') => {
    setColumnPinning((prev) => pinColumnInState(prev, columnId, position));
  }, []);

  const unpinColumn = useCallback((columnId: string) => {
    setColumnPinning((prev) => ({
      left: (prev.left ?? []).filter((id) => id !== columnId),
      right: (prev.right ?? []).filter((id) => id !== columnId),
    }));
  }, []);

  return {
    columnPinning,
    setColumnPinning,
    pinColumn,
    unpinColumn,
  };
};
