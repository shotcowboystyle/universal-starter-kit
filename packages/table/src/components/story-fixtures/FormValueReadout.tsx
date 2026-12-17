import { Text } from 'tamagui';

/** Live readout of the `lineItems` form value under the inside-a-form stories (ChildTable, TableInput). */
export const FormValueReadout = ({ items }: { items: unknown }) => (
  <Text
    testID="form-value"
    fontSize="$2"
    color="$color10"
    fontFamily="$mono">
    form.lineItems: {JSON.stringify(items)}
  </Text>
);
