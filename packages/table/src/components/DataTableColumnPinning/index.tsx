import { PushPinIcon } from '@phosphor-icons/react';
import { MIN_PRESS_TARGET, pressTargetHitSlop, pressTargetStyle, useResolvedKnobs } from '@repo/theme';
import type { ColumnPinningState, Table as ReactTable } from '@tanstack/react-table';
import { useCallback, useMemo, useState } from 'react';
import { Text, View, isWeb, styled } from 'tamagui';

import { pinColumnInState } from '../../hooks/use-table-column-pinning';
import { t } from '../../shared/t';
import { iconSizeForToken } from '../../utils/chrome-icons';
import { useDataTableState } from '../DataTable/data-table-state-context';

// DG-LAY-04 / SP-FIXED: the pin glyph stays small (~22px incl. padding) but the
// press target is floored at 44×44 via hitSlop; negative margins keep header
// row height and column flow unchanged (same pattern as ColumnHeaderFilter).
const PIN_TRIGGER_VISUAL = 22;
const PIN_TRIGGER_OUTSET = Math.max(0, Math.ceil((MIN_PRESS_TARGET - PIN_TRIGGER_VISUAL) / 2));

type PinSide = 'left' | 'right';
type PinAction = PinSide | 'unpin' | 'none';

const EMPTY_PINNING: ColumnPinningState = { left: [], right: [] };

const pinSideOf = (pinning: ColumnPinningState, columnId: string): PinSide | undefined => {
  if ((pinning.left ?? []).includes(columnId)) {
    return 'left';
  }
  if ((pinning.right ?? []).includes(columnId)) {
    return 'right';
  }
  return undefined;
};

interface TogglePinResult {
  next: ColumnPinningState;
  /** Present when `onPinChange` should fire: its extra args (none = unpinned, else the side pinned to). */
  notify?: [] | [PinSide];
}

/**
 * Pure transition for `togglePin`: a pinned column unpins; an unpinned one
 * pins to `position` unless that side is at `maxPinnedColumns` (undefined =
 * no change at all). No position leaves the pinning as-is without notifying.
 */
const togglePinState = (
  current: ColumnPinningState,
  columnId: string,
  position: PinSide | undefined,
  maxPinnedColumns: number,
): TogglePinResult | undefined => {
  const pinnedSide = pinSideOf(current, columnId);
  if (pinnedSide) {
    return {
      next: { ...current, [pinnedSide]: (current[pinnedSide] ?? []).filter((id) => id !== columnId) },
      notify: [],
    };
  }
  if (!position) {
    return { next: { ...current } };
  }
  const sideIds = current[position] ?? [];
  if (sideIds.length >= maxPinnedColumns) {
    return undefined;
  }
  return { next: { ...current, [position]: [...sideIds, columnId] }, notify: [position] };
};

// Next action in the pin cycle (mirrors cyclePin) so the accessible name
// always announces what pressing will do. A disabled table keeps the
// button visible but inert (LC-40 keeps the "none" dim treatment).
const nextPinAction = (
  disabled: boolean,
  currentPosition: PinSide | undefined,
  firstPosition: PinSide,
  canPin: (position: PinSide) => boolean,
): PinAction => {
  const other = firstPosition === 'left' ? 'right' : 'left';
  if (disabled) {
    return 'none';
  }
  if (currentPosition === undefined) {
    if (canPin(firstPosition)) {
      return firstPosition;
    }
    return canPin(other) ? other : 'none';
  }
  return currentPosition === firstPosition && canPin(other) ? other : 'unpin';
};

const pinActionLabel = (next: PinAction, columnLabel: string): string => {
  if (next === 'unpin') {
    return t('Unpin {{column}} column', { column: columnLabel });
  }
  if (next === 'right') {
    return t('Pin {{column}} column right', { column: columnLabel });
  }
  return t('Pin {{column}} column left', { column: columnLabel });
};

interface DataTableColumnPinningProps<TData> {
  table?: ReactTable<TData>;
  onPinChange?: (columnId: string, position?: 'left' | 'right') => void;
  maxPinnedColumns?: number;
  allowPinning?: boolean;
  /** Table-level disabled state (UX-011): pin buttons stay visible but inert. */
  disabled?: boolean;
}

const StickyColumn = styled(View, {
  name: 'DataTableStickyColumnFrame',
  backgroundColor: '$background',
  zIndex: 1,
  variants: {
    // Pin buckets are named left/right (TanStack state) but anchor to the
    // reading start/end so RTL mirrors (RTL backlog B3).
    position: {
      left: {
        insetInlineStart: 0,
      },
      right: {
        insetInlineEnd: 0,
        ...(isWeb
          ? { borderInlineStartWidth: 1, borderInlineEndWidth: 0 }
          : { borderStartWidth: 1, borderEndWidth: 0 }),
      },
    },
  } as const,
});

const PinnedIndicator = styled(View, {
  name: 'DataTablePinnedIndicatorFrame',
  position: 'absolute',
  top: 0,
  bottom: 0,
  width: 3,
  backgroundColor: '$accentBackground',
  variants: {
    position: {
      left: {
        insetInlineStart: 0,
      },
      right: {
        insetInlineEnd: 0,
      },
    },
  } as const,
});

export type StickyColumnProps = React.ComponentProps<typeof StickyColumn>;
export type PinnedIndicatorProps = React.ComponentProps<typeof PinnedIndicator>;

// Axiom 6 HONEST STATE: a pinned column is an active signal — it keeps full
// strength; the idle affordance rests dimmed. An inert trigger (LC-40: table
// disabled / both sides maxed) keeps its dim in every state — feedback would
// promise an action it won't take.
const pinTriggerOpacity = (inert: boolean, pinned: boolean) =>
  inert
    ? { opacity: 0.4, hoverStyle: { opacity: 0.4 }, pressStyle: { opacity: 0.4 } }
    : { opacity: pinned ? 1 : 0.7, hoverStyle: { opacity: 1 }, pressStyle: { opacity: 0.9 } };

const PinButtonView = ({
  inert,
  currentPosition,
  label,
  iconPx,
  knobProps,
  onCycle,
}: {
  inert: boolean;
  currentPosition: PinSide | undefined;
  label: string;
  iconPx: number;
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
  onCycle: () => void;
}) => {
  const pinned = currentPosition !== undefined;
  return (
    // LC-54 amendment (2026-08-13): the grown press target NEVER paints —
    // hover/press fills on this box spread across the full 44px floor and
    // bled into the neighboring header band via the negative outsets.
    // Floor-wide feedback is subtree opacity; the painted hover chrome
    // rides the glyph-scale ring inside (ColumnHeaderFilter anatomy).
    <View
      cursor={inert ? 'default' : 'pointer'}
      {...pressTargetStyle()}
      alignItems="center"
      justifyContent="center"
      marginVertical={-PIN_TRIGGER_OUTSET}
      marginHorizontal={-PIN_TRIGGER_OUTSET}
      hitSlop={pressTargetHitSlop(PIN_TRIGGER_VISUAL)}
      {...pinTriggerOpacity(inert, pinned)}
      onPress={(e) => {
        e?.stopPropagation?.();
        if (!inert) {
          onCycle();
        }
      }}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View renders on native too, where role is the only button semantic
      role="button"
      aria-label={label}
      aria-disabled={inert || undefined}>
      <View
        padding="$1"
        borderRadius="$2"
        flexDirection="row"
        alignItems="center"
        justifyContent="center"
        gap={knobProps.gap.gap}
        {...(inert ? undefined : { hoverStyle: { backgroundColor: '$color4' } })}>
        <PushPinIcon
          size={iconPx}
          color={pinned ? 'var(--accentColor)' : 'var(--color10)'}
          weight={pinned ? 'fill' : 'regular'}
        />
        {currentPosition ? (
          <Text
            {...knobProps.label}
            fontWeight="400"
            color="$color10">
            {currentPosition === 'left' ? 'L' : 'R'}
          </Text>
        ) : null}
      </View>
    </View>
  );
};

export const DataTableColumnPinning = <TData,>(props: DataTableColumnPinningProps<TData>) => {
  // Try to consume from DataTableStateContext (compound component pattern)
  const ctx = useDataTableState();

  // Resolve values: explicit props override context values
  // SAFETY: the context table is the same DataTable instance whose rows are TData; the context stores it untyped
  const table = props.table ?? (ctx?.table as ReactTable<TData> | undefined);

  if (!table) {
    throw new Error(
      'DataTableColumnPinning requires a `table` prop or must be used inside a DataTable compound component.',
    );
  }

  const { onPinChange, maxPinnedColumns = 3, allowPinning = true, disabled = false } = props;

  const { knobProps } = useResolvedKnobs();
  const iconPx = iconSizeForToken(knobProps.sizeToken);

  // Get fresh table state on each render
  const pinnedColumns = table.getState().columnPinning ?? EMPTY_PINNING;

  const togglePin = useCallback(
    (columnId: string, position?: PinSide) => {
      const result = togglePinState(
        table.getState().columnPinning ?? EMPTY_PINNING,
        columnId,
        position,
        maxPinnedColumns,
      );
      if (!result) {
        return;
      }
      if (result.notify) {
        onPinChange?.(columnId, ...result.notify);
      }
      // Update table state
      table.setColumnPinning(result.next);
    },
    [maxPinnedColumns, onPinChange, table],
  );

  const isPinned = useCallback(
    (columnId: string) =>
      (pinnedColumns.left ?? []).includes(columnId) || (pinnedColumns.right ?? []).includes(columnId),
    [pinnedColumns],
  );

  const getPinPosition = useCallback(
    (columnId: string): PinSide | undefined => pinSideOf(pinnedColumns, columnId),
    [pinnedColumns],
  );

  const canPin = useCallback(
    (position: 'left' | 'right') =>
      position === 'left'
        ? (pinnedColumns.left ?? []).length < maxPinnedColumns
        : (pinnedColumns.right ?? []).length < maxPinnedColumns,
    [pinnedColumns, maxPinnedColumns],
  );

  /**
   * Single-control cycle: unpinned → pinned first side → pinned other side →
   * unpinned. Skips a side at its max; both sides maxed = no-op.
   */
  const cyclePin = useCallback(
    (columnId: string, firstPosition: 'left' | 'right' = 'left') => {
      const currentPinning = table.getState().columnPinning ?? EMPTY_PINNING;
      const left = currentPinning.left ?? [];
      const right = currentPinning.right ?? [];
      const current = pinSideOf(currentPinning, columnId);
      const other = firstPosition === 'left' ? ('right' as const) : ('left' as const);

      const set = (next?: 'left' | 'right') => {
        const newPinned = {
          left: left.filter((id) => id !== columnId),
          right: right.filter((id) => id !== columnId),
        };
        if (next) {
          newPinned[next] = [...newPinned[next], columnId];
        }
        table.setColumnPinning(newPinned);
        onPinChange?.(columnId, next);
      };

      if (current === undefined) {
        if (canPin(firstPosition)) {
          set(firstPosition);
          return;
        }
        if (canPin(other)) {
          set(other);
          return;
        }
        return;
      }
      if (current === firstPosition && canPin(other)) {
        set(other);
        return;
      }
      set(undefined);
    },
    [table, onPinChange, canPin],
  );

  const PinButton = useCallback(
    ({ columnId, position }: { columnId: string; position?: 'left' | 'right' }) => {
      if (!allowPinning) {
        return null;
      }

      const firstPosition = position ?? 'left';
      const currentPosition = getPinPosition(columnId);
      const next = nextPinAction(disabled, currentPosition, firstPosition, canPin);

      // DG-A11Y-06 / Axiom 12: names are differentiated per column and use the
      // human column label (string header) when available, not the raw id.
      const header = table.getColumn(columnId)?.columnDef.header;
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- TanStack's header is a string | render-function union; typeof is its discriminant
      const columnLabel = typeof header === 'string' ? header : columnId;

      return (
        <PinButtonView
          inert={next === 'none'}
          currentPosition={currentPosition}
          label={pinActionLabel(next, columnLabel)}
          iconPx={iconPx}
          knobProps={knobProps}
          onCycle={() => {
            cyclePin(columnId, firstPosition);
          }}
        />
      );
    },
    [allowPinning, disabled, getPinPosition, canPin, cyclePin, table, iconPx, knobProps],
  );

  const pinnedLeftColumns = useMemo(() => {
    const leftIds = new Set(pinnedColumns.left);
    return table.getAllColumns().filter((column) => leftIds.has(column.id));
  }, [table, pinnedColumns.left]);

  const pinnedRightColumns = useMemo(() => {
    const rightIds = new Set(pinnedColumns.right);
    return table.getAllColumns().filter((column) => rightIds.has(column.id));
  }, [table, pinnedColumns.right]);

  const scrollableColumns = useMemo(() => {
    const pinnedIds = new Set([...(pinnedColumns.left ?? []), ...(pinnedColumns.right ?? [])]);
    return table.getAllColumns().filter((column) => !pinnedIds.has(column.id));
  }, [table, pinnedColumns]);

  // Pinned cells are R-NONE/SF-TRANSPARENT like every other cell — they carry
  // only the sticky occlusion fill and their own seam border, so they take the
  // radius-only fragment (D-03); a border-bearing one ringed each pinned cell.
  const ThemedStickyColumn = useCallback(
    (stickyProps: React.ComponentProps<typeof StickyColumn>) => (
      <StickyColumn
        {...knobProps.containerRadius}
        {...stickyProps}
      />
    ),
    [knobProps.containerRadius],
  );

  return {
    pinnedColumns,
    pinnedLeftColumns,
    pinnedRightColumns,
    scrollableColumns,
    togglePin,
    isPinned,
    getPinPosition,
    canPin,
    PinButton,
    StickyColumn: ThemedStickyColumn,
    PinnedIndicator,
  };
};

export const useColumnPinning = <TData,>(
  table: ReactTable<TData>,
  options?: {
    maxPinnedColumns?: number;
    allowPinning?: boolean;
    initialPinnedColumns?: {
      left?: string[];
      right?: string[];
    };
  },
) => {
  const [pinnedState, setPinnedState] = useState({
    left: options?.initialPinnedColumns?.left ?? [],
    right: options?.initialPinnedColumns?.right ?? [],
  });

  const pinColumn = useCallback(
    (columnId: string, position: 'left' | 'right') => {
      setPinnedState((prev) => {
        const newState = pinColumnInState(prev, columnId, position);
        table.setColumnPinning(newState);
        return newState;
      });
    },
    [table],
  );

  const unpinColumn = useCallback(
    (columnId: string) => {
      setPinnedState((prev) => {
        const newState = {
          left: prev.left.filter((id) => id !== columnId),
          right: prev.right.filter((id) => id !== columnId),
        };
        table.setColumnPinning(newState);
        return newState;
      });
    },
    [table],
  );

  const resetPinning = useCallback(() => {
    const emptyState = { left: [], right: [] };
    setPinnedState(emptyState);
    table.setColumnPinning(emptyState);
  }, [table]);

  return {
    pinnedState,
    pinColumn,
    unpinColumn,
    resetPinning,
  };
};
