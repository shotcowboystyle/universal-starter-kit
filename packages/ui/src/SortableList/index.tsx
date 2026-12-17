import {
  MIN_PRESS_TARGET,
  ensureKeyboardModalityTracking,
  keyboardFocusRingProps,
  useResolvedKnobs,
  wasKeyboardFocus,
} from '@repo/theme';
import { useCallback, useId, useRef, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { Text, View, XStack, YStack } from 'tamagui';
import type { TamaguiElement, YStackProps } from 'tamagui';

import { useTranslation } from '../shared/i18n';
import { LIFT_SCALE } from '../views/kanban-dnd';

import { SortableHandle, SortableHandleWell } from './SortableHandle';
import { useSortableRows } from './use-sortable-rows';
import type { SortableSession } from './use-sortable-rows';

export { SortableHandle, SortableHandleWell } from './SortableHandle';
export { SortableSessionProvider, useSortableRows } from './use-sortable-rows';
export type { SortableSession, UseSortableRowsOptions } from './use-sortable-rows';

export type SortableDisabledStyle = 'keepLabel' | 'dimWhole';

export type SortableListProps<T> = Omit<YStackProps, 'children' | 'onChange' | 'disabled' | 'aria-label'> & {
  items: T[];
  getId: (item: T, index: number) => string;
  getLabel: (item: T, index: number) => string;
  renderItem?: (item: T, index: number) => ReactNode;
  /** Canonical change: the reordered array. */
  onChange?: (next: T[]) => void;
  canReorder?: (item: T, index: number) => boolean;
  disabled?: boolean;
  readOnly?: boolean;
  disabledStyle?: SortableDisabledStyle;
  compact?: boolean;
  emptyMessage?: string;
  'aria-label'?: string;
};

const LIFT_SHADOW = {
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 10 },
  shadowOpacity: 0.15,
  shadowRadius: 20,
} as const;

const rowOpacity = (pointerLifted: boolean, dimWhole: boolean): number => {
  if (pointerLifted) {
    return 0.4;
  }
  return dimWhole ? 0.5 : 1;
};

const rowChromeProps = (pointerLifted: boolean, dimWhole: boolean) => ({
  opacity: rowOpacity(pointerLifted, dimWhole),
  backgroundColor: pointerLifted ? '$color1' : 'transparent',
  borderWidth: pointerLifted ? 1 : 0,
  borderStyle: pointerLifted ? ('dashed' as const) : ('solid' as const),
});

const SortableFlyRow = ({
  session,
  knobProps,
}: {
  session: SortableSession;
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
}) => (
  <View
    position="absolute"
    left={0}
    right={0}
    y={session.targetIndex * (session.size || MIN_PRESS_TARGET)}
    minHeight={MIN_PRESS_TARGET}
    alignItems="center"
    paddingLeft="$2"
    paddingRight="$3"
    backgroundColor="$color2"
    {...knobProps.borderRadius}
    borderWidth={1}
    borderColor="$borderColor"
    scale={LIFT_SCALE}
    {...LIFT_SHADOW}
    pointerEvents="none"
    zIndex={5}
    {...{ 'data-sortable-fly': session.id }}>
    <XStack
      alignItems="center"
      gap="$2"
      minHeight={MIN_PRESS_TARGET}>
      <SortableHandle
        label={session.label}
        itemId={session.id}
        dragging
      />
      <Text {...knobProps.body}>{session.label}</Text>
    </XStack>
  </View>
);

interface SortableRowProps<T> {
  item: T;
  index: number;
  sortable: ReturnType<typeof useSortableRows<T>>;
  rowKb: string | null;
  setRowKb: Dispatch<SetStateAction<string | null>>;
  onRowFocus: (id: string, index: number) => void;
  enabled: boolean;
  compact: boolean | undefined;
  disabledStyle: SortableDisabledStyle;
  renderItem: SortableListProps<T>['renderItem'];
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
}

const SortableRowLeading = ({
  canDrag,
  enabled,
  id,
  label,
  index,
  compact,
  dragging,
  sortable,
}: {
  canDrag: boolean;
  enabled: boolean;
  id: string;
  label: string;
  index: number;
  compact: boolean | undefined;
  dragging: boolean;
  sortable: Pick<ReturnType<typeof useSortableRows>, 'onHandlePointerDown' | 'onHandleKeyDown'>;
}) => {
  if (canDrag) {
    return (
      <SortableHandle
        label={label}
        itemId={id}
        compact={compact}
        dragging={dragging}
        onPointerDown={(e) => {
          sortable.onHandlePointerDown(index, e);
        }}
        onKeyDown={(e) => {
          sortable.onHandleKeyDown(index, e);
        }}
      />
    );
  }
  return enabled ? (
    <SortableHandleWell
      itemId={id}
      compact={compact}
    />
  ) : null;
};

const SortableRowLabel = ({
  knobProps,
  children,
}: {
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
  children: string;
}) => (
  <Text
    {...knobProps.body}
    color="$color12"
    numberOfLines={1}
    flex={1}>
    {children}
  </Text>
);

const SortableRow = <T,>(allProps: SortableRowProps<T>) => {
  const { item, index, sortable, rowKb, setRowKb, onRowFocus, enabled, compact, disabledStyle, renderItem, knobProps } =
    allProps;
  const id = sortable.ids[index];
  const label = sortable.labels[index];
  const canDrag = sortable.rowEnabled(index);
  const isSource = sortable.session?.id === id;
  const isKbFocus = rowKb === id && !sortable.session;
  const dimWhole = !canDrag && disabledStyle === 'dimWhole';
  const pointerLifted = isSource && sortable.session?.mode === 'pointer';
  const rowHostProps = {
    ...(isKbFocus ? keyboardFocusRingProps : { outlineWidth: 0 }),
    'data-sortable-row': id,
    'aria-disabled': canDrag ? undefined : true,
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      sortable.onRowKeyDown(index, e);
    },
    onFocus: () => {
      onRowFocus(id, index);
    },
    onBlur: () => {
      setRowKb((cur) => (cur === id ? null : cur));
    },
  };
  const tabIndex = canDrag || !enabled ? 0 : -1;
  return (
    <XStack
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui XStack is not an <li>; role carries the listitem semantics on web and native
      role="listitem"
      tabIndex={tabIndex}
      minHeight={MIN_PRESS_TARGET}
      alignItems="center"
      gap="$2"
      paddingLeft="$2"
      paddingRight="$3"
      {...rowChromeProps(pointerLifted, dimWhole)}
      borderColor="$color7"
      y={sortable.translateForIndex(index)}
      hoverStyle={{ backgroundColor: '$color3' }}
      {...rowHostProps}>
      <SortableRowLeading
        canDrag={canDrag}
        enabled={enabled}
        id={id}
        label={label}
        index={index}
        compact={compact}
        dragging={isSource}
        sortable={sortable}
      />
      <XStack
        flex={1}
        minWidth={0}
        alignItems="center"
        opacity={dimWhole ? 1 : undefined}>
        {renderItem ? renderItem(item, index) : <SortableRowLabel knobProps={knobProps}>{label}</SortableRowLabel>}
      </XStack>
    </XStack>
  );
};

export const SortableList = <T,>(allProps: SortableListProps<T>) => {
  const {
    items,
    getId,
    getLabel,
    renderItem,
    onChange,
    canReorder,
    disabled,
    readOnly,
    disabledStyle = 'keepLabel',
    compact,
    emptyMessage: emptyMessageProp,
    'aria-label': ariaLabel,
    ...stackProps
  } = allProps;
  const { t } = useTranslation();
  const emptyMessage = emptyMessageProp ?? t('No rows yet');
  const { knobProps } = useResolvedKnobs({ compact });
  const listId = useId();
  const containerRef = useRef<HTMLElement | null>(null);
  const setContainer = useCallback((node: TamaguiElement | null) => {
    // HTMLElement is undefined on native, where there is no DOM container to measure.
    containerRef.current = typeof HTMLElement !== 'undefined' && node instanceof HTMLElement ? node : null;
  }, []);
  const enabled = !disabled && !readOnly && !!onChange;
  const [rowKb, setRowKb] = useState<string | null>(null);
  if (typeof document !== 'undefined') {
    ensureKeyboardModalityTracking();
  }

  const sortable = useSortableRows({
    items,
    getId,
    getLabel,
    canReorder,
    onChange,
    enabled,
    containerRef,
  });

  const onRowFocus = useCallback(
    (id: string, index: number) => {
      sortable.setFocusedIndex(index);
      if (wasKeyboardFocus()) {
        setRowKb(id);
      }
    },
    [sortable],
  );

  return (
    <YStack
      ref={setContainer}
      {...knobProps.surface}
      {...knobProps.borderRadius}
      overflow="hidden"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Tamagui YStack is not an <ul>; role carries the list semantics on web and native
      role="list"
      aria-label={ariaLabel}
      id={listId}
      {...stackProps}>
      {items.length === 0 ? (
        <YStack
          minHeight={88}
          alignItems="center"
          justifyContent="center"
          opacity={0.5}>
          <Text
            {...knobProps.body}
            color="$color11">
            {emptyMessage}
          </Text>
        </YStack>
      ) : (
        items.map((item, index) => (
          <SortableRow
            key={sortable.ids[index]}
            item={item}
            index={index}
            sortable={sortable}
            rowKb={rowKb}
            setRowKb={setRowKb}
            onRowFocus={onRowFocus}
            enabled={enabled}
            compact={compact}
            disabledStyle={disabledStyle}
            renderItem={renderItem}
            knobProps={knobProps}
          />
        ))
      )}

      {sortable.session?.mode === 'keyboard' ? (
        <SortableFlyRow
          session={sortable.session}
          knobProps={knobProps}
        />
      ) : null}

      {enabled ? (
        <View
          position="absolute"
          width={1}
          height={1}
          overflow="hidden"
          opacity={0}
          pointerEvents="none"
          {...sortable.liveProps}>
          <Text>{sortable.announcement}</Text>
        </View>
      ) : null}
    </YStack>
  );
};
