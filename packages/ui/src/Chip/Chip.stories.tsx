import { LightningIcon, TagIcon } from '@phosphor-icons/react';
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
} from '@repo/forms/src/Chip/chip-story-demos.tsx';
import { action } from '@repo/storybook';
import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { Text, XStack, YStack } from 'tamagui';

import { Chip } from './index';

const noop = (): void => undefined;

const meta: Meta<typeof Chip> = {
  title: 'Components/Chip',
  component: Chip,
  parameters: {
    status: { type: 'stable' },
    docs: {
      description: {
        component:
          'Catalog chip: filled / outlined / ghost (solid / outline / subtle aliases), semantic color, selected fill, leading icon, dismiss. Keyboard ring on the pill; dismiss ring on the glyph.',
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
      variants={['filled', 'ghost', 'outlined']}
    />
  ),
};

export const Colors: Story = {
  render: () => (
    <ColorsDemo
      Chip={Chip}
      variants={['ghost', 'outlined', 'filled']}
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
      outlined="outlined"
    />
  ),
};

export const Filter: Story = {
  render: () => (
    <FilterDemo
      Chip={Chip}
      outlined="outlined"
    />
  ),
};

export const WithIcon: Story = {
  render: () => (
    <WithIconDemo
      Chip={Chip}
      filled="filled"
    />
  ),
};

export const Dismissible: Story = {
  render: () => <DismissibleDemo Chip={Chip} />,
};

/**
 * Long labels beside the dismiss affordance: on hover the dismiss ring
 * paints at glyph scale INSIDE its reserved slot, so it never covers the
 * label's trailing glyphs (the pre-fix 44px press-target paint did). The
 * press target still measures the full 44px floor — it just stays
 * transparent.
 */
export const LongLabelDismiss: Story = {
  render: () => (
    <YStack
      gap="$3"
      maxWidth={480}>
      <XStack
        gap="$2"
        flexWrap="wrap">
        <Chip onDismiss={() => action('onDismiss')('characterization')}>Characterization requirements</Chip>
        <Chip
          onDismiss={() => action('onDismiss')('Tamagui')}
          color="purple">
          Tamagui
        </Chip>
      </XStack>
      <XStack
        gap="$2"
        flexWrap="wrap">
        <Chip
          onDismiss={() => action('onDismiss')('long-blue')}
          color="blue"
          size="$5"
          maxWidth={220}>
          Extraordinarily long chip label
        </Chip>
        <Chip
          onDismiss={() => action('onDismiss')('tiny')}
          size="$2">
          Minimum
        </Chip>
      </XStack>
    </YStack>
  ),
};

/**
 * Dismiss ✕ across every size token: the ✕ box is the pill's end-cap square,
 * so its gap to the chip's right edge equals its gap to top and bottom at
 * each size (the optical-centering regression pinned by the Chip spec).
 */
export const DismissibleSizes: Story = {
  render: () => <DismissibleSizesDemo Chip={Chip} />,
};

export const Disabled: Story = {
  render: () => <DisabledDemo Chip={Chip} />,
};

export const AllStates: Story = {
  render: () => (
    <YStack gap="$6">
      <FilledGhostOutlinedSection
        Chip={Chip}
        title="Variants"
      />

      <YStack gap="$2">
        <Text fontWeight="400">Colors (ghost)</Text>
        <XStack
          gap="$2"
          flexWrap="wrap">
          <Chip color="gray">Gray</Chip>
          <Chip color="red">Red</Chip>
          <Chip color="green">Green</Chip>
          <Chip color="blue">Blue</Chip>
          <Chip color="yellow">Yellow</Chip>
          <Chip color="orange">Orange</Chip>
          <Chip color="purple">Purple</Chip>
        </XStack>
      </YStack>

      <YStack gap="$2">
        <Text fontWeight="400">Sizes</Text>
        <XStack
          gap="$2"
          alignItems="center">
          <Chip size="$2">$2</Chip>
          <Chip size="$3">$3</Chip>
          <Chip size="$4">$4</Chip>
          <Chip size="$5">$5</Chip>
        </XStack>
      </YStack>

      <YStack gap="$2">
        <Text fontWeight="400">Selected</Text>
        <XStack
          gap="$2"
          flexWrap="wrap">
          <Chip
            variant="outlined"
            selected={false}
            onPress={noop}>
            Idle
          </Chip>
          <Chip
            variant="outlined"
            selected
            onPress={noop}>
            Selected
          </Chip>
          <Chip
            variant="outlined"
            selected
            onPress={noop}
            color="blue">
            Blue
          </Chip>
        </XStack>
      </YStack>

      <YStack gap="$2">
        <Text fontWeight="400">Icon</Text>
        <XStack
          gap="$2"
          flexWrap="wrap">
          <Chip icon={<TagIcon />}>Tagged</Chip>
          <Chip
            icon={<LightningIcon />}
            color="yellow"
            variant="filled">
            Electric
          </Chip>
          <Chip
            icon={<TagIcon />}
            onDismiss={() => action('dismiss')()}
            color="purple">
            Removable
          </Chip>
        </XStack>
      </YStack>

      <DismissAndDisabledSections Chip={Chip} />
    </YStack>
  ),
};
