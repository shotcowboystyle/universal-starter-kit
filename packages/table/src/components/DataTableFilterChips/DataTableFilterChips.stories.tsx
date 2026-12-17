/**
 * DataTableFilterChips — every active filter as a removable pill under the
 * toolbar (Axiom 6 HONEST STATE), including filters on fields with no
 * visible column. Chip press reopens the shared editor; X removes; Clear
 * all appears at 2+ chips.
 */

import type { Meta } from '@storybook/react-native-web-vite';

import type { FilterableField, TableFilter } from '../../types';
import { FilterPeopleTable, departmentField, emailContains } from '../story-fixtures/filter-people';

const meta: Meta = {
  title: 'Table/DataTableFilterChips',
  parameters: {
    status: { type: 'stable' },
    docs: {
      description: {
        component:
          'Wrapping pills for every active filter. Gray fill, two focusables per chip ' +
          '(edit + dismiss), Clear all from the second chip on.',
      },
    },
  },
};

export default meta;

const filterableFields: FilterableField[] = [{ id: 'email', label: 'Email', type: 'text' }, departmentField];

const departmentIs = (value: string): TableFilter => ({
  id: 'flt-department',
  columnId: 'department',
  value: { operator: 'is', value },
  label: 'Department',
});

const ChipTable = ({ initialFilters }: { initialFilters: TableFilter[] }) => (
  <FilterPeopleTable
    filterableFields={filterableFields}
    ariaLabel="People with filter chips"
    initialFilters={initialFilters}
  />
);

export const Default = {
  name: 'Main',
  render: () => <ChipTable initialFilters={[emailContains('corp')]} />,
};

/** Clear all lands once two chips are active. */
export const ClearAll = {
  render: () => <ChipTable initialFilters={[emailContains('corp'), departmentIs('Engineering')]} />,
};
