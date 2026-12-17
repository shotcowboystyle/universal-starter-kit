import { Table } from '@repo/table-primitives';
import type { TableFootProps } from '@repo/table-primitives';

import { StoryGrid } from './story-grid';

const TableFoot = Table.Foot;

export default {
  title: 'Table/Foot',
  component: TableFoot,
  parameters: { status: { type: 'beta' } },
};

const TOTALS = ['Total', '5', '55.50'];

/** A real `<tfoot>` under a body: totals row in the footer row group. */
const FootDemo = (props: Partial<TableFootProps>) => (
  <StoryGrid
    headers={['Item', 'Qty', 'Amount']}
    rows={[
      ['Widget', '4', '40.00'],
      ['Gadget', '1', '15.50'],
    ]}
    foot={TOTALS}
    footProps={props}
  />
);

export const main = {
  name: 'Main',
  render: (args: Partial<TableFootProps>) => <FootDemo {...args} />,
};

/** Foot as the subject: the row group with no body above it. */
export const footOnly = {
  name: 'Foot only',
  render: () => <StoryGrid foot={TOTALS} />,
};
