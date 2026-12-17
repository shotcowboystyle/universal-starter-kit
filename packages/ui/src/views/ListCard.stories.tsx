/**
 * ListCard — link card / Polaris resource list / Grafana table-lite.
 */

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { YStack } from 'tamagui';

import { ListCard } from './Dashboard';
import { shortcutsListConfig } from './dashboard-story-fixtures';

const meta: Meta<typeof ListCard> = {
  title: 'Components/ListCard',
  component: ListCard,
  parameters: {
    status: { type: 'stable' },
    docs: {
      description: {
        component: 'Dashboard list widget: a titled card of clickable rows with optional meta.',
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof ListCard>;

export const Main: Story = {
  name: 'Main',
  args: {
    config: shortcutsListConfig,
  },
  render: (args) => (
    <YStack
      width={320}
      padding="$4">
      <ListCard {...args} />
    </YStack>
  ),
};
