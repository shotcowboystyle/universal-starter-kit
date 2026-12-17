import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { Text, XStack, YStack } from 'tamagui';

import {
  ColorsDemo,
  DismissAndDisabledSections,
  DismissibleDemo,
  DismissibleSizesDemo,
  DisabledDemo,
  FilledGhostOutlinedSection,
  FilterDemo,
  SelectedDemo,
  SizesDemo,
  VariantsDemo,
  WithIconDemo,
} from './chip-story-demos';

import { Chip } from './index';

const meta: Meta<typeof Chip> = {
  title: 'Forms/Chip',
  component: Chip,
  parameters: {
    status: { type: 'stable' },
    docs: {
      description: {
        component:
          'Forms chip (`data-mp-chip`): solid / subtle / outline (filled / outlined / ghost aliases), semantic color, selected fill, leading icon, dismiss, optional stacked-group corners. Distinct from Components/Chip.',
      },
    },
  },
};
export default meta;

type Story = StoryObj<typeof Chip>;

export const Default: Story = {
  name: 'Main',
  render: () => <Chip>Default Chip</Chip>,
};

export const Variants: Story = {
  render: () => (
    <VariantsDemo
      Chip={Chip}
      variants={['subtle', 'solid', 'outline']}
    />
  ),
};

export const Colors: Story = {
  render: () => (
    <ColorsDemo
      Chip={Chip}
      variants={['subtle', 'outline', 'solid']}
    />
  ),
};

export const Sizes: Story = {
  render: () => <SizesDemo Chip={Chip} />,
};

export const Selected: Story = {
  render: () => (
    <SelectedDemo
      Chip={Chip}
      outlined="outline"
    />
  ),
};

export const Filter: Story = {
  render: () => (
    <FilterDemo
      Chip={Chip}
      outlined="outline"
    />
  ),
};

export const WithIcon: Story = {
  render: () => (
    <WithIconDemo
      Chip={Chip}
      filled="solid"
    />
  ),
};

export const Dismissible: Story = {
  render: () => <DismissibleDemo Chip={Chip} />,
};

export const DismissibleSizes: Story = {
  render: () => <DismissibleSizesDemo Chip={Chip} />,
};

export const Disabled: Story = {
  render: () => <DisabledDemo Chip={Chip} />,
};

/** stacked-group corners — forms Chip only; Components/Chip has no groupPosition. */
export const Grouped: Story = {
  render: () => (
    <XStack>
      <Chip
        groupPosition="first"
        variant="outline">
        First
      </Chip>
      <Chip
        groupPosition="middle"
        variant="outline">
        Middle
      </Chip>
      <Chip
        groupPosition="last"
        variant="outline">
        Last
      </Chip>
    </XStack>
  ),
};

export const AllStates: Story = {
  render: () => (
    <YStack gap="$6">
      <YStack gap="$2">
        <Text fontWeight="400">Variants</Text>
        <XStack
          gap="$2"
          flexWrap="wrap">
          <Chip variant="solid">Solid</Chip>
          <Chip variant="subtle">Subtle</Chip>
          <Chip variant="outline">Outline</Chip>
        </XStack>
      </YStack>
      <FilledGhostOutlinedSection
        Chip={Chip}
        title="Aliases"
      />
      <DismissAndDisabledSections Chip={Chip} />
    </YStack>
  ),
};
