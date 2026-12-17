import { StoryGrid } from './story-grid';

export default {
  title: 'Table/TableCardsList',
  parameters: {
    status: { type: 'beta' },
    docs: {
      description: {
        component:
          'TableCardsList is the layout=cards body: each body row becomes a stacked label/value card. Foot has no card slot. Caption stays above the list.',
      },
    },
  },
};

export const main = {
  name: 'Main',
  render: () => (
    <StoryGrid
      layout="cards"
      caption="Monthly sales, Q3"
      headers={['Name', 'Age', 'City']}
      rows={[['John Doe', '30', 'New York'], { cells: ['Jane Smith', '25', 'Los Angeles'], rowProps: { error: true } }]}
    />
  ),
};
