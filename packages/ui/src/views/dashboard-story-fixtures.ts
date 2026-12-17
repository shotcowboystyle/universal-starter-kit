import { action } from '@repo/storybook';

import type { ListConfig } from './Dashboard';

const logClick = (name: string) => (): void => {
  action(name)();
};

/** The shortcuts list widget shown by both the Dashboard and ListCard stories. */
export const shortcutsListConfig: ListConfig = {
  id: 'links',
  title: 'Shortcuts',
  items: [
    { id: 'open', label: 'Open quotations', meta: '12', onClick: logClick('list:open') },
    { id: 'overdue', label: 'Overdue invoices', meta: '4', onClick: logClick('list:overdue') },
    { id: 'draft', label: 'Draft orders', meta: '9', onClick: logClick('list:draft') },
  ],
};
