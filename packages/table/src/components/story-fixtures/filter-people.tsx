/** Shared fixtures for the filter-chrome stories (DataTableFilterButton, DataTableFilterChips). */

import { YStack } from 'tamagui';

import type { DataTableColumn, FilterableField, TableFilter } from '../../types';
import { DataTable } from '../DataTable';

interface Person {
  id: number;
  firstName: string;
  age: number;
  email: string;
  department: string;
}

const people: Person[] = [
  { id: 1, firstName: 'Ada', age: 36, email: 'ada@corp.com', department: 'Engineering' },
  { id: 2, firstName: 'Grace', age: 45, email: 'grace@corp.com', department: 'Engineering' },
  { id: 3, firstName: 'Alan', age: 41, email: 'alan@other.org', department: 'Marketing' },
  { id: 4, firstName: 'Katherine', age: 29, email: 'kate@corp.com', department: 'Design' },
];

const columns: DataTableColumn<Person>[] = [
  { accessorKey: 'firstName', header: 'First Name' },
  { accessorKey: 'age', header: 'Age' },
];

export const departmentField: FilterableField = {
  id: 'department',
  label: 'Department',
  type: 'select',
  options: [
    { label: 'Engineering', value: 'Engineering' },
    { label: 'Marketing', value: 'Marketing' },
    { label: 'Design', value: 'Design' },
  ],
};

export const emailContains = (value: string): TableFilter => ({
  id: 'flt-email',
  columnId: 'email',
  value: { operator: 'contains', value },
  label: 'Email',
});

const NO_FILTERS: TableFilter[] = [];

interface FilterPeopleTableProps {
  filterableFields: FilterableField[];
  ariaLabel: string;
  initialFilters?: TableFilter[];
}

/** A people DataTable with filtering on and the given filterable fields / initial filters. */
export const FilterPeopleTable = ({
  filterableFields,
  ariaLabel,
  initialFilters = NO_FILTERS,
}: FilterPeopleTableProps) => (
  <YStack
    padding="$4"
    width="100%">
    <DataTable
      data={people}
      columns={columns}
      filterableFields={filterableFields}
      enableFiltering
      enableGlobalSearch
      initialState={{ filters: initialFilters }}
      aria-label={ariaLabel}
    />
  </YStack>
);
