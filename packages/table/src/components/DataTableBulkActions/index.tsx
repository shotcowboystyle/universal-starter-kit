import { DotsThreeIcon } from '@phosphor-icons/react';
import { Button, zIndex } from '@repo/forms';
import { useAccentOnSurface, useResolvedKnobs } from '@repo/theme';
import { ConfirmDialog, DropdownMenu } from '@repo/ui';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View, XStack, isWeb, useMedia } from 'tamagui';

import type { BulkAction } from '../../types';
import { iconSizeForToken } from '../../utils/chrome-icons';
import { withInterp } from '../../utils/with-interp';
import { useDataTableState } from '../DataTable/data-table-state-context';

export type { BulkAction } from '../../types';

const noop = (): void => undefined;

export interface DataTableBulkActionsProps<T = unknown> {
  selectedItems?: T[];
  onClearSelection?: () => void;
  actions: BulkAction<T>[];
  maxVisibleActions?: number;
  showSelectionCount?: boolean;
  selectionKey?: keyof T;
  /** Sticky edge for the selection bar (house `bulkBarPlacement`). Default top. */
  placement?: 'top' | 'bottom';
}

// Bulk Actions Overflow Menu

interface BulkActionsOverflowMenuProps<T = unknown> {
  actions: BulkAction<T>[];
  onExecuteAction: (action: BulkAction<T>) => void;
  isExecuting: string | null;
}

const BulkActionsOverflowMenu = <T,>({ actions, onExecuteAction, isExecuting }: BulkActionsOverflowMenuProps<T>) => {
  const { knobProps } = useResolvedKnobs();
  const iconPx = iconSizeForToken(knobProps.sizeToken);
  return (
    <DropdownMenu
      items={actions.map((action) => ({
        key: action.id,
        label: isExecuting === action.id ? '...' : action.label,
        icon: action.icon,
        disabled: action.disabled ?? isExecuting === action.id,
        // DG-ST-03: menu rows explain inline; a running action is explained
        // as busy rather than dangling bare-disabled.
        disabledReason: action.disabledReason ?? (isExecuting === action.id ? 'Running...' : undefined),
        destructive: action.variant === 'destructive',
        onSelect: () => {
          onExecuteAction(action);
        },
      }))}>
      <Button
        size={knobProps.sizeToken}
        icon={<DotsThreeIcon size={iconPx} />}
        aria-label="More bulk actions"
        {...knobProps.borderRadius}
      />
    </DropdownMenu>
  );
};

type BulkCtx<T> = ReturnType<typeof useDataTableState<T>>;

/** Explicit props override the DataTable context; the table's row selection model is the fallback. */
const useBulkSelection = <T,>(props: DataTableBulkActionsProps<T>) => {
  // Try to consume from DataTableStateContext (compound component pattern)
  const ctx = useDataTableState<T>();
  const selectedItems = props.selectedItems ?? (ctx ? ctx.table.getSelectedRowModel().rows.map((r) => r.original) : []);
  const onClearSelection =
    props.onClearSelection ??
    (ctx
      ? () => {
          ctx.table.resetRowSelection();
        }
      : noop);
  return { ctx, selectedItems, onClearSelection };
};

/**
 * DG-TBL-03 scope switch: with page scope, once the visible page is fully
 * selected offer expanding the selection to every matching (filtered) row.
 * The count always reflects the true selection size across pages.
 * Whether all matching rows are selected is asked of the table directly
 * (getIsAllRowsSelected = all FILTERED rows) — comparing selectedItems.length
 * to matchingCount lies when a stale selection outside the current filter
 * inflates the count.
 *
 * D-15: selection derives from the CORE row model, so it survives filter
 * changes and can include rows the current filter hides. The count stays
 * honest to both the model and the view by annotating the hidden remainder
 * ("N selected (+M filtered out)") instead of silently counting invisible
 * rows or pruning the user's selection. Only computable in context mode —
 * an explicit selectedItems prop carries no filter relationship.
 */
const selectionScope = <T,>(ctx: BulkCtx<T>, selectedCount: number, explicitSelection: boolean) => {
  if (!ctx) {
    return { matchingCount: 0, showSelectAllMatching: false, filteredOutCount: 0 };
  }
  const matchingCount = ctx.table.getFilteredRowModel().rows.length;
  const scopeOffersExpansion = (ctx.selectAllScope ?? 'page') === 'page' && matchingCount > 0;
  return {
    matchingCount,
    showSelectAllMatching:
      scopeOffersExpansion && ctx.table.getIsAllPageRowsSelected() && !ctx.table.getIsAllRowsSelected(),
    filteredOutCount: explicitSelection ? 0 : selectedCount - ctx.table.getFilteredSelectedRowModel().rows.length,
  };
};

/** Runs bulk actions, gating the confirm-required ones behind the confirm dialog state. */
const useBulkActionRunner = <T,>(selectedItems: T[], onClearSelection: () => void) => {
  const [confirmAction, setConfirmAction] = useState<BulkAction<T> | null>(null);
  const [isExecuting, setIsExecuting] = useState<string | null>(null);

  const executeAction = async (action: BulkAction<T>) => {
    setIsExecuting(action.id);
    try {
      await action.onExecute(selectedItems, onClearSelection);
    } catch (error) {
      // Safe to continue: the failure is logged and the busy state still clears below.
      console.error('Bulk action failed:', error);
    }
    setIsExecuting(null);
  };

  const handleExecuteAction = async (action: BulkAction<T>) => {
    // DG-DX-01/02: a bulk destructive action is at least severity medium
    // (bulk hint), and medium+ requires the confirm gate — so destructive
    // actions confirm even without an explicit `requiresConfirmation`.
    if (action.requiresConfirmation || action.variant === 'destructive') {
      setConfirmAction(action);
      return;
    }

    await executeAction(action);
  };

  const handleConfirmAction = () => {
    if (!confirmAction) {
      return;
    }
    const action = confirmAction;
    // The canonical dialog closes on confirm; busy feedback lives on the
    // bulk-bar button (`loading` while executing), mirroring DestructiveAction.
    setConfirmAction(null);
    void executeAction(action);
  };

  const handleCancelConfirm = () => {
    setConfirmAction(null);
  };

  return { confirmAction, isExecuting, handleExecuteAction, handleConfirmAction, handleCancelConfirm };
};

interface BulkSummaryProps {
  showSelectionCount: boolean;
  selectedCount: number;
  filteredOutCount: number;
  showSelectAllMatching: boolean;
  matchingCount: number;
  onSelectAllMatching: () => void;
}

const BulkSummary = ({
  showSelectionCount,
  selectedCount,
  filteredOutCount,
  showSelectAllMatching,
  matchingCount,
  onSelectAllMatching,
}: BulkSummaryProps) => {
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  // UX-P04 / Axiom 12: the selection count is accent-hued text on the bar
  // surface (page), so it needs the page-readable accent — `$accentColor` (the
  // on-fill foreground) measured 1.88:1 as dark-scheme page text.
  const countColor = useAccentOnSurface();
  // D-15: one whole-sentence key per variant (never concatenated
  // fragments — word order is locale-owned); withInterp fills the
  // params when no i18n instance is mounted (house table pattern).
  const countLabel =
    filteredOutCount > 0
      ? withInterp(t('{{n}} selected (+{{hidden}} filtered out)', { n: selectedCount, hidden: filteredOutCount }), {
          n: selectedCount,
          hidden: filteredOutCount,
        })
      : withInterp(t('{{n}} selected', { n: selectedCount }), { n: selectedCount });
  return (
    <>
      {showSelectionCount && (
        <Text
          {...knobProps.label}
          fontWeight="400"
          color={countColor}>
          {countLabel}
        </Text>
      )}

      {showSelectAllMatching && (
        <Button
          size={knobProps.sizeToken}
          onPress={onSelectAllMatching}
          aria-label={`Select all ${matchingCount} matching rows`}
          {...knobProps.borderRadius}>
          {`Select all ${matchingCount}`}
        </Button>
      )}
    </>
  );
};

interface BulkActionGroupProps<T> {
  actions: BulkAction<T>[];
  maxVisibleActions: number;
  stacked: boolean;
  isExecuting: string | null;
  onExecute: (action: BulkAction<T>) => Promise<void>;
}

const BulkActionGroup = <T,>({
  actions,
  maxVisibleActions,
  stacked,
  isExecuting,
  onExecute,
}: BulkActionGroupProps<T>) => {
  const { knobProps } = useResolvedKnobs();
  const visibleActions = actions.slice(0, maxVisibleActions);
  const overflowActions = actions.slice(maxVisibleActions);
  return (
    <XStack
      {...knobProps.gap}
      flexWrap="wrap"
      {...(stacked ? {} : { flex: 1 })}>
      {visibleActions.map((action) => (
        <Button
          key={action.id}
          size={knobProps.sizeToken}
          error={action.variant === 'destructive'}
          disabled={action.disabled}
          // DG-ST-03: reason renders via the Button explain affordance;
          // executing is derived busy state (spinner), not a bare disable.
          disabledReason={action.disabledReason}
          loading={isExecuting === action.id}
          onPress={() => {
            void onExecute(action);
          }}
          {...knobProps.borderRadius}>
          {action.label}
        </Button>
      ))}

      {overflowActions.length > 0 && (
        <BulkActionsOverflowMenu
          actions={overflowActions}
          onExecuteAction={(action) => {
            void onExecute(action);
          }}
          isExecuting={isExecuting}
        />
      )}
    </XStack>
  );
};

const defaultConfirmMessage = (label: string, count: number) =>
  `Are you sure you want to ${label.toLowerCase()} ${count} item${count > 1 ? 's' : ''}?`;

/**
 * LC-16: confirm routes through the canonical DestructiveAction→ConfirmDialog
 * gate (alertdialog role, focus trap, Escape cancels, cancel never disabled)
 * instead of a hand-rolled overlay.
 */
const BulkConfirmDialog = <T,>({
  action,
  selectedCount,
  onConfirm,
  onCancel,
}: {
  action: BulkAction<T> | null;
  selectedCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}) => (
  <ConfirmDialog
    open={action != null}
    title={action ? (action.confirmTitle ?? `Confirm ${action.label}`) : ''}
    body={action ? (action.confirmMessage ?? defaultConfirmMessage(action.label, selectedCount)) : undefined}
    confirmLabel={action?.label}
    destructive={action?.variant === 'destructive'}
    onConfirm={onConfirm}
    onCancel={onCancel}
  />
);

/** Tamagui turns "sticky" into "absolute" on native, which floats the bar over the first rows; native keeps it in flow instead. */
const stickyBarProps = (placement: 'top' | 'bottom') =>
  isWeb
    ? {
        position: 'sticky' as const,
        top: placement === 'top' ? 0 : undefined,
        bottom: placement === 'bottom' ? 0 : undefined,
      }
    : {};

const BulkClearButton = ({ onClear }: { onClear: () => void }) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <Button
      size={knobProps.sizeToken}
      onPress={onClear}
      aria-label="Clear selection"
      {...knobProps.borderRadius}>
      Clear
    </Button>
  );
};

/** Below $sm the actions do not fit one row: count + Clear share the first line, actions wrap beneath. */
const BulkBarLayout = ({
  placement,
  summary,
  actionGroup,
  clearButton,
}: {
  placement: 'top' | 'bottom';
  summary: ReactNode;
  actionGroup: ReactNode;
  clearButton: ReactNode;
}) => {
  const { knobProps } = useResolvedKnobs();
  const { sm } = useMedia();
  const stacked = !sm;
  return (
    <View
      flexDirection={stacked ? 'column' : 'row'}
      alignItems={stacked ? 'stretch' : 'center'}
      {...knobProps.borderRadius}
      {...knobProps.panelPadding}
      gap="$3"
      backgroundColor="$color2"
      borderColor="$color6"
      {...stickyBarProps(placement)}
      zIndex={zIndex.stickyHeader}
      data-bulk-bar-placement={placement}>
      {stacked ? (
        <XStack
          alignItems="center"
          justifyContent="space-between"
          gap="$3">
          {summary}
          {clearButton}
        </XStack>
      ) : (
        summary
      )}
      {actionGroup}
      {stacked ? null : clearButton}
    </View>
  );
};

export const DataTableBulkActions = <T,>(props: DataTableBulkActionsProps<T>) => {
  const { ctx, selectedItems, onClearSelection } = useBulkSelection(props);
  const { actions, maxVisibleActions = 5, showSelectionCount = true, placement: placementProp } = props;
  const runner = useBulkActionRunner(selectedItems, onClearSelection);
  const { knobProps } = useResolvedKnobs();
  const { sm } = useMedia();
  const placement = placementProp ?? (knobProps.bulkBarPlacement === 'bottom' ? 'bottom' : 'top');
  const scope = selectionScope(ctx, selectedItems.length, props.selectedItems !== undefined);

  if (selectedItems.length === 0) {
    return null;
  }

  return (
    <>
      <BulkBarLayout
        placement={placement}
        summary={
          <BulkSummary
            showSelectionCount={showSelectionCount}
            selectedCount={selectedItems.length}
            filteredOutCount={scope.filteredOutCount}
            showSelectAllMatching={scope.showSelectAllMatching}
            matchingCount={scope.matchingCount}
            onSelectAllMatching={() => {
              ctx?.table.toggleAllRowsSelected(true);
            }}
          />
        }
        actionGroup={
          <BulkActionGroup
            actions={actions}
            maxVisibleActions={maxVisibleActions}
            stacked={!sm}
            isExecuting={runner.isExecuting}
            onExecute={runner.handleExecuteAction}
          />
        }
        clearButton={<BulkClearButton onClear={onClearSelection} />}
      />

      <BulkConfirmDialog
        action={runner.confirmAction}
        selectedCount={selectedItems.length}
        onConfirm={runner.handleConfirmAction}
        onCancel={runner.handleCancelConfirm}
      />
    </>
  );
};

// Row Selection Hook

export interface UseRowSelectionOptions<T = unknown> {
  data: T[];
  selectionKey?: keyof T;
  initialSelection?: T[];
  onSelectionChange?: (selectedItems: T[]) => void;
}

export interface UseRowSelectionReturn<T = unknown> {
  selectedItems: T[];
  selectedIds: Set<string | number>;
  isSelected: (item: T) => boolean;
  isAllSelected: boolean;
  isIndeterminate: boolean;
  toggleItem: (item: T) => void;
  toggleAll: () => void;
  selectItems: (items: T[]) => void;
  clearSelection: () => void;
  selectAll: () => void;
}

export const useRowSelection = <T,>({
  data,
  // SAFETY: rows are keyed by `id` unless the caller names another key; the
  // default cannot be checked against an unconstrained T.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- conventional default key for an unconstrained row type
  selectionKey = 'id' as keyof T,
  initialSelection = [],
  onSelectionChange,
}: UseRowSelectionOptions<T>): UseRowSelectionReturn<T> => {
  const [selectedItems, setSelectedItems] = useState<T[]>(initialSelection);

  // SAFETY: the selection key names the row's primitive identifier (string or number).
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- T is unconstrained, so the key's value type is only known by contract
  const idOf = (item: T) => item[selectionKey] as string | number;

  const selectedIds = new Set(selectedItems.map(idOf));

  const isSelected = (item: T): boolean => selectedIds.has(idOf(item));

  const isAllSelected = data.length > 0 && selectedItems.length === data.length;
  const isIndeterminate = selectedItems.length > 0 && selectedItems.length < data.length;

  const toggleItem = (item: T) => {
    const itemId = idOf(item);
    const newSelection = isSelected(item)
      ? selectedItems.filter((selected) => selected[selectionKey] !== itemId)
      : [...selectedItems, item];

    setSelectedItems(newSelection);
    onSelectionChange?.(newSelection);
  };

  const toggleAll = () => {
    if (isAllSelected) {
      setSelectedItems([]);
      onSelectionChange?.([]);
    } else {
      setSelectedItems([...data]);
      onSelectionChange?.([...data]);
    }
  };

  const selectItems = (items: T[]) => {
    setSelectedItems(items);
    onSelectionChange?.(items);
  };

  const clearSelection = () => {
    setSelectedItems([]);
    onSelectionChange?.([]);
  };

  const selectAll = () => {
    setSelectedItems([...data]);
    onSelectionChange?.([...data]);
  };

  return {
    selectedItems,
    selectedIds,
    isSelected,
    isAllSelected,
    isIndeterminate,
    toggleItem,
    toggleAll,
    selectItems,
    clearSelection,
    selectAll,
  };
};

// Bulk Actions Helper
// Note: Removed hardcoded default actions. Users should define their own actions based on their specific needs.
