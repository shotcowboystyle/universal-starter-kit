import { hairlineWidth, radiusClassProps, useResolvedKnobs } from '@repo/theme';
import { ListItem, Text, XStack, YStack } from 'tamagui';

import { useAsyncCount } from '../layouts/AsyncBoundary';

import { isNonEmpty } from './guards';
import type { KanbanBaseProps, KanbanColumn } from './kanban-shared';

/** Column header row: color dot, title, async count and the per-column actions slot. */
export const KanbanColumnHeader = <T,>({
  column,
  renderColumnActions,
}: {
  column: KanbanColumn<T>;
  renderColumnActions: KanbanBaseProps<T>['renderColumnActions'];
}) => {
  const { knobProps } = useResolvedKnobs();
  // Hide column counts when a parent AsyncBoundary is in error.
  const itemCount = useAsyncCount(column.items.length);
  return (
    <ListItem
      title={column.title}
      icon={
        isNonEmpty(column.color) ? (
          <YStack
            {...radiusClassProps('R-PILL', 'Kanban column dot')}
            width={8}
            height={8}
            borderRadius={4}
            backgroundColor={column.color}
            data-kanban-column-dot
          />
        ) : undefined
      }
      iconAfter={
        itemCount !== undefined || renderColumnActions ? (
          <XStack
            alignItems="center"
            {...knobProps.gap}>
            {itemCount !== undefined && (
              <Text
                color={knobProps.textAccentColor}
                {...knobProps.label}
                {...knobProps.textWeight}
                data-async-count>
                {itemCount}
              </Text>
            )}
            {renderColumnActions?.(column)}
          </XStack>
        ) : undefined
      }
      size={knobProps.sizeToken}
      borderBottomWidth={hairlineWidth}
      borderBottomColor="border-color"
    />
  );
};
