import { PushPinIcon, PushPinSlashIcon, ArrowCounterClockwiseIcon } from '@phosphor-icons/react';
import { Button } from '@repo/forms';
import { action } from '@repo/storybook';
import { formatCurrency, useResolvedKnobs } from '@repo/theme';
import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import type { Header } from '@tanstack/react-table';
import { useState } from 'react';
import { Card, H3, Paragraph, ScrollView, Separator, Text, View, XStack, YStack } from 'tamagui';

import { seededRandom } from '../story-fixtures/seeded-random';

import { DataTableColumnPinning, useColumnPinning } from './index';

interface Person {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  department: string;
  role: string;
  salary: number;
  startDate: string;
  status: 'active' | 'inactive' | 'pending';
  performance: number;
}

const PLAIN_BG = '$background';

const performanceColor = (value: number): string => {
  if (value > 70) {
    return '$green10';
  }
  return value > 40 ? '$yellow10' : '$red10';
};

const statusColor = (status: Person['status']): string => {
  if (status === 'active') {
    return '$green10';
  }
  return status === 'inactive' ? '$red10' : '$yellow10';
};

const pinnedTint = (
  isPinnedLeft: boolean,
  isPinnedRight: boolean,
  tints: { left: string; right: string; none: string },
): string => {
  if (isPinnedLeft) {
    return tints.left;
  }
  return isPinnedRight ? tints.right : tints.none;
};

const generateData = (count: number): Person[] => {
  const departments = ['Engineering', 'Sales', 'Marketing', 'HR', 'Finance'];
  const roles = ['Manager', 'Senior', 'Junior', 'Lead', 'Intern'];
  const statuses: ('active' | 'inactive' | 'pending')[] = ['active', 'inactive', 'pending'];
  const random = seededRandom(0x5e_ed);

  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    firstName: `First${i + 1}`,
    lastName: `Last${i + 1}`,
    email: `user${i + 1}@example.com`,
    department: departments[i % departments.length],
    role: roles[i % roles.length],
    salary: 50_000 + Math.floor(random() * 100_000),
    startDate: new Date(2020 + (i % 4), i % 12, (i % 28) + 1).toISOString().split('T')[0],
    status: statuses[i % statuses.length],
    performance: Math.floor(random() * 100),
  }));
};

const defaultData = generateData(50);
const columnHelper = createColumnHelper<Person>();

/**
 * Mini performance track. A component rather than an inline cell renderer so
 * the track's radius can follow the knob (LC-60): the previous pinned `$2`
 * outlived `borderRadius:none` on an 8px-tall bar, which reads as an
 * undeclared knob-immune shape.
 */
const PerformanceBar = ({ value }: { value: number }) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <XStack
      alignItems="center"
      gap="$2">
      <View
        backgroundColor="$gray5"
        height={8}
        flex={1}
        {...knobProps.containerRadius}
        overflow="hidden">
        <View
          backgroundColor={performanceColor(value)}
          height="100%"
          width={`${value}%`}
        />
      </View>
      <Text fontSize="$1">{value}%</Text>
    </XStack>
  );
};

const defaultColumns = [
  columnHelper.accessor('id', {
    header: 'ID',
    cell: (info) => info.getValue(),
    size: 60,
  }),
  columnHelper.accessor('firstName', {
    header: 'First Name',
    cell: (info) => info.getValue(),
  }),
  columnHelper.accessor('lastName', {
    header: 'Last Name',
    cell: (info) => info.getValue(),
  }),
  columnHelper.accessor('email', {
    header: 'Email',
    cell: (info) => info.getValue(),
    size: 200,
  }),
  columnHelper.accessor('department', {
    header: 'Department',
    cell: (info) => info.getValue(),
  }),
  columnHelper.accessor('role', {
    header: 'Role',
    cell: (info) => info.getValue(),
  }),
  columnHelper.accessor('salary', {
    header: 'Salary',
    cell: (info) => formatCurrency(info.getValue(), { symbol: '$', fractionDigits: 'auto' }),
  }),
  columnHelper.accessor('startDate', {
    header: 'Start Date',
    cell: (info) => info.getValue(),
  }),
  columnHelper.accessor('status', {
    header: 'Status',
    cell: (info) => <Text color={statusColor(info.getValue())}>{info.getValue()}</Text>,
  }),
  columnHelper.accessor('performance', {
    header: 'Performance',
    cell: (info) => <PerformanceBar value={info.getValue()} />,
  }),
];

const meta: Meta<typeof DataTableColumnPinning> = {
  title: 'Table/DataTableColumnPinning',
  component: DataTableColumnPinning as any,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

type Pinning = ReturnType<typeof DataTableColumnPinning<Person>>;
type PinSide = 'left' | 'right';

const PIN_SIDE_LABEL: Record<PinSide, string> = { left: 'Pin Left', right: 'Pin Right' };

const PinSideIconButton = ({
  side,
  columnId,
  headerLabel,
  pinning,
}: {
  side: PinSide;
  columnId: string;
  headerLabel: string;
  pinning: Pinning;
}) => {
  const isActive = pinning.getPinPosition(columnId) === side;
  return (
    <Button
      size="$1"
      icon={isActive ? PushPinSlashIcon : PushPinIcon}
      onPress={() => {
        pinning.togglePin(columnId, side);
      }}
      disabled={!pinning.isPinned(columnId) && !pinning.canPin(side)}
      circular
      aria-label={isActive ? `Unpin ${headerLabel} column` : `Pin ${headerLabel} column ${side}`}
    />
  );
};

const PinHeaderCell = ({ header, pinning }: { header: Header<Person, unknown>; pinning: Pinning }) => {
  const columnId = header.column.id;
  const isPinned = pinning.isPinned(columnId);
  const { header: columnHeader } = header.column.columnDef;
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- TanStack's header is a string | render-function union; typeof is its discriminant
  const headerLabel = typeof columnHeader === 'string' ? columnHeader : columnId;

  return (
    <View
      width={header.getSize()}
      padding="$2"
      borderRightWidth={1}
      borderColor="$borderColor"
      backgroundColor={isPinned ? '$gray3' : PLAIN_BG}>
      <XStack
        alignItems="center"
        justifyContent="space-between">
        <Text fontWeight="bold">{flexRender(columnHeader, header.getContext())}</Text>
        <XStack gap="$1">
          <PinSideIconButton
            side="left"
            columnId={columnId}
            headerLabel={headerLabel}
            pinning={pinning}
          />
          <PinSideIconButton
            side="right"
            columnId={columnId}
            headerLabel={headerLabel}
            pinning={pinning}
          />
        </XStack>
      </XStack>
      {isPinned && (
        <Text
          fontSize="$1"
          color="$gray10">
          Pinned: {pinning.getPinPosition(columnId)}
        </Text>
      )}
    </View>
  );
};

const BasicPinningExample = () => {
  // oxlint-disable-next-line react/hook-use-state -- rows are a first-render snapshot and never update
  const [data] = useState(defaultData);

  // oxlint-disable-next-line react/incompatible-library -- story harness; TanStack's mutable table instance is the API under demo
  const table = useReactTable({
    data,
    columns: defaultColumns,
    getCoreRowModel: getCoreRowModel(),
    columnResizeMode: 'onChange',
  });

  const pinning = DataTableColumnPinning({
    table,
    onPinChange: action('onPinChange'),
  });

  return (
    <YStack
      padding="$4"
      gap="$4"
      height="100vh">
      <Card>
        <Card.Header>
          <H3>Column Pinning Example</H3>
          <Paragraph>Click the pin icons to pin/unpin columns to left or right</Paragraph>
        </Card.Header>

        <Separator />

        <XStack
          padding="$4"
          gap="$2"
          flexWrap="wrap">
          <Text>Pinned Left: {pinning.pinnedLeftColumns.length}</Text>
          <Text>|</Text>
          <Text>Pinned Right: {pinning.pinnedRightColumns.length}</Text>
          <Text>|</Text>
          <Text>Scrollable: {pinning.scrollableColumns.length}</Text>
        </XStack>
      </Card>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator>
        <YStack>
          <XStack
            borderBottomWidth={1}
            borderColor="$borderColor">
            {table.getHeaderGroups().map((headerGroup) => (
              <XStack key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <PinHeaderCell
                    key={header.id}
                    header={header}
                    pinning={pinning}
                  />
                ))}
              </XStack>
            ))}
          </XStack>

          {table
            .getRowModel()
            .rows.slice(0, 10)
            .map((row) => (
              <XStack
                key={row.id}
                borderBottomWidth={1}
                borderColor="$borderColor">
                {row.getVisibleCells().map((cell) => {
                  const isPinned = pinning.isPinned(cell.column.id);

                  return (
                    <View
                      key={cell.id}
                      width={cell.column.getSize()}
                      padding="$2"
                      borderRightWidth={1}
                      borderColor="$borderColor"
                      backgroundColor={isPinned ? '$gray2' : PLAIN_BG}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </View>
                  );
                })}
              </XStack>
            ))}
        </YStack>
      </ScrollView>
    </YStack>
  );
};

export const Basic: Story = {
  name: 'Main',
  render: () => <BasicPinningExample />,
};

type PinnedState = ReturnType<typeof useColumnPinning<Person>>['pinnedState'];

interface AdvancedPinProps {
  pinnedState: PinnedState;
  pinColumn: (columnId: string, position: PinSide) => void;
  unpinColumn: (columnId: string) => void;
}

const AdvancedPinActions = ({
  columnId,
  pinnedState,
  pinColumn,
  unpinColumn,
}: AdvancedPinProps & { columnId: string }) => (
  <XStack gap="$1">
    {!pinnedState.left.includes(columnId) && (
      <Button
        size="$1"
        onPress={() => {
          pinColumn(columnId, 'left');
        }}
        disabled={pinnedState.left.length >= 3}
        {...({ fontSize: '$1' } as any)}>
        Pin Left
      </Button>
    )}
    {!pinnedState.right.includes(columnId) && (
      <Button
        size="$1"
        onPress={() => {
          pinColumn(columnId, 'right');
        }}
        disabled={pinnedState.right.length >= 3}
        {...({ fontSize: '$1' } as any)}>
        Pin Right
      </Button>
    )}
    {[...pinnedState.left, ...pinnedState.right].includes(columnId) && (
      <Button
        size="$1"
        onPress={() => {
          unpinColumn(columnId);
        }}
        {...({ fontSize: '$1', color: '$red10' } as any)}>
        Unpin
      </Button>
    )}
  </XStack>
);

const AdvancedHeaderCell = ({ header, ...pinProps }: AdvancedPinProps & { header: Header<Person, unknown> }) => (
  <View
    width={header.getSize()}
    padding="$3"
    borderRightWidth={1}
    borderColor="$borderColor"
    backgroundColor={pinnedTint(
      pinProps.pinnedState.left.includes(header.column.id),
      pinProps.pinnedState.right.includes(header.column.id),
      { left: '$blue3', right: '$purple3', none: '$gray3' },
    )}>
    <YStack gap="$1">
      <Text
        fontWeight="bold"
        fontSize="$3">
        {flexRender(header.column.columnDef.header, header.getContext())}
      </Text>
      <AdvancedPinActions
        columnId={header.column.id}
        {...pinProps}
      />
    </YStack>
  </View>
);

const AdvancedPinningExample = () => {
  // oxlint-disable-next-line react/hook-use-state -- rows are a first-render snapshot and never update
  const [data] = useState(defaultData);

  // oxlint-disable-next-line react/incompatible-library -- story harness; TanStack's mutable table instance is the API under demo
  const table = useReactTable({
    data,
    columns: defaultColumns,
    getCoreRowModel: getCoreRowModel(),
  });

  const { pinnedState, pinColumn, unpinColumn, resetPinning } = useColumnPinning(table, {
    maxPinnedColumns: 3,
    initialPinnedColumns: {
      left: ['id', 'firstName'],
      right: ['status'],
    },
  });

  return (
    <YStack
      padding="$4"
      gap="$4"
      height="100vh">
      <Card>
        <Card.Header>
          <H3>Advanced Column Pinning</H3>
          <Paragraph>Using the useColumnPinning hook with initial pinned columns</Paragraph>
        </Card.Header>

        <Separator />

        <XStack
          padding="$4"
          gap="$2"
          alignItems="center">
          <Button
            icon={ArrowCounterClockwiseIcon}
            onPress={resetPinning}
            size="$3">
            Reset Pinning
          </Button>

          <Separator vertical />

          <YStack>
            <Text fontSize="$2">Left: {pinnedState.left.join(', ') || 'None'}</Text>
            <Text fontSize="$2">Right: {pinnedState.right.join(', ') || 'None'}</Text>
          </YStack>
        </XStack>
      </Card>

      <Card flex={1}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator>
          <YStack minWidth="100%">
            <XStack
              backgroundColor="$gray3"
              borderBottomWidth={2}
              borderColor="$borderColor">
              {table.getHeaderGroups().map((headerGroup) => (
                <XStack key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <AdvancedHeaderCell
                      key={header.id}
                      header={header}
                      pinnedState={pinnedState}
                      pinColumn={pinColumn}
                      unpinColumn={unpinColumn}
                    />
                  ))}
                </XStack>
              ))}
            </XStack>

            <ScrollView maxHeight={400}>
              {table.getRowModel().rows.map((row) => (
                <XStack
                  key={row.id}
                  borderBottomWidth={1}
                  borderColor="$borderColor"
                  hoverStyle={{ backgroundColor: '$gray2' }}>
                  {row.getVisibleCells().map((cell) => {
                    const isPinnedLeft = pinnedState.left.includes(cell.column.id);
                    const isPinnedRight = pinnedState.right.includes(cell.column.id);

                    return (
                      <View
                        key={cell.id}
                        width={cell.column.getSize()}
                        padding="$2"
                        borderRightWidth={1}
                        borderColor="$borderColor"
                        backgroundColor={pinnedTint(isPinnedLeft, isPinnedRight, {
                          left: '$blue1',
                          right: '$purple1',
                          none: PLAIN_BG,
                        })}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </View>
                    );
                  })}
                </XStack>
              ))}
            </ScrollView>
          </YStack>
        </ScrollView>
      </Card>
    </YStack>
  );
};

export const Advanced: Story = {
  render: () => <AdvancedPinningExample />,
};

const MaxPinnedSideButton = ({ side, columnId, pinning }: { side: PinSide; columnId: string; pinning: Pinning }) => (
  <Button
    size="$2"
    onPress={() => {
      pinning.togglePin(columnId, side);
    }}
    disabled={!pinning.isPinned(columnId) && !pinning.canPin(side)}>
    {pinning.getPinPosition(columnId) === side ? 'Unpin' : PIN_SIDE_LABEL[side]}
  </Button>
);

const MaxPinnedRow = ({ columnId, pinning }: { columnId: string; pinning: Pinning }) => (
  <XStack
    alignItems="center"
    justifyContent="space-between"
    padding="$2"
    borderRadius="$2"
    backgroundColor={pinning.isPinned(columnId) ? '$blue3' : '$gray2'}>
    <Text>{columnId}</Text>
    <XStack gap="$2">
      <MaxPinnedSideButton
        side="left"
        columnId={columnId}
        pinning={pinning}
      />
      <MaxPinnedSideButton
        side="right"
        columnId={columnId}
        pinning={pinning}
      />
    </XStack>
  </XStack>
);

const MaxPinnedColumnsExample = () => {
  // oxlint-disable-next-line react/hook-use-state -- rows are a first-render snapshot and never update
  const [data] = useState(defaultData.slice(0, 10));
  // oxlint-disable-next-line react/incompatible-library -- story harness; TanStack's mutable table instance is the API under demo
  const table = useReactTable({
    data,
    columns: defaultColumns.slice(0, 6),
    getCoreRowModel: getCoreRowModel(),
  });

  const pinning = DataTableColumnPinning({
    table,
    maxPinnedColumns: 2,
    onPinChange: action('onPinChange'),
  });

  return (
    <YStack
      padding="$4"
      gap="$4">
      <Card>
        <Card.Header>
          <H3>Max Pinned Columns (Limited to 2)</H3>
          <Paragraph>Only 2 columns can be pinned at a time</Paragraph>
        </Card.Header>
      </Card>

      <Card>
        <YStack
          padding="$4"
          gap="$2">
          {table.getAllColumns().map((column) => (
            <MaxPinnedRow
              key={column.id}
              columnId={column.id}
              pinning={pinning}
            />
          ))}
        </YStack>

        <Separator />

        <XStack
          padding="$4"
          gap="$4">
          <Text>Left: {pinning.pinnedLeftColumns.length}/2</Text>
          <Text>Right: {pinning.pinnedRightColumns.length}/2</Text>
        </XStack>
      </Card>
    </YStack>
  );
};

export const MaxPinnedColumns: Story = {
  render: () => <MaxPinnedColumnsExample />,
};

const DisabledPinningExample = () => {
  // oxlint-disable-next-line react/hook-use-state -- rows are a first-render snapshot and never update
  const [data] = useState(defaultData.slice(0, 5));
  // oxlint-disable-next-line react/incompatible-library -- story harness; TanStack's mutable table instance is the API under demo
  const table = useReactTable({
    data,
    columns: defaultColumns.slice(0, 4),
    getCoreRowModel: getCoreRowModel(),
  });

  const pinning = DataTableColumnPinning({
    table,
    allowPinning: false,
  });

  return (
    <YStack
      padding="$4"
      gap="$4">
      <Card>
        <Card.Header>
          <H3>Disabled Column Pinning</H3>
          <Paragraph>Column pinning is disabled in this example</Paragraph>
        </Card.Header>
      </Card>

      <Card>
        <YStack padding="$4">
          <Text color="$gray10">Pin buttons are not rendered when allowPinning is false</Text>
          {table.getAllColumns().map((column) => (
            <XStack
              key={column.id}
              alignItems="center"
              justifyContent="space-between"
              padding="$3"
              borderBottomWidth={1}
              borderColor="$borderColor">
              <Text>{column.id}</Text>
              <pinning.PinButton columnId={column.id} />
            </XStack>
          ))}
        </YStack>
      </Card>
    </YStack>
  );
};

export const DisabledPinning: Story = {
  render: () => <DisabledPinningExample />,
};
