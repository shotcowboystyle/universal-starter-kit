import { action } from '@repo/storybook';
import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { useForm } from '@tanstack/react-form';
import { Text, YStack } from 'tamagui';

import { Button } from '../../Button';
import { Form } from '../../Form';

import { DateRangePicker } from './DateRangePicker';
import { pickerArgTypes } from './picker-story-arg-types';

const meta: Meta<typeof DateRangePicker> = {
  title: 'Forms/DateRangePicker',
  component: DateRangePicker,
  parameters: {
    docs: {
      description: {
        component:
          'Start/end date range picker with dual-calendar popup, range highlighting, and automatic inversion when the second click is before the first.',
      },
    },
  },
  argTypes: {
    ...pickerArgTypes,
  },
  args: {
    label: 'Date Range',
    placeholder: 'Start date – End date',
  },
};

export default meta;
type Story = StoryObj<typeof DateRangePicker>;

export const Baseline: Story = {
  render: (args) => (
    <DateRangePicker
      {...args}
      helperText={args.helperText ?? 'Select a start and end date'}
    />
  ),
};

export const Disabled: Story = {
  args: { disabled: true, placeholder: 'Cannot select' },
};

export const ReadOnly: Story = {
  args: { readOnly: true, helperText: 'Read-only display' },
};

export const WithError: Story = {
  args: { error: 'A complete range is required', required: true },
};

export const SkeletonState: Story = {
  args: { skeleton: true },
};

export const Compact: Story = {
  args: { compact: true, helperText: 'Compact sizing' },
};

export const MinMax: Story = {
  render: (args) => {
    const now = new Date();
    return (
      <DateRangePicker
        {...args}
        label="Mid-month range"
        helperText="Only the 5th through the 25th of this month are selectable"
        minDate={new Date(now.getFullYear(), now.getMonth(), 5)}
        maxDate={new Date(now.getFullYear(), now.getMonth(), 25)}
      />
    );
  },
};

const FormExample = () => {
  const form = useForm({
    defaultValues: { range: null as { start: Date | null; end: Date | null } | null },
    onSubmit: async ({ value }) => {
      action('onSubmit')(value);
    },
  });
  const FormSubscribe = (form as any).Subscribe;
  return (
    <Form form={form}>
      <YStack
        gap="$4"
        maxWidth={480}>
        <DateRangePicker
          label="Trip Dates"
          name={'range' as any}
          required
          helperText="Select trip start and end"
        />
        <FormSubscribe selector={(s: any) => [s.values.range]}>
          {([range]: any[]) => <Text>{`form-value:${JSON.stringify(range)}`}</Text>}
        </FormSubscribe>
        <Button action="submit">Submit</Button>
      </YStack>
    </Form>
  );
};

export const FormBound: Story = {
  render: () => <FormExample />,
};
