import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { useState } from 'react';
import { YStack } from 'tamagui';

import { DataTable } from '../../index';
import type { DataTableColumn } from '../../index';

const meta: Meta = {
  title: 'Table/DataTable/RichTextInTable',
};

export default meta;
type Story = StoryObj;

// ---------------------------------------------------------------------------
// InTable (colocated DataTable cell — SB-KS-02 sized parent, no pagination)
// ---------------------------------------------------------------------------

interface InTableRow {
  id: string;
  label: string;
  value: string;
}

const InTableStory = () => {
  const [data, setData] = useState<InTableRow[]>([
    { id: '1', label: 'Alpha', value: '<p>Hello <strong>world</strong></p>' },
    { id: '2', label: 'Beta', value: '' },
    {
      id: '3',
      label: 'Gamma',
      value: '<ul><li>Draft</li><li>Review</li><li>Ship</li></ul>',
    },
  ]);
  const columns: DataTableColumn<InTableRow>[] = [
    { accessorKey: 'label', header: 'Row' },
    {
      accessorKey: 'value',
      header: 'Rich text',
      field: 'richtexteditor',
    },
  ];
  return (
    <YStack
      width="100%"
      height={360}>
      <DataTable
        data={data}
        columns={columns}
        enablePagination={false}
        onDataChange={setData}
      />
    </YStack>
  );
};

export const InTable: Story = {
  name: 'In table',
  render: () => <InTableStory />,
};
