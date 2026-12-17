/** Storybook controls shared by the date-picker field stories. */
export const pickerArgTypes = {
  label: { control: 'text', description: 'Field label' },
  placeholder: { control: 'text', description: 'Placeholder text' },
  helperText: { control: 'text', description: 'Helper text below the field' },
  error: { control: 'text', description: 'Error message' },
  required: { control: 'boolean', description: 'Mark field as required' },
  disabled: { control: 'boolean', description: 'Disable the picker' },
  readOnly: { control: 'boolean', description: 'Read-only display' },
  skeleton: { control: 'boolean', description: 'Render a skeleton placeholder' },
  compact: { control: 'boolean', description: 'Use compact density (tighter layout gaps)' },
  size: { control: 'select', options: ['$2', '$3', '$4'], description: 'Field size' },
} as const;
