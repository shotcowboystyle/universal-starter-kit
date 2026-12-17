/** Shared fixtures for the cards-layout stories (DataTableCardControls, DataTableMobileCards). */

import { YStack } from 'tamagui';

import type { DataTableColumn } from '../../types';

import { DataTable } from './index';
import type { DataTableRootProps } from './index';

export interface Person {
  id: number;
  firstName: string;
  lastName: string;
  age: number;
  email: string;
}

export const people: Person[] = [
  { id: 1, firstName: 'John', lastName: 'Doe', age: 28, email: 'john@example.com' },
  { id: 2, firstName: 'Jane', lastName: 'Smith', age: 32, email: 'jane@example.com' },
  { id: 3, firstName: 'Bob', lastName: 'Johnson', age: 45, email: 'bob@example.com' },
  { id: 4, firstName: 'Alice', lastName: 'Williams', age: 22, email: 'alice@example.com' },
];

export const personColumns: DataTableColumn<Person>[] = [
  { accessorKey: 'firstName', header: 'First Name' },
  { accessorKey: 'lastName', header: 'Last Name' },
  { accessorKey: 'age', header: 'Age' },
  { accessorKey: 'email', header: 'Email' },
];

export const CardTable = ({
  maxWidth = 520,
  ...props
}: Partial<DataTableRootProps<Person>> & { maxWidth?: number }) => (
  <YStack
    padding="$4"
    width="100%"
    maxWidth={maxWidth}>
    <DataTable
      data={people}
      columns={personColumns}
      layout="cards"
      aria-label="People as cards"
      {...props}
    />
  </YStack>
);
