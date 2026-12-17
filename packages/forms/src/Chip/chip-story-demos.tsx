/**
 * Story demos shared by the forms Chip and the ui Chip stories. Each demo takes
 * the Chip under test so both stories render the same scenes against their own
 * component (the two Chips are deliberately parallel implementations).
 */

import { CheckIcon, LightningIcon, TagIcon } from '@phosphor-icons/react';
import { action } from '@repo/storybook';
import type { ComponentType, ReactNode } from 'react';
import { useState } from 'react';
import { Text, XStack, YStack } from 'tamagui';

import type { ChipColor, ChipSize } from './index';

export type DemoVariant = 'solid' | 'subtle' | 'outline' | 'filled' | 'outlined' | 'ghost';

export interface DemoChipProps {
  children: ReactNode;
  variant?: DemoVariant;
  color?: ChipColor;
  size?: ChipSize;
  selected?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  onPress?: () => void;
  onDismiss?: () => void;
}

export type DemoChip = ComponentType<DemoChipProps>;

interface ChipDemoProps {
  Chip: DemoChip;
}

interface VariantsDemoProps extends ChipDemoProps {
  variants: readonly DemoVariant[];
}

const COLORS: ChipColor[] = ['gray', 'red', 'green', 'blue', 'yellow', 'orange', 'purple'];
const SIZES: ChipSize[] = ['$2', '$3', '$4', '$5'];

const noop = (): void => undefined;

export const VariantsDemo = ({ Chip, variants }: VariantsDemoProps) => (
  <YStack gap="$3">
    {variants.map((variant) => (
      <XStack
        key={variant}
        gap="$2"
        alignItems="center">
        <Text
          width={80}
          fontSize="$2"
          color="$color10">
          {variant}
        </Text>
        <Chip variant={variant}>Chip</Chip>
        <Chip
          variant={variant}
          color="blue">
          Blue
        </Chip>
      </XStack>
    ))}
  </YStack>
);

export const ColorsDemo = ({ Chip, variants }: VariantsDemoProps) => (
  <YStack gap="$4">
    {variants.map((variant) => (
      <YStack
        key={variant}
        gap="$2">
        <Text
          fontWeight="400"
          fontSize="$2">
          {variant}
        </Text>
        <XStack
          gap="$2"
          flexWrap="wrap">
          {COLORS.map((color) => (
            <Chip
              key={color}
              variant={variant}
              color={color}>
              {color}
            </Chip>
          ))}
        </XStack>
      </YStack>
    ))}
  </YStack>
);

export const SizesDemo = ({ Chip }: ChipDemoProps) => (
  <XStack
    gap="$2"
    alignItems="center">
    {SIZES.map((size) => (
      <Chip
        key={size}
        size={size}>
        Size {size}
      </Chip>
    ))}
  </XStack>
);

interface OutlinedDemoProps extends ChipDemoProps {
  outlined: DemoVariant;
}

export const SelectedDemo = ({ Chip, outlined }: OutlinedDemoProps) => (
  <XStack
    gap="$2"
    flexWrap="wrap"
    alignItems="center">
    <Chip
      variant={outlined}
      selected={false}
      onPress={() => {
        action('press')('idle');
      }}>
      Idle
    </Chip>
    <Chip
      variant={outlined}
      selected
      onPress={() => {
        action('press')('on');
      }}>
      Selected
    </Chip>
    <Chip
      variant={outlined}
      selected
      onPress={() => {
        action('press')('blue');
      }}
      color="blue">
      Blue selected
    </Chip>
  </XStack>
);

export const FilterDemo = ({ Chip, outlined }: OutlinedDemoProps) => {
  const [on, setOn] = useState<Record<string, boolean>>({
    Fire: true,
    Water: false,
    Grass: true,
    Electric: false,
  });
  return (
    <XStack
      gap="$2"
      flexWrap="wrap">
      {Object.keys(on).map((label) => (
        <Chip
          key={label}
          variant={outlined}
          selected={on[label]}
          onPress={() => {
            setOn((s) => ({ ...s, [label]: !s[label] }));
          }}>
          {label}
        </Chip>
      ))}
    </XStack>
  );
};

interface FilledDemoProps extends ChipDemoProps {
  filled: DemoVariant;
}

export const WithIconDemo = ({ Chip, filled }: FilledDemoProps) => (
  <XStack
    gap="$2"
    flexWrap="wrap"
    alignItems="center">
    <Chip icon={<TagIcon />}>Tagged</Chip>
    <Chip
      icon={<LightningIcon />}
      color="yellow"
      variant={filled}>
      Electric
    </Chip>
    <Chip
      icon={<CheckIcon />}
      color="green"
      selected
      onPress={noop}>
      Ready
    </Chip>
    <Chip
      icon={<TagIcon />}
      onDismiss={() => {
        action('onDismiss')('Tagged');
      }}
      color="purple">
      Removable
    </Chip>
  </XStack>
);

export const DismissibleDemo = ({ Chip }: ChipDemoProps) => (
  <XStack
    gap="$2"
    flexWrap="wrap">
    <Chip
      onDismiss={() => {
        action('onDismiss')('React');
      }}>
      React
    </Chip>
    <Chip
      onDismiss={() => {
        action('onDismiss')('TypeScript');
      }}
      color="blue">
      TypeScript
    </Chip>
    <Chip
      onDismiss={() => {
        action('onDismiss')('Tamagui');
      }}
      color="purple">
      Tamagui
    </Chip>
  </XStack>
);

export const DismissibleSizesDemo = ({ Chip }: ChipDemoProps) => (
  <XStack
    gap="$2"
    flexWrap="wrap"
    alignItems="center">
    <Chip
      size="$2"
      onDismiss={() => {
        action('onDismiss')('$2');
      }}>
      Size $2
    </Chip>
    <Chip
      size="$3"
      onDismiss={() => {
        action('onDismiss')('$3');
      }}
      color="blue">
      Size $3
    </Chip>
    <Chip
      size="$4"
      onDismiss={() => {
        action('onDismiss')('$4');
      }}
      color="green">
      Size $4
    </Chip>
    <Chip
      size="$5"
      onDismiss={() => {
        action('onDismiss')('$5');
      }}
      color="purple">
      Size $5
    </Chip>
  </XStack>
);

export const DisabledDemo = ({ Chip }: ChipDemoProps) => (
  <XStack gap="$2">
    <Chip disabled>Disabled</Chip>
    <Chip
      disabled
      onDismiss={noop}>
      Disabled Dismissible
    </Chip>
    <Chip
      disabled
      selected
      onPress={noop}>
      Disabled selected
    </Chip>
  </XStack>
);

/** The filled / ghost / outlined trio the AllStates boards show under their own heading. */
export const FilledGhostOutlinedSection = ({ Chip, title }: ChipDemoProps & { title: string }) => (
  <YStack gap="$2">
    <Text fontWeight="400">{title}</Text>
    <XStack
      gap="$2"
      flexWrap="wrap">
      <Chip variant="filled">Filled</Chip>
      <Chip variant="ghost">Ghost</Chip>
      <Chip variant="outlined">Outlined</Chip>
    </XStack>
  </YStack>
);

/** The "Dismissible" and "Disabled" sections closing every AllStates board. */
export const DismissAndDisabledSections = ({ Chip }: ChipDemoProps) => (
  <>
    <YStack gap="$2">
      <Text fontWeight="400">Dismissible</Text>
      <XStack gap="$2">
        <Chip
          onDismiss={() => {
            action('dismiss')();
          }}>
          Dismissible
        </Chip>
        <Chip
          onDismiss={() => {
            action('dismiss')();
          }}
          color="blue">
          Blue Dismissible
        </Chip>
      </XStack>
    </YStack>
    <YStack gap="$2">
      <Text fontWeight="400">Disabled</Text>
      <XStack gap="$2">
        <Chip disabled>Disabled</Chip>
        <Chip
          disabled
          onDismiss={noop}>
          Disabled with dismiss
        </Chip>
      </XStack>
    </YStack>
  </>
);
