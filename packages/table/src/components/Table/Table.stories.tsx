import { Table } from '@repo/table-primitives';
import type { TableProps } from '@repo/table-primitives';
import { StoryGrid } from '@repo/table-primitives/story-grid';

export default {
  title: 'Table/Table',
  component: Table,
  parameters: { status: { type: 'beta' } },
};

const PEOPLE_HEADERS = ['Name', 'Age', 'City'];
const JOHN = ['John Doe', '30', 'New York'];
const JANE = ['Jane Smith', '25', 'Los Angeles'];

const MainRender = (props: TableProps) => (
  <StoryGrid
    {...props}
    headers={PEOPLE_HEADERS}
    rows={[JOHN, JANE]}
  />
);

export const main = {
  name: 'Main',
  args: {
    cellWidth: '$8',
  } satisfies Partial<TableProps>,
  render: (args: TableProps) => <MainRender {...args} />,
};

export const withRowLocations = () => (
  <StoryGrid
    headers={['Status', 'Task']}
    rows={[
      { cells: ['Done', 'Complete project setup'], rowProps: { rowLocation: 'first' } },
      { cells: ['In Progress', 'Implement authentication'], rowProps: { rowLocation: 'middle' } },
      { cells: ['Pending', 'Write documentation'], rowProps: { rowLocation: 'last' } },
    ]}
  />
);

export const withCustomWidths = () => (
  <Table>
    <Table.Head>
      <Table.Row>
        <Table.HeaderCell {...({ cellWidth: '$6' } as const)}>ID</Table.HeaderCell>
        <Table.HeaderCell {...({ cellWidth: '$12' } as const)}>Name</Table.HeaderCell>
        <Table.HeaderCell {...({ cellWidth: '$10' } as const)}>Role</Table.HeaderCell>
      </Table.Row>
    </Table.Head>
    <Table.Body>
      <Table.Row>
        <Table.Cell {...({ cellWidth: '$6' } as const)}>1</Table.Cell>
        <Table.Cell {...({ cellWidth: '$12' } as const)}>Alice Johnson</Table.Cell>
        <Table.Cell {...({ cellWidth: '$10' } as const)}>Developer</Table.Cell>
      </Table.Row>
      <Table.Row>
        <Table.Cell {...({ cellWidth: '$6' } as const)}>2</Table.Cell>
        <Table.Cell {...({ cellWidth: '$12' } as const)}>Bob Smith</Table.Cell>
        <Table.Cell {...({ cellWidth: '$10' } as const)}>Designer</Table.Cell>
      </Table.Row>
    </Table.Body>
  </Table>
);

export const emptyTable = () => (
  <StoryGrid
    headers={['Name', 'Email', 'Status']}
    rows={[['No data available']]}
  />
);

/**
 * Card layout: each body row renders as a stacked card of label/value
 * pairs (labels from the header cells). `layout="auto"` switches
 * automatically below the `$sm` breakpoint; `layout="cards"` pins it
 * so the story shows cards at any viewport.
 */
export const cardLayout = () => (
  <StoryGrid
    layout="cards"
    headers={PEOPLE_HEADERS}
    rows={[JOHN, { cells: JANE, rowProps: { error: true } }, ['Sam Lee', '41', 'Chicago']]}
  />
);

/** Responsive default: grid at desktop widths, cards below `$sm` (640). */
export const responsiveAuto = () => (
  <StoryGrid
    layout="auto"
    headers={PEOPLE_HEADERS}
    rows={[JOHN, JANE]}
  />
);

/**
 * All four `Table.Row` intents side by side (`accent` / `error` /
 * `warning` / `success`); a plain row anchors the baseline. Row
 * backgrounds come from the intent theme ramps, so they track the
 * active theme in both light and dark mode.
 */
export const allIntents = () => (
  <StoryGrid
    headers={['Intent', 'Event', 'Detail']}
    rows={[
      { cells: ['none', 'Baseline row', 'Default surface'], rowProps: { rowLocation: 'first' } },
      {
        cells: ['accent', 'Row selected', 'Highlighted for emphasis'],
        rowProps: { accent: true, rowLocation: 'middle' },
      },
      {
        cells: ['error', 'Sync failed', 'Record needs attention'],
        rowProps: { error: true, rowLocation: 'middle' },
      },
      {
        cells: ['warning', 'Quota near limit', 'Approaching threshold'],
        rowProps: { warning: true, rowLocation: 'middle' },
      },
      {
        cells: ['success', 'Import complete', 'All rows processed'],
        rowProps: { success: true, rowLocation: 'last' },
      },
    ]}
  />
);
