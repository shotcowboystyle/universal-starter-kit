import { Table } from '@repo/table-primitives';
import type { TableHeadProps } from '@repo/table-primitives';

import { StoryGrid } from './story-grid';

const TableHead = Table.Head;

export default {
  title: 'Table/Head',
  component: TableHead,
  parameters: { status: { type: 'beta' } },
};

const HEADERS = ['Name', 'Role', 'Team'];

const HeadDemo = (props: Partial<TableHeadProps>) => (
  <StoryGrid
    headers={HEADERS}
    headProps={props}
    rows={[
      ['Ada Lovelace', 'Analyst', 'Mathematics'],
      ['Grace Hopper', 'Commodore', 'Navy'],
    ]}
  />
);

export const main = {
  name: 'Main',
  render: (args: Partial<TableHeadProps>) => <HeadDemo {...args} />,
};

/** Head as the subject: the row group with no body below it. */
export const headerOnly = {
  name: 'Header only',
  render: () => <StoryGrid headers={HEADERS} />,
};
