/**
 * TableInput (native) — the child-table field (the forms↔table bridge).
 *
 * Mirrors the web contract exactly (see ./index.tsx):
 * - Canonical `onChange(rows)` with deprecated `onDataChange` alias firing
 *   from the same emit site (LC-14), `onCellChange` per-cell companion.
 * - Three-branch render: skeleton → standalone → form-integrated `<Field>`
 *   with `useFormField()` context resolution and resolved validators.
 * - No `idx` bookkeeping — array order is row order.
 */

import { TrashIcon, PlusIcon } from '@phosphor-icons/react';
import { Button, Skeleton } from '@repo/forms';
import { tableZebraFill, tableZebraStripe } from '@repo/table-primitives';
import { elevationShadow, hairline } from '@repo/theme';
import { FlashList } from '@shopify/flash-list';
import { useMemo, useState } from 'react';
import { Text, View, XStack, YStack } from 'tamagui';

import type { DataTableData } from '../../types';
import { withInterp } from '../../utils/with-interp';
import { DataTableCell } from '../DataTableCell';

import { RowDetailEditor } from './RowDetailEditor';
import { columnKey, SKELETON_ROW_COUNT } from './shared';
import { TableInputShell, useTableInputChrome, useTableInputRows } from './table-input-shared';
import type { TableInputInnerProps, TableInputProps } from './table-input-shared';

const TableInputInner = <TData extends DataTableData>(props: TableInputInnerProps<TData>) => {
  const {
    rows,
    commit,
    columns,
    onCellChange,
    skeleton,
    readOnly,
    showRowNumbers,
    showAddRow,
    showDeleteRow,
    minRows,
    maxRows,
    defaultRow,
    emptyMessage,
    ariaLabel,
    compact,
    rowDetail,
    detailColumns,
    isCellHidden,
    t,
  } = props;
  const { theme, knobProps, cellPad, chromePx } = useTableInputChrome(compact);
  const indexWidth = Math.max(36, chromePx);
  const actionWidth = chromePx + 16;
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const Detail = RowDetailEditor<TData>;

  const { handleCellChange, handleAddRow, handleDeleteRow, handleRowDetailCommit, canAddRow, canDelete } =
    useTableInputRows({ rows, commit, onCellChange, minRows, maxRows, defaultRow });

  const columnIds = useMemo(() => columns.map(columnKey), [columns]);

  const renderHeader = () => (
    <XStack
      backgroundColor="color2"
      {...hairline.bottom}
      {...cellPad}>
      {showRowNumbers && (
        <View
          width={indexWidth}
          paddingHorizontal="1">
          <Text
            fontWeight="400"
            color="color10"
            fontSize={knobProps.label.fontSize}>
            #
          </Text>
        </View>
      )}
      {columns.map((col, index) => (
        <View
          key={columnIds[index]}
          flex={1}
          paddingHorizontal="1">
          <Text
            fontWeight="400"
            color="color12"
            fontSize={knobProps.label.fontSize}>
            {
              // oxlint-disable-next-line anti-slop/no-runtime-typeof -- ColumnDef header is a string or a render function; only a string is a label
              typeof col.header === 'string' ? col.header : columnIds[index]
            }
          </Text>
        </View>
      ))}
      {rowDetail && <View width={actionWidth} />}
      {showDeleteRow && !readOnly && <View width={actionWidth} />}
    </XStack>
  );

  const renderRow = ({ item, index }: { item: TData; index: number }) => {
    const rowId = String(item.id ?? index);
    const isActive = activeRowId === rowId;
    const stripe = tableZebraStripe(knobProps.tableZebra, index);
    const zebraFill = stripe === 'odd' ? tableZebraFill(knobProps.surface.backgroundColor) : undefined;
    return (
      <XStack
        {...hairline.bottom}
        {...cellPad}
        backgroundColor={isActive ? 'color3' : zebraFill}
        {...{ 'data-table-zebra': stripe }}
        onPressIn={() => {
          setActiveRowId(rowId);
        }}>
        {showRowNumbers && (
          <View
            width={indexWidth}
            paddingHorizontal="1"
            justifyContent="center">
            <Text
              color="color10"
              fontSize={knobProps.label.fontSize}>
              {index + 1}
            </Text>
          </View>
        )}
        {columns.map((col, colIndex) => {
          const columnId = columnIds[colIndex];
          // SAFETY: columnId is columnKey(col), the row-data key this column reads
          const value = item[columnId as keyof TData];
          const field = col.field ?? 'input';
          const { fieldProps } = col;

          if (isCellHidden?.(item, columnId, index)) {
            return (
              <View
                key={columnId}
                flex={1}
                paddingHorizontal="1"
              />
            );
          }
          return (
            <View
              key={columnId}
              flex={1}
              paddingHorizontal="1">
              <DataTableCell
                value={value}
                onChange={(newValue) => {
                  handleCellChange(index, columnId, newValue);
                }}
                field={field}
                fieldProps={fieldProps}
                readOnly={readOnly}
                compact={compact}
                columnId={columnId}
                // oxlint-disable-next-line anti-slop/no-runtime-typeof -- ColumnDef header is a string or a render function; only a string is a label
                columnLabel={typeof col.header === 'string' ? col.header : undefined}
                rowIndex={index}
                rowData={item}
              />
            </View>
          );
        })}
        {rowDetail && (
          <View
            width={actionWidth}
            justifyContent="center"
            alignItems="center">
            <Detail
              row={item}
              rowIndex={index}
              columns={detailColumns}
              readOnly={readOnly}
              compact={compact}
              isCellHidden={isCellHidden}
              onCommit={(next, changed) => {
                handleRowDetailCommit(index, next, changed);
              }}
            />
          </View>
        )}
        {showDeleteRow && !readOnly && (
          <View
            width={actionWidth}
            justifyContent="center"
            alignItems="center">
            <Button
              chromeless
              compact={compact}
              onPress={() => {
                handleDeleteRow(index);
              }}
              disabled={!canDelete}
              hitSlop={knobProps.nestedControl.hitSlop}
              aria-label={withInterp(t('Delete row {{row}}', { row: index + 1 }), {
                row: index + 1,
              })}>
              <TrashIcon
                size={16}
                color={String(theme.red10?.val ?? 'currentColor')}
              />
            </Button>
          </View>
        )}
      </XStack>
    );
  };

  const renderSkeletonRows = () => (
    <YStack>
      {Array.from({ length: SKELETON_ROW_COUNT }, (_, rowIndex) => (
        <XStack
          key={`skeleton-${rowIndex}`}
          {...hairline.bottom}
          {...cellPad}
          alignItems="center">
          {showRowNumbers && (
            <View
              width={indexWidth}
              paddingHorizontal="1">
              <Skeleton
                variant="rounded"
                width={16}
                height={16}
              />
            </View>
          )}
          {columns.map((_col, colIndex) => (
            <View
              key={columnIds[colIndex]}
              flex={1}
              paddingHorizontal="1">
              <Skeleton
                variant="rounded"
                width="70%"
                height={16}
              />
            </View>
          ))}
          {rowDetail && <View width={actionWidth} />}
          {showDeleteRow && !readOnly && <View width={actionWidth} />}
        </XStack>
      ))}
    </YStack>
  );

  const renderEmpty = () => (
    <View
      padding="4"
      alignItems="center">
      <Text color="color10">{emptyMessage}</Text>
    </View>
  );

  const renderBody = () => {
    if (skeleton) {
      return renderSkeletonRows();
    }
    if (rows.length === 0) {
      return renderEmpty();
    }
    return (
      <FlashList
        keyboardShouldPersistTaps="handled"
        data={rows}
        renderItem={renderRow}
        drawDistance={200}
        keyExtractor={(item, index) => String(item.id ?? `row-${index}`)}
      />
    );
  };

  return (
    <YStack
      {...knobProps.surface}
      {...knobProps.borderRadiusNested}
      {...elevationShadow(knobProps.elevation)}
      overflow="hidden"
      accessibilityLabel={ariaLabel}
      aria-busy={skeleton || undefined}>
      {renderHeader()}
      {renderBody()}
      {showAddRow && !readOnly && !skeleton && (
        <XStack
          {...hairline.top}
          {...cellPad}>
          <Button
            chromeless
            compact={compact}
            onPress={handleAddRow}
            disabled={!canAddRow}
            icon={<PlusIcon size={16} />}>
            {t('Add Row')}
          </Button>
        </XStack>
      )}
    </YStack>
  );
};

export type { TableInputProps } from './table-input-shared';

export const TableInput = <TData extends DataTableData = DataTableData>(props: TableInputProps<TData>) => {
  // Generic JSX (`<TableInputInner<TData> …/>`) breaks one-dev's source
  // annotation transform; instantiate the type argument outside JSX instead.
  const Inner = TableInputInner<TData>;
  return (
    <TableInputShell
      {...props}
      Inner={Inner}
    />
  );
};
