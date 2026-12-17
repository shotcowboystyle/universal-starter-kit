/** Storybook controls shared by the boolean-and-choice field stories. */
export const fieldArgTypes = {
  label: { control: 'text' },
  helperText: { control: 'text' },
  error: { control: 'text' },
  required: { control: 'boolean' },
  disabled: { control: 'boolean' },
  readOnly: { control: 'boolean' },
  skeleton: { control: 'boolean' },
  compact: { control: 'boolean' },
} as const;

export const disabledFieldArgs = { label: 'Disabled Field', disabled: true };

export const errorFieldArgs = { label: 'Field with Error', error: 'This field is required', required: true };
