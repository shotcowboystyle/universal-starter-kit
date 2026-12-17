import { useResolvedKnobs } from '@repo/theme';
import type { Meta } from '@storybook/react-native-web-vite';
import { useState } from 'react';
import { YStack, XStack, Text } from 'tamagui';

import { ColumnHeaderFilter } from './index';
import type { ColumnFilterType, ColumnFilterValue } from './index';

const meta: Meta = {
  title: 'Table/ColumnHeaderFilter',
  component: ColumnHeaderFilter,
  parameters: {
    status: { type: 'stable' },
  },
};

export default meta;

const columnLabel = (columnType: ColumnFilterType) => (columnType === 'number' ? 'Amount' : 'Invoice');

const describeFilter = (filter?: ColumnFilterValue) =>
  filter ? `Applied: ${filter.operator} ${filter.value ?? ''}` : 'No filter applied';

const ControlledColumn = ({
  initiallyFiltered,
  columnType = 'text',
}: {
  initiallyFiltered?: boolean;
  columnType?: ColumnFilterType;
}) => {
  const label = columnLabel(columnType);
  const { knobProps } = useResolvedKnobs();
  const [filter, setFilter] = useState<ColumnFilterValue | undefined>(
    initiallyFiltered ? { operator: 'contains', value: 'corp' } : undefined,
  );
  return (
    <YStack
      {...knobProps.panelPadding}
      {...knobProps.gap}>
      <XStack
        alignItems="center"
        {...knobProps.gap}>
        <Text {...knobProps.label}>{label}</Text>
        <ColumnHeaderFilter
          columnId="invoice"
          columnLabel={label}
          columnType={columnType}
          filterValue={filter}
          isFiltered={filter !== undefined}
          onFilterChange={setFilter}
        />
      </XStack>
      <Text
        {...knobProps.body}
        aria-live="polite">
        {describeFilter(filter)}
      </Text>
    </YStack>
  );
};

export const Default = {
  name: 'Main',
  render: () => <ControlledColumn />,
};

export const Filtered = {
  render: () => <ControlledColumn initiallyFiltered />,
};

export const NumberColumn = {
  render: () => <ControlledColumn columnType="number" />,
};
