import { Table } from '@repo/table-primitives';
import type { TableCaptionProps } from '@repo/table-primitives';

import { StoryGrid } from './story-grid';

const TableCaption = Table.Caption;

export default {
  title: 'Table/Caption',
  component: TableCaption,
  parameters: { status: { type: 'beta' } },
};

/** A real `<caption>` as the table's accessible name, above the head. */
const CaptionDemo = (props: Partial<TableCaptionProps>) => (
  <StoryGrid
    caption="Monthly sales, Q3"
    captionProps={props}
    headers={['Month', 'Orders', 'Revenue']}
    rows={[
      ['July', '120', '9,800'],
      ['August', '134', '11,200'],
    ]}
  />
);

export const main = {
  name: 'Main',
  render: (args: Partial<TableCaptionProps>) => <CaptionDemo {...args} />,
};

/** Caption survives the card layout: it renders above the card list. */
export const cardLayout = {
  name: 'Card layout',
  render: () => (
    <StoryGrid
      layout="cards"
      caption="Monthly sales, Q3"
      headers={['Month', 'Orders']}
      rows={[['July', '120']]}
    />
  ),
};
