/** The leading product columns shared by the DataTableExport and DataTableViewOptions stories. */

export const productColumnBase = [
  {
    accessorKey: 'name',
    header: 'Product Name',
  },
  {
    accessorKey: 'category',
    header: 'Category',
  },
  {
    accessorKey: 'price',
    header: 'Price',
    cell: (info: { getValue: () => number | string }) => `$${Number(info.getValue()).toFixed(2)}`,
  },
  {
    accessorKey: 'stock',
    header: 'Stock',
  },
];
