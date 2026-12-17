/**
 * DataTableFilterButton — toolbar Filter affordance. It reads
 * DataTableStateContext, so these stories mount it the way the toolbar does:
 * inside DataTable with filterableFields. Stage 1 is the searchable field
 * list (visible columns first, then More fields). Stage 2 is the shared
 * operator/value editor (MPO-101). Commit is live (LC-21).
 */

import type { Meta } from '@storybook/react-native-web-vite';

import type { FilterableField, TableFilter } from '../../types';
import { FilterPeopleTable, departmentField, emailContains } from '../story-fixtures/filter-people';

const meta: Meta = {
  title: 'Table/DataTableFilterButton',
  parameters: {
    status: { type: 'stable' },
    docs: {
      description: {
        component:
          'Toolbar Filter control for any field, including hidden ones. Opens a ' +
          'FloatingPanel with a searchable field list, then the shared operator/value editor.',
      },
    },
  },
};

export default meta;

const filterableFields: FilterableField[] = [
  { id: 'firstName', label: 'First Name', type: 'text' },
  { id: 'age', label: 'Age', type: 'number' },
  { id: 'email', label: 'Email', type: 'text' },
  departmentField,
];

const FilterTable = ({ initialFilters }: { initialFilters?: TableFilter[] }) => (
  <FilterPeopleTable
    filterableFields={filterableFields}
    ariaLabel="People with toolbar filter"
    initialFilters={initialFilters}
  />
);

export const Default = {
  name: 'Main',
  render: () => <FilterTable />,
};

/** Active filters turn the trigger accent and stamp the count (Filter (N)). */
export const ActiveCount = {
  render: () => <FilterTable initialFilters={[emailContains('corp')]} />,
};
