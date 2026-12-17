/**
 * DataTableFilterButton — toolbar "Filter" affordance for filtering on ANY
 * field, including hidden / non-column fields.
 *
 * Opens a FloatingPanel (anchored popover on desktop, sheet below 640 / native —
 * LC-06) with two stages:
 *   1. a SEARCHABLE field list, visible columns grouped first, then
 *      "More fields" (hidden/non-column) — scales to 50+ fields
 *   2. the SAME operator/value editor the column funnel uses (LC-16)
 *
 * Commit is LIVE (LC-21, no Apply button): picking field + operator + value
 * applies immediately; outside click / Escape just closes. Chip presses
 * reopen this editor pre-filled via the context filterUi channel.
 */

import { CaretLeftIcon, CaretRightIcon, FunnelIcon } from '@phosphor-icons/react';
import { Button, FloatingPanel, SearchInput } from '@repo/forms';
import { keyboardFocusRingProps, useResolvedKnobs, wasKeyboardFocus } from '@repo/theme';
import { useDirection } from '@repo/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View, XStack, YStack } from 'tamagui';

import type { UseTableFilteringReturn } from '../../hooks/use-table-filtering';
import { t } from '../../shared/t';
import type { FilterOperator, FilterValue, ResolvedFilterField } from '../../types';
import {
  defaultOperatorForFilterType,
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- existing public guard name exported by utils/filterFields
  isFilterValueShape as isFilterValue,
  operatorNeedsNoValue,
} from '../../utils/filter-fields';
import type { FilterEditTarget } from '../DataTable/data-table-state-context';
import { useDataTableState } from '../DataTable/data-table-state-context';
import { FilterOperatorValueEditor } from '../FilterOperatorValueEditor';

/** The advanced-filter actions use-data-table spreads onto the context (from use-table-filtering). */
type FilterActions = Pick<UseTableFilteringReturn, 'addFilter'> &
  Partial<Pick<UseTableFilteringReturn, 'updateFilter'>>;

const NO_FIELDS: ResolvedFilterField[] = [];

// role="listbox" is a valid ARIA role but outside RN's `Role` union; this
// web-only bag forwards it to the DOM node.
// oxlint-disable-next-line anti-slop/no-known-value-widening -- the index-signature type is what lets the spread bypass RN's narrower Role union
const LISTBOX_ROLE_PROPS: Record<string, string> = { role: 'listbox' };

const hasText = (text: string | null | undefined): text is string => text !== null && text !== undefined && text !== '';

interface FieldRowProps {
  field: ResolvedFilterField;
  highlighted: boolean;
  /** LC-71: inset ring on the active option only while the listbox has keyboard focus. */
  keyboardHighlight: boolean;
  onSelect: (field: ResolvedFilterField) => void;
}

const FieldRow = ({ field, highlighted, keyboardHighlight, onSelect }: FieldRowProps) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <View
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui View renders a div; RN has no option primitive
      role="option"
      id={`filter-field-${field.id}`}
      aria-selected={highlighted}
      // LC-49 / LC-71: the listbox is the tab stop; options are not.
      tabIndex={-1}
      cursor="pointer"
      paddingHorizontal="$2.5"
      paddingVertical="$2"
      // LC-55 FRAGMENT-LICENSE (D-03, G-08 arm): a hoverable option row is
      // wayfinding, not chrome-earning — the full borderRadius fragment
      // carries borderWidth and drew a permanent ring under the hover fill.
      {...knobProps.containerRadius}
      backgroundColor={highlighted ? '$color4' : 'transparent'}
      hoverStyle={{ backgroundColor: '$color4' }}
      pressStyle={{ backgroundColor: '$color5' }}
      outlineWidth={0}
      focusStyle={{ outlineWidth: 0 }}
      {...(keyboardHighlight ? keyboardFocusRingProps : null)}
      onPress={() => {
        onSelect(field);
      }}>
      <Text
        fontSize="$3"
        color="$color12"
        numberOfLines={1}>
        {field.label}
      </Text>
    </View>
  );
};

const GroupHeader = ({ children }: { children: string }) => (
  <Text
    fontSize="$1"
    fontWeight="600"
    color="$color10"
    textTransform="uppercase"
    letterSpacing={0.5}
    paddingHorizontal="$2.5"
    paddingTop="$2"
    paddingBottom="$1">
    {children}
  </Text>
);

type FilterUi = NonNullable<NonNullable<ReturnType<typeof useDataTableState>>['filterUi']>;
type TableStateCtx = NonNullable<ReturnType<typeof useDataTableState>>;

type EditRequest =
  | 'fresh'
  | { field: ResolvedFilterField; filterValue: FilterValue; target: FilterEditTarget }
  | undefined;

/** Resolves a chip-press edit request to the field and filter to pre-fill (a missing target resolves to nothing). */
const resolveEditRequest = (
  ctx: TableStateCtx,
  fields: ResolvedFilterField[],
  editTarget: NonNullable<FilterUi['editTarget']>,
): EditRequest => {
  if (editTarget.kind === 'advanced') {
    const filter = ctx.state.filters.find((f) => f.id === editTarget.filterId);
    const field = filter && fields.find((f) => f.id === filter.columnId);
    return filter && field ? { field, filterValue: filter.value, target: editTarget } : undefined;
  }
  if (editTarget.kind === 'column') {
    const columnFilter = ctx.state.columnFilters.find((cf) => cf.id === editTarget.columnId);
    const field = fields.find((f) => f.id === editTarget.columnId);
    return field && columnFilter && isFilterValue(columnFilter.value)
      ? { field, filterValue: columnFilter.value, target: editTarget }
      : undefined;
  }
  return 'fresh';
};

interface ListKeyNav {
  lastIndex: number;
  setHighlightedIndex: (update: (index: number) => number) => void;
  selectHighlighted: () => void;
  close: () => void;
}

const LIST_KEY_HANDLERS = new Map<string, (nav: ListKeyNav) => void>([
  [
    'ArrowDown',
    (nav) => {
      nav.setHighlightedIndex((i) => Math.min(i + 1, nav.lastIndex));
    },
  ],
  [
    'ArrowUp',
    (nav) => {
      nav.setHighlightedIndex((i) => Math.max(i - 1, 0));
    },
  ],
  [
    'Enter',
    (nav) => {
      nav.selectHighlighted();
    },
  ],
  [
    'Escape',
    (nav) => {
      nav.close();
    },
  ],
]);

interface FilterEditorStageProps {
  field: ResolvedFilterField;
  operator: FilterOperator;
  value: string;
  editingExisting: boolean;
  BackCaretIcon: typeof CaretLeftIcon;
  onBack: () => void;
  onOperatorChange: (operator: FilterOperator) => void;
  onValueChange: (value: string) => void;
  onRemove: () => void;
}

/** Stage 2 — operator/value editor (live commit, no Apply) */
const FilterEditorStage = ({
  field,
  operator,
  value,
  editingExisting,
  BackCaretIcon,
  onBack,
  onOperatorChange,
  onValueChange,
  onRemove,
}: FilterEditorStageProps) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <YStack {...knobProps.gap}>
      <XStack
        alignItems="center"
        gap="$2">
        <Button
          size="$2"
          chromeless
          aria-label={t('Back to field list')}
          onPress={onBack}
          icon={<BackCaretIcon size={14} />}
        />
        <Text
          fontSize="$3"
          fontWeight="600"
          color="$color11"
          flex={1}>
          {t('Filter: {{column}}', { column: field.label })}
        </Text>
      </XStack>

      <FilterOperatorValueEditor
        fieldType={field.type}
        operator={operator}
        value={value}
        onOperatorChange={onOperatorChange}
        onValueChange={onValueChange}
        options={field.options}
      />

      {editingExisting && (
        <XStack justifyContent="flex-end">
          <Button
            size="$2"
            onPress={onRemove}>
            {t('Remove filter')}
          </Button>
        </XStack>
      )}
    </YStack>
  );
};

interface FieldGroupProps {
  label: string;
  fields: ResolvedFilterField[];
  highlightedId: string | undefined;
  keyboardHighlight: string | undefined;
  onSelect: (field: ResolvedFilterField) => void;
}

const FieldGroup = ({ label, fields, highlightedId, keyboardHighlight, onSelect }: FieldGroupProps) =>
  fields.length > 0 && (
    <YStack
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui stack renders a div; RN has no fieldset/optgroup primitive
      role="group"
      aria-label={label}>
      <GroupHeader>{label}</GroupHeader>
      {fields.map((field) => (
        <FieldRow
          key={field.id}
          field={field}
          highlighted={highlightedId === field.id}
          keyboardHighlight={keyboardHighlight === field.id}
          onSelect={onSelect}
        />
      ))}
    </YStack>
  );

interface FieldListStageProps {
  search: string;
  onSearchChange: (text: string) => void;
  columnFields: ResolvedFilterField[];
  moreFields: ResolvedFilterField[];
  highlightedId: string | undefined;
  keyboardHighlight: string | undefined;
  onSelect: (field: ResolvedFilterField) => void;
  onKeyDown: (e: { key: string; preventDefault: () => void }) => void;
  onListboxFocusChange: (focused: boolean) => void;
}

/** Stage 1 — searchable field list, visible columns first */
const FieldListStage = ({
  search,
  onSearchChange,
  columnFields,
  moreFields,
  highlightedId,
  keyboardHighlight,
  onSelect,
  onKeyDown,
  onListboxFocusChange,
}: FieldListStageProps) => {
  const { knobProps } = useResolvedKnobs();
  const groupProps = { highlightedId, keyboardHighlight, onSelect };
  return (
    <YStack
      {...knobProps.gap}
      onKeyDown={onKeyDown}>
      <SearchInput
        value={search}
        onChange={onSearchChange}
        debounceMs={0}
        placeholder={t('Search fields...')}
        size="$3"
        compact
        aria-label={t('Search fields')}
      />
      <YStack
        {...LISTBOX_ROLE_PROPS}
        aria-label={t('Filterable fields')}
        aria-activedescendant={hasText(highlightedId) ? `filter-field-${highlightedId}` : undefined}
        tabIndex={0}
        maxHeight={320}
        overflow="scroll"
        outlineWidth={0}
        focusStyle={{ outlineWidth: 0 }}
        onFocus={() => {
          onListboxFocusChange(true);
        }}
        onBlur={() => {
          onListboxFocusChange(false);
        }}>
        <FieldGroup
          {...groupProps}
          label={t('Columns')}
          fields={columnFields}
        />
        <FieldGroup
          {...groupProps}
          label={t('More fields')}
          fields={moreFields}
        />
        {columnFields.length + moreFields.length === 0 && (
          <Text
            fontSize="$2"
            color="$color10"
            padding="$2.5">
            {t('No fields match')}
          </Text>
        )}
      </YStack>
    </YStack>
  );
};

type TableCtx = ReturnType<typeof useDataTableState>;

/** The editor session of the panel's second stage (the field being filtered and its draft operator/value). */
interface EditorState {
  field: ResolvedFilterField | null;
  operator: FilterOperator;
  value: string;
  editingExisting: boolean;
  /** Column funnel being edited, if any (an advanced filter id lives in a ref instead). */
  columnTarget: string | null;
}

const IDLE_EDITOR: EditorState = {
  field: null,
  operator: 'contains',
  value: '',
  editingExisting: false,
  columnTarget: null,
};

interface LiveCommitDeps {
  ctx: TableCtx;
  columnTarget: string | null;
  advancedIdRef: { current: string | null };
}

// LIVE commit (LC-21): every operator/value change applies immediately.
const commitLiveFilter = (deps: LiveCommitDeps, field: ResolvedFilterField, op: FilterOperator, val: string) => {
  const { ctx, columnTarget, advancedIdRef } = deps;
  // SAFETY: use-data-table spreads use-table-filtering's addFilter/updateFilter onto actions.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the shared context declares addFilter loosely (returns void)
  const filterActions = ctx?.actions as FilterActions | undefined;
  if (!ctx) {
    return;
  }
  const noValue = operatorNeedsNoValue(op);
  const filterValue: FilterValue = { operator: op, value: noValue ? null : val };
  if (hasText(columnTarget)) {
    ctx.table.getColumn(columnTarget)?.setFilterValue(filterValue);
    return;
  }
  const payload = { columnId: field.id, value: filterValue, label: field.label };
  if (hasText(advancedIdRef.current)) {
    filterActions?.updateFilter?.(advancedIdRef.current, payload);
  } else if (noValue || val !== '') {
    advancedIdRef.current = filterActions?.addFilter(payload) ?? null;
  }
};

/** Search text, highlighted option, and the visible-columns-first split of the matching fields. */
const useFilterFieldList = (ctx: TableCtx, fields: ResolvedFilterField[], open: boolean) => {
  const table = ctx?.table;
  const [search, setSearch] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [listboxFocused, setListboxFocused] = useState(false);

  const visibleColumnIds = useMemo(() => {
    if (!table) {
      return new Set<string>();
    }
    return new Set(table.getVisibleLeafColumns().map((c) => c.id));
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `open` is a deliberate recompute trigger: column visibility mutates inside the stable table instance
  }, [table, open]);

  const query = search.trim().toLowerCase();
  const matching = useMemo(
    () =>
      query
        ? fields.filter((f) => f.label.toLowerCase().includes(query) || f.id.toLowerCase().includes(query))
        : fields,
    [fields, query],
  );
  const columnFields = useMemo(() => matching.filter((f) => visibleColumnIds.has(f.id)), [matching, visibleColumnIds]);
  const moreFields = useMemo(() => matching.filter((f) => !visibleColumnIds.has(f.id)), [matching, visibleColumnIds]);
  const flatList = useMemo(() => [...columnFields, ...moreFields], [columnFields, moreFields]);

  const resetList = useCallback(() => {
    setSearch('');
    setHighlightedIndex(0);
  }, []);

  const handleChangeSearch = useCallback((text: string) => {
    setSearch(text);
    setHighlightedIndex(0);
  }, []);

  return {
    search,
    handleChangeSearch,
    resetList,
    highlightedIndex,
    setHighlightedIndex,
    listboxFocused,
    handleListboxFocusChange: setListboxFocused,
    columnFields,
    moreFields,
    flatList,
  };
};

/** Operator/value draft of the open filter plus the live commits it makes (see commitLiveFilter). */
const useFilterEditor = (
  ctx: TableCtx,
  fields: ResolvedFilterField[],
  resetList: () => void,
  requestOpen: () => void,
) => {
  const [editor, setEditor] = useState<EditorState>(IDLE_EDITOR);
  const advancedIdRef = useRef<string | null>(null);
  const { field: activeField, operator, value, columnTarget } = editor;

  const handleResetEditor = useCallback(() => {
    // oxlint-disable-next-line react-doctor/no-adjust-state-on-prop-change -- the reset also runs when a one-shot edit request (filterUi channel) arrives; it is an event response, not derivable state
    setEditor(IDLE_EDITOR);
    advancedIdRef.current = null;
    resetList();
  }, [resetList]);

  const commit = useCallback(
    (field: ResolvedFilterField, op: FilterOperator, val: string) => {
      commitLiveFilter({ ctx, columnTarget, advancedIdRef }, field, op, val);
    },
    [ctx, columnTarget],
  );

  const handleSelectField = useCallback((field: ResolvedFilterField) => {
    setEditor({ ...IDLE_EDITOR, field, operator: defaultOperatorForFilterType(field.type) });
    advancedIdRef.current = null;
  }, []);

  const handleChangeOperator = useCallback(
    (op: FilterOperator) => {
      setEditor((prev) => ({ ...prev, operator: op }));
      if (activeField) {
        commit(activeField, op, value);
      }
    },
    [activeField, commit, value],
  );

  const handleChangeValue = useCallback(
    (val: string) => {
      setEditor((prev) => ({ ...prev, value: val }));
      if (activeField) {
        commit(activeField, operator, val);
      }
    },
    [activeField, commit, operator],
  );

  // Closing: drop a committed filter whose value ended up empty — an
  // empty-valued filter matches everything and would leave a junk chip.
  const discardOnClose = useCallback(() => {
    const id = advancedIdRef.current;
    if (hasText(id) && !operatorNeedsNoValue(operator) && value === '') {
      ctx?.actions.removeFilter(id);
    }
    handleResetEditor();
  }, [ctx, operator, value, handleResetEditor]);

  // LC-21 (owner adjudication 2026-08-12): removing the filter edits filter
  // state, it is not dismissal intent — the panel returns to the field list
  // (stage 1) so the user can compose the next filter; outside click / Escape
  // close.
  const handleRemoveCurrent = useCallback(() => {
    if (hasText(columnTarget)) {
      ctx?.table.getColumn(columnTarget)?.setFilterValue(undefined);
    } else if (hasText(advancedIdRef.current)) {
      ctx?.actions.removeFilter(advancedIdRef.current);
    }
    handleResetEditor();
  }, [ctx, columnTarget, handleResetEditor]);

  // Chip press → reopen the editor pre-filled (filterUi channel).
  const editTarget = ctx?.filterUi?.editTarget ?? null;
  useEffect(() => {
    if (!editTarget || !ctx) {
      return;
    }
    // Consume the request.
    ctx.filterUi?.requestEdit(null);
    const request = resolveEditRequest(ctx, fields, editTarget);
    if (request === 'fresh') {
      // oxlint-disable-next-line react/set-state-in-effect -- consumes a one-shot edit request from the shared filter UI (acknowledged via requestEdit(null))
      handleResetEditor();
      requestOpen();
      return;
    }
    if (!request) {
      return;
    }
    const { target } = request;
    setEditor({
      field: request.field,
      operator: request.filterValue.operator,
      value: String(request.filterValue.value ?? ''),
      editingExisting: true,
      columnTarget: target.kind === 'column' ? target.columnId : null,
    });
    advancedIdRef.current = target.kind === 'advanced' ? target.filterId : null;
    requestOpen();
  }, [editTarget, ctx, fields, handleResetEditor, requestOpen]);

  return {
    editor,
    handleResetEditor,
    handleSelectField,
    handleChangeOperator,
    handleChangeValue,
    discardOnClose,
    handleRemoveCurrent,
  };
};

/** Keyboard navigation over the field list (web). */
const useListKeyDown = (
  flatList: ResolvedFilterField[],
  highlightedIndex: number,
  setHighlightedIndex: ListKeyNav['setHighlightedIndex'],
  handleSelectField: (field: ResolvedFilterField) => void,
  close: () => void,
) =>
  useCallback(
    (e: { key: string; preventDefault: () => void }) => {
      const run = LIST_KEY_HANDLERS.get(e.key);
      if (!run) {
        return;
      }
      e.preventDefault();
      run({
        lastIndex: flatList.length - 1,
        setHighlightedIndex,
        selectHighlighted: () => {
          const field = highlightedIndex < 0 ? undefined : flatList.at(highlightedIndex);
          if (field) {
            handleSelectField(field);
          }
        },
        close,
      });
    },
    [flatList, highlightedIndex, setHighlightedIndex, handleSelectField, close],
  );

const countActiveFilters = (ctx: NonNullable<TableCtx>) =>
  (ctx.state.filters?.length ?? 0) + (ctx.state.columnFilters?.filter((cf) => isFilterValue(cf.value)).length ?? 0);

const FilterTriggerButton = ({ activeChipCount }: { activeChipCount: number }) => (
  // FloatingPanel owns the trigger press in every mode. This Button used to
  // toggle `open` itself in sheet mode, because the deepest pressable swallows
  // the click before the sheet's wrapper View sees it — that swallow is fixed
  // at the source now (FloatingPanel opens on the capture phase), so a second
  // opener here would only be a place for the two to disagree.
  <Button
    size="$3"
    compact
    {...(activeChipCount > 0 ? { accent: true } : { variant: 'outlined' as const })}
    aria-label={t('Filter')}
    icon={
      <FunnelIcon
        size={14}
        weight={activeChipCount > 0 ? 'fill' : 'regular'}
      />
    }>
    {activeChipCount > 0 ? `${t('Filter')} (${activeChipCount})` : t('Filter')}
  </Button>
);

/** The panel's open state, the field list, the editor, and the handlers that tie them together. */
const useFilterPanel = (ctx: ReturnType<typeof useDataTableState>, fields: ResolvedFilterField[]) => {
  const [open, setOpen] = useState(false);
  const list = useFilterFieldList(ctx, fields, open);
  const openPanel = useCallback(() => {
    setOpen(true);
  }, []);
  const {
    editor,
    handleResetEditor,
    handleSelectField,
    handleChangeOperator,
    handleChangeValue,
    discardOnClose,
    handleRemoveCurrent,
  } = useFilterEditor(ctx, fields, list.resetList, openPanel);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (!next) {
        discardOnClose();
      }
    },
    [discardOnClose],
  );
  const closePanel = useCallback(() => {
    handleOpenChange(false);
  }, [handleOpenChange]);
  const handleListKeyDown = useListKeyDown(
    list.flatList,
    list.highlightedIndex,
    list.setHighlightedIndex,
    handleSelectField,
    closePanel,
  );
  return {
    open,
    list,
    editor,
    handleResetEditor,
    handleSelectField,
    handleChangeOperator,
    handleChangeValue,
    handleRemoveCurrent,
    handleOpenChange,
    handleListKeyDown,
  };
};

const FilterButton = ({ contentTrigger = false }: { contentTrigger?: boolean }) => {
  const ctx = useDataTableState();
  const { knobProps } = useResolvedKnobs();
  // "Back to field list" points toward the panel's start edge — directional,
  // so the caret pair swaps under RTL (useDirection glyph-swap pattern).
  const BackCaretIcon = useDirection() === 'rtl' ? CaretRightIcon : CaretLeftIcon;
  // SAFETY: use-data-table publishes its resolved filter fields as computed.filterFields; the context types computed values loosely.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the shared context declares computed extras as an index signature
  const fields = (ctx?.computed.filterFields as ResolvedFilterField[] | undefined) ?? NO_FIELDS;
  const panel = useFilterPanel(ctx, fields);
  const { list, editor } = panel;

  if (!ctx || fields.length === 0) {
    return null;
  }

  const highlightedId = list.flatList[list.highlightedIndex]?.id;
  const keyboardHighlight = list.listboxFocused && wasKeyboardFocus() ? highlightedId : undefined;

  return (
    <FloatingPanel
      open={panel.open}
      onOpenChange={panel.handleOpenChange}
      trigger={<FilterTriggerButton activeChipCount={countActiveFilters(ctx)} />}
      {...(contentTrigger ? { triggerSizing: 'content' as const } : {})}
      widthMode="fit-content"
      scrollable={false}>
      <YStack
        minWidth={280}
        maxWidth={360}
        {...knobProps.gap}>
        {editor.field ? (
          <FilterEditorStage
            field={editor.field}
            operator={editor.operator}
            value={editor.value}
            editingExisting={editor.editingExisting}
            BackCaretIcon={BackCaretIcon}
            onBack={panel.handleResetEditor}
            onOperatorChange={panel.handleChangeOperator}
            onValueChange={panel.handleChangeValue}
            onRemove={panel.handleRemoveCurrent}
          />
        ) : (
          <FieldListStage
            search={list.search}
            onSearchChange={list.handleChangeSearch}
            columnFields={list.columnFields}
            moreFields={list.moreFields}
            highlightedId={highlightedId}
            keyboardHighlight={keyboardHighlight}
            onSelect={panel.handleSelectField}
            onKeyDown={panel.handleListKeyDown}
            onListboxFocusChange={list.handleListboxFocusChange}
          />
        )}
      </YStack>
    </FloatingPanel>
  );
};

export const DataTableFilterButton = () => <FilterButton />;

export const DataTableCardFilterButton = () => <FilterButton contentTrigger />;
