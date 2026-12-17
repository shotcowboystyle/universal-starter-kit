/**
 * DataTableMobileCards - stacked card-list view for DataTable.
 *
 * Renders each row as a card instead of a grid row. Used when the
 * resolved layout is "cards" (below the `$sm` breakpoint with
 * layout="auto", or forced via layout="cards").
 *
 * Card anatomy: the first visible column is the card title in the header
 * row (with selection checkbox / row number / delete). The remaining
 * visible columns are NOT a stack of label/value rows any more — see
 * `classifyCardField`. Column visibility and order from table state apply
 * unchanged — cells come from `row.getVisibleCells()`. Values render
 * through the same cell renderers as the grid, inside `TableCellContext`
 * so fields stay chromeless (useIsInTableCell).
 *
 * The card is FLAT: no border, no elevation. A card list is drawn inside
 * a panel that already has its own frame, and an outlined, shadowed card
 * inside it reads as a box inside a box. The `cardSurface` fill and the
 * gap between cards are what separate one row from the next.
 */

import { TrashIcon } from '@phosphor-icons/react';
import { Button, Checkbox } from '@repo/forms';
import { TableCellContext, tablePressFill, tableZebraFill } from '@repo/table-primitives';
import { hairline, useResolvedKnobs } from '@repo/theme';
import { EmptyState } from '@repo/ui';
import type React from 'react';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View, VisuallyHidden, XStack } from 'tamagui';

import type { DataTableData, DataTableField } from '../../types';
import { withInterp } from '../../utils/with-interp';

import { rowIntentProps } from './data-table-chrome';
import { RowSelectCheckbox } from './RowSelectCheckbox';

/** The slice of a TanStack column definition the card body reads. */
export interface CardColumnDef {
  header?: unknown;
  id?: string;
  field?: DataTableField;
  meta?: { label?: string; role?: string };
}

/** The slice of a TanStack `Cell` the card body reads. */
export interface CardCell {
  id: string;
  column: { id: string; columnDef: CardColumnDef };
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- cell values are arbitrary consumer row data; classifyCardField narrows them
  getValue?: () => unknown;
}

/** The slice of a TanStack `Row` the card body reads. */
export interface CardRow<TData> {
  id: string;
  original: TData;
  getVisibleCells: () => CardCell[];
  getIsSelected: () => boolean;
  toggleSelected?: (value?: boolean) => void;
}

type CardCellOf<TRow extends CardRow<unknown>> = ReturnType<TRow['getVisibleCells']>[number];

const cellContextValue = { inTableCell: true, isHeader: false };

/** `data-table-zebra` value for a row: which stripe it sits on, or off. */
export const rowZebraAttr = (zebraOn: boolean, index: number): 'even' | 'odd' | 'off' => {
  if (!zebraOn) {
    return 'off';
  }
  return index % 2 === 0 ? 'even' : 'odd';
};

/**
 * Resolve the human label for a column: `meta.label` → string header →
 * column id. `meta.label` is the explicit label channel for columns whose
 * header is a render function or a bare glyph (the liked heart) — without
 * it a card field row would print the raw column id (`_liked_by`).
 */
const getColumnLabel = (cell: CardCell): string => {
  const { columnDef } = cell.column;
  const metaLabel = columnDef.meta?.label;
  if (metaLabel !== undefined && metaLabel !== '') {
    return metaLabel;
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- TanStack header is a string or a render function; typeof is the discriminant
  return typeof columnDef.header === 'string' ? columnDef.header : (columnDef.id ?? cell.column.id);
};

/** Fields that draw their own control, which names itself and needs a target. */
const selfNamingFields = new Set<DataTableField>([
  'checkbox',
  'switch',
  'rating',
  'progress',
  'image',
  'signature',
  'fileupload',
  'colorpicker',
  'barcode',
  'geolocation',
]);

/** Column ids whose value is a state badge. A badge names itself. */
const indicatorIds = new Set(['status', 'priority', 'workflow_state', 'state']);

const dateLike = /^\d{4}-\d{2}-\d{2}(?:[T ]|$)|^\d{1,2}\/\d{1,2}\/\d{2,4}$/u;
const numberLike = /^[+\-−]?[\d,\s]*\d(?:\.\d+)?%?$/u;

type CardFieldKind = 'skip' | 'control' | 'bare' | 'figure';

/**
 * Whether a card field prints the column's name, and where it goes.
 *
 * A card is not the grid with its header repeated down the page. In the
 * grid the header is written ONCE for a whole column of values; on a card
 * it is written once per value, so a 12-column table prints 12 labels per
 * record. That is what a label costs here, and most labels do not earn it.
 *
 *   skip     the raw value is absent. A field with nothing in it is not a
 *            fact — "Rejected —" spends a row saying nothing.
 *   control  a button, a switch, a rating. The control names itself and
 *            needs its own tap target, so it keeps a row and takes no label.
 *   bare     a string that is neither a number nor a date. "DIVIDEND
 *            CREDIT" and "Income:Dividends" say what they are; "Payee" and
 *            "Account" in front of them are the header printed twice. The
 *            name is kept for assistive tech via VisuallyHidden, which
 *            costs no layout.
 *   figure   a number, a date, a boolean. "1,204" alone cannot be read, so
 *            these DO keep their label — inline beside the figure, not in a
 *            40%-wide column of its own.
 */
const classifyCardField = (cell: CardCell): CardFieldKind => {
  const def = cell.column.columnDef;
  const { id } = cell.column;
  const role = def.meta?.role;
  if (role === 'hidden' || role === 'skip') {
    return 'skip';
  }
  if (role === 'actions' || id.startsWith('_') || (def.field !== undefined && selfNamingFields.has(def.field))) {
    return 'control';
  }
  const raw = cell.getValue?.();
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- cell values are arbitrary consumer data; typeof is the only discriminant
  if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) {
    return 'skip';
  }
  if (role === 'indicator' || indicatorIds.has(id)) {
    return 'bare';
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- cell values are arbitrary consumer data; typeof is the only discriminant
  if (typeof raw === 'string') {
    const value = raw.trim();
    return numberLike.test(value) || dateLike.test(value) ? 'figure' : 'bare';
  }
  return 'figure';
};

export interface DataTableMobileCardsProps<TData, TRow extends CardRow<TData> = CardRow<TData>> {
  tableRows: readonly TRow[];
  enableRowSelection?: boolean;
  showRowNumbers: boolean;
  showDeleteRow: boolean;
  readOnly: boolean;
  /** Table-level disabled state (UX-011): controls render inert + LC-40 visible. */
  disabled?: boolean;
  dataLength: number;
  minRows: number;
  hasActiveFilters: boolean;
  renderCellContent: (cell: CardCellOf<TRow>, rowIndex: number, rowData: TData) => React.ReactNode;
  onDeleteRow: (rowIndex: number) => void;
  selectAllChecked?: boolean;
  selectAllIndeterminate?: boolean;
  onToggleSelectAll?: () => void;
  compact?: boolean;
  /**
   * Accessible name for a row's selection checkbox ("Select row {identity}",
   * built by DataTableRoot so cards and grid share one naming source).
   */
  selectRowLabel?: (row: TRow, rowIndex: number) => string;
  /**
   * onRowPress support: press/keyboard/AT props for one pressable row
   * (built by DataTableRoot). Cards live outside the table tree, so they
   * take the `card` variant (role="button") with the same activation,
   * roving focus, and inner-control isolation as grid rows. The card paints
   * its own press fill, off the fill it rests on (MPO-404).
   */
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- open-ended prop bag built by the root and spread onto the card host
  getRowPressProps?: (row: TRow, rowIndex: number, variant?: 'row' | 'card') => Record<string, unknown>;
  /** In-flight refetch: do not paint empty-state over a blank body. */
  queryInFlight?: boolean;
}

type KnobProps = ReturnType<typeof useResolvedKnobs>['knobProps'];

/** Splits a card's detail cells into the three sections by how each field prints. */
const partitionCardCells = <TCell extends CardCell>(detailCells: readonly TCell[]) => {
  const bare: TCell[] = [];
  const figures: TCell[] = [];
  const controls: TCell[] = [];
  const sections: Partial<Record<CardFieldKind, TCell[]>> = { bare, figure: figures, control: controls };
  for (const cell of detailCells) {
    sections[classifyCardField(cell)]?.push(cell);
  }
  return { bare, figures, controls };
};

interface CardSectionProps<TCell extends CardCell, TData> {
  index: number;
  rowData: TData;
  renderCell: (cell: TCell, index: number, rowData: TData) => React.ReactNode;
  knobProps: KnobProps;
}

interface CardHeaderProps<TCell extends CardCell, TData, TRow extends CardRow<TData>> extends CardSectionProps<
  TCell,
  TData
> {
  row: TRow;
  titleCell: TCell | undefined;
  hasBody: boolean;
  enableRowSelection: boolean;
  showRowNumbers: boolean;
  showDelete: boolean;
  disabled: boolean;
  compact: boolean;
  deleteDisabled: boolean;
  selectRowLabel?: (row: TRow, rowIndex: number) => string;
  onDeleteRow: (rowIndex: number) => void;
}

const CardTitle = <TCell extends CardCell, TData>({
  titleCell,
  index,
  rowData,
  renderCell,
}: Pick<CardSectionProps<TCell, TData>, 'index' | 'rowData' | 'renderCell'> & { titleCell: TCell | undefined }) =>
  titleCell === undefined ? (
    <View flex={1} />
  ) : (
    <View
      flex={1}
      minWidth={0}
      aria-label={getColumnLabel(titleCell)}
      accessibilityLabel={getColumnLabel(titleCell)}
      data-card-slot="title">
      {renderCell(titleCell, index, rowData)}
    </View>
  );

const CardDeleteButton = ({
  index,
  disabled,
  onDeleteRow,
}: {
  index: number;
  disabled: boolean;
  onDeleteRow: (rowIndex: number) => void;
}) => {
  const { t } = useTranslation();
  return (
    <Button
      chromeless
      circular
      size="$2"
      icon={TrashIcon}
      disabled={disabled}
      onPress={() => {
        onDeleteRow(index);
      }}
      aria-label={withInterp(t('Delete row {{row}}', { row: index + 1 }), {
        row: index + 1,
      })}
    />
  );
};

/** Card header: selection + primary-column title + row number + delete */
const CardHeader = <TCell extends CardCell, TData, TRow extends CardRow<TData>>(
  props: CardHeaderProps<TCell, TData, TRow>,
) => {
  const {
    row,
    index,
    rowData,
    titleCell,
    hasBody,
    enableRowSelection,
    showRowNumbers,
    showDelete,
    disabled,
    compact,
    deleteDisabled,
    selectRowLabel,
    onDeleteRow,
    renderCell,
    knobProps,
  } = props;
  return (
    <XStack
      alignItems="center"
      gap="$2"
      {...(hasBody
        ? {
            paddingBottom: '$2',
            marginBottom: '$2',
            ...hairline.bottom,
            borderBottomColor: '$color6',
          }
        : {})}>
      {enableRowSelection && (
        <RowSelectCheckbox
          row={row}
          index={index}
          disabled={disabled}
          compact={compact}
          selectRowLabel={selectRowLabel}
        />
      )}
      <CardTitle
        titleCell={titleCell}
        index={index}
        rowData={rowData}
        renderCell={renderCell}
      />
      {showRowNumbers && (
        <Text
          fontSize={knobProps.sizeToken}
          color="$color10"
          fontWeight="600">
          #{index + 1}
        </Text>
      )}
      {showDelete && (
        <CardDeleteButton
          index={index}
          disabled={deleteDisabled}
          onDeleteRow={onDeleteRow}
        />
      )}
    </XStack>
  );
};

interface CardCellsProps<TCell extends CardCell, TData> extends CardSectionProps<TCell, TData> {
  cells: readonly TCell[];
}

/**
 * Self-naming values, wrapped into one flow. No printed labels: the name goes
 * to assistive tech only, at no layout cost.
 */
const CardMetaSection = <TCell extends CardCell, TData>({
  cells,
  index,
  rowData,
  renderCell,
  knobProps,
}: CardCellsProps<TCell, TData>) =>
  cells.length > 0 ? (
    <XStack
      flexWrap="wrap"
      alignItems="center"
      gap="$2"
      data-card-slot="meta">
      {cells.map((cell, i) => (
        <XStack
          key={cell.id}
          alignItems="center"
          gap="$2"
          flexShrink={1}
          minWidth={0}>
          <VisuallyHidden>{`${getColumnLabel(cell)}: `}</VisuallyHidden>
          <View
            flexShrink={1}
            minWidth={0}>
            {renderCell(cell, index, rowData)}
          </View>
          {/* The separator TRAILS its value, so a line that wraps
              starts with content instead of a stray dot. */}
          {i < cells.length - 1 ? (
            <Text
              fontSize={knobProps.sizeToken}
              color="$color8"
              aria-hidden
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants">
              ·
            </Text>
          ) : null}
        </XStack>
      ))}
    </XStack>
  ) : null;

/** Figures keep their name, inline beside the value. */
const CardFiguresSection = <TCell extends CardCell, TData>({
  cells,
  hasMeta,
  index,
  rowData,
  renderCell,
  knobProps,
}: CardCellsProps<TCell, TData> & { hasMeta: boolean }) =>
  cells.length > 0 ? (
    <XStack
      flexWrap="wrap"
      alignItems="center"
      gap="$3"
      paddingTop={hasMeta ? '$1.5' : 0}
      data-card-slot="figure">
      {cells.map((cell) => (
        <XStack
          key={cell.id}
          alignItems="center"
          gap="$1.5"
          flexShrink={1}
          minWidth={0}>
          <Text
            fontSize={knobProps.sizeToken}
            color="$color10"
            fontWeight="500">
            {getColumnLabel(cell)}
          </Text>
          <View
            flexShrink={1}
            minWidth={0}>
            {renderCell(cell, index, rowData)}
          </View>
        </XStack>
      ))}
    </XStack>
  ) : null;

/** Controls keep a row of their own — they are tap targets. */
const CardControlsSection = <TCell extends CardCell, TData>({
  cells,
  index,
  rowData,
  renderCell,
}: CardCellsProps<TCell, TData>) =>
  cells.map((cell) => (
    <View
      key={cell.id}
      paddingTop="$2"
      minWidth={0}
      data-card-slot="control">
      <VisuallyHidden>{`${getColumnLabel(cell)}: `}</VisuallyHidden>
      {renderCell(cell, index, rowData)}
    </View>
  ));

const CardsSelectAll = ({
  checked,
  indeterminate,
  disabled,
  compact,
  knobProps,
  onToggleSelectAll,
}: {
  checked: boolean;
  indeterminate: boolean;
  disabled: boolean;
  compact: boolean;
  knobProps: KnobProps;
  onToggleSelectAll?: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <XStack
      alignItems="center"
      gap="$2"
      paddingBottom="$2">
      <Checkbox
        checked={indeterminate ? 'indeterminate' : checked}
        onChange={(next) => {
          if (disabled || next === 'indeterminate') {
            return;
          }
          if (next !== checked) {
            onToggleSelectAll?.();
          }
        }}
        disabled={disabled}
        checkboxProps={{ 'aria-label': t('Select all rows') }}
        compact={compact}
      />
      <Text
        fontSize={knobProps.sizeToken}
        color="$color10">
        {t('Select all')}
      </Text>
    </XStack>
  );
};

interface MobileCardConfig<TData, TRow extends CardRow<TData>> {
  enableRowSelection: boolean;
  showRowNumbers: boolean;
  showDelete: boolean;
  disabled: boolean;
  deleteDisabled: boolean;
  compact: boolean;
  knobProps: KnobProps;
  tableZebraOn: boolean;
  renderCell: (cell: CardCellOf<TRow>, index: number, rowData: TData) => React.ReactNode;
  onDeleteRow: (rowIndex: number) => void;
  selectRowLabel?: (row: TRow, rowIndex: number) => string;
  getRowPressProps?: DataTableMobileCardsProps<TData, TRow>['getRowPressProps'];
}

// A plain element builder (not a component): the keyed card View is the list item.
const renderMobileCard = <TData extends DataTableData, TRow extends CardRow<TData>>(
  row: TRow,
  index: number,
  cfg: MobileCardConfig<TData, TRow>,
) => {
  const { knobProps, tableZebraOn, renderCell } = cfg;
  const rowData = row.original;
  // SAFETY: TRow's getVisibleCells returns CardCellOf<TRow>[]; the method type widens it back to CardCell
  const visibleCells = row.getVisibleCells() as readonly CardCellOf<TRow>[];
  const [titleCell, ...detailCells] = visibleCells;
  const { bare, figures, controls } = partitionCardCells(detailCells);
  const hasBody = bare.length > 0 || figures.length > 0 || controls.length > 0;
  const cardFill = knobProps.cardSurface.backgroundColor;
  const restFill = tableZebraOn && index % 2 === 1 ? tableZebraFill(cardFill) : cardFill;
  const pressProps = cfg.getRowPressProps?.(row, index, 'card') ?? {};
  const sectionProps = { index, rowData, renderCell, knobProps };
  const handleDeleteRow = cfg.onDeleteRow;

  return (
    <View
      // oxlint-disable-next-line react-doctor/no-array-index-as-key -- row.id leads the key; index kept so lint-only pass does not change remount behavior
      key={`${row.id}-${index}`}
      testID="data-table-card"
      {...knobProps.cardSurface}
      backgroundColor={restFill}
      data-table-zebra={rowZebraAttr(tableZebraOn, index)}
      {...pressProps}
      {...(pressProps.onPress === undefined ? {} : { pressStyle: { backgroundColor: tablePressFill(restFill) } })}
      {...rowIntentProps(rowData)}>
      <CardHeader
        {...sectionProps}
        row={row}
        titleCell={titleCell}
        hasBody={hasBody}
        enableRowSelection={cfg.enableRowSelection}
        showRowNumbers={cfg.showRowNumbers}
        showDelete={cfg.showDelete}
        disabled={cfg.disabled}
        compact={cfg.compact}
        deleteDisabled={cfg.deleteDisabled}
        selectRowLabel={cfg.selectRowLabel}
        onDeleteRow={handleDeleteRow}
      />
      <CardMetaSection
        {...sectionProps}
        cells={bare}
      />
      <CardFiguresSection
        {...sectionProps}
        cells={figures}
        hasMeta={bare.length > 0}
      />
      <CardControlsSection
        {...sectionProps}
        cells={controls}
      />
    </View>
  );
};

/** Roving-focus DOM scope for onRowPress arrow keys (LC-49) — keeps ArrowUp/Down/Home/End inside THIS card list. */
const rowPressScope = (pressable: boolean) => (pressable ? { 'data-row-press-scope': 'true' } : {});

const CardsBody = <TData extends DataTableData, TRow extends CardRow<TData>>({
  tableRows,
  cardConfig,
  queryInFlight,
  hasActiveFilters,
  knobProps,
}: {
  tableRows: readonly TRow[];
  cardConfig: MobileCardConfig<TData, TRow>;
  queryInFlight: boolean;
  hasActiveFilters: boolean;
  knobProps: KnobProps;
}) => {
  const { t } = useTranslation();
  if (tableRows.length > 0) {
    return <>{tableRows.map((row, index) => renderMobileCard(row, index, cardConfig))}</>;
  }
  if (queryInFlight) {
    return null;
  }
  return (
    <EmptyState
      compact
      backgroundColor="$color1"
      {...knobProps.borderRadius}
      aria-live="polite"
      title={hasActiveFilters ? t('No results found') : t('No data available')}
    />
  );
};

export const DataTableMobileCards = <TData extends DataTableData, TRow extends CardRow<TData> = CardRow<TData>>(
  props: DataTableMobileCardsProps<TData, TRow>,
) => {
  const {
    tableRows,
    enableRowSelection = false,
    showRowNumbers,
    showDeleteRow,
    readOnly,
    disabled = false,
    dataLength,
    minRows,
    hasActiveFilters,
    renderCellContent,
    onDeleteRow,
    selectAllChecked = false,
    selectAllIndeterminate = false,
    onToggleSelectAll,
    compact = false,
    selectRowLabel,
    getRowPressProps,
    queryInFlight = false,
  } = props;
  const { knobProps } = useResolvedKnobs({ component: 'DataTable', compact });
  const tableZebraOn = knobProps.tableZebra === 'on';

  const renderCell = useCallback(
    (cell: CardCellOf<TRow>, index: number, rowData: TData) => (
      <TableCellContext.Provider value={cellContextValue}>
        {renderCellContent(cell, index, rowData)}
      </TableCellContext.Provider>
    ),
    [renderCellContent],
  );

  const cardConfig: MobileCardConfig<TData, TRow> = {
    enableRowSelection,
    showRowNumbers,
    showDelete: showDeleteRow && !readOnly,
    disabled,
    deleteDisabled: disabled || dataLength <= minRows,
    compact,
    knobProps,
    tableZebraOn,
    renderCell,
    onDeleteRow,
    selectRowLabel,
    getRowPressProps,
  };

  return (
    <View
      flexDirection="column"
      {...knobProps.gap}
      testID="data-table-cards"
      {...rowPressScope(getRowPressProps !== undefined)}>
      {enableRowSelection && tableRows.length > 0 && (
        <CardsSelectAll
          checked={selectAllChecked}
          indeterminate={selectAllIndeterminate}
          disabled={disabled}
          compact={compact}
          knobProps={knobProps}
          onToggleSelectAll={onToggleSelectAll}
        />
      )}
      <CardsBody
        tableRows={tableRows}
        cardConfig={cardConfig}
        queryInFlight={queryInFlight}
        hasActiveFilters={hasActiveFilters}
        knobProps={knobProps}
      />
    </View>
  );
};
