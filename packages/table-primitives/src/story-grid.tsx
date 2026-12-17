/** Data-driven Table used by the table / table-primitives stories. */

import { Table } from './index';
import type { TableFootProps, TableHeadProps, TableCaptionProps, TableProps, TableRowProps } from './index';

export interface StoryGridRow {
  cells: readonly string[];
  rowProps?: TableRowProps;
}

interface StoryGridProps extends TableProps {
  caption?: string;
  captionProps?: Partial<TableCaptionProps>;
  headers?: readonly string[];
  headProps?: Partial<TableHeadProps>;
  rows?: readonly (StoryGridRow | readonly string[])[];
  foot?: readonly string[];
  footProps?: Partial<TableFootProps>;
}

const toRow = (row: StoryGridRow | readonly string[]): StoryGridRow => ('cells' in row ? row : { cells: row });

// Plain element builders (not components): Table inspects its direct children's element types for the cards layout.
const gridHead = (headers?: readonly string[], headProps?: Partial<TableHeadProps>) =>
  headers === undefined ? null : (
    <Table.Head {...headProps}>
      <Table.Row>
        {headers.map((header) => (
          <Table.HeaderCell key={header}>{header}</Table.HeaderCell>
        ))}
      </Table.Row>
    </Table.Head>
  );

const gridBody = (rows?: StoryGridProps['rows']) =>
  rows === undefined ? null : (
    <Table.Body>
      {rows.map((row) => {
        const { cells, rowProps } = toRow(row);
        return (
          <Table.Row
            key={cells.join('|')}
            {...rowProps}>
            {cells.map((cell) => (
              <Table.Cell key={cell}>{cell}</Table.Cell>
            ))}
          </Table.Row>
        );
      })}
    </Table.Body>
  );

const gridFoot = (foot?: readonly string[], footProps?: Partial<TableFootProps>) =>
  foot === undefined ? null : (
    <Table.Foot {...footProps}>
      <Table.Row>
        {foot.map((cell) => (
          <Table.Cell key={cell}>{cell}</Table.Cell>
        ))}
      </Table.Row>
    </Table.Foot>
  );

/** Renders caption / head / body / foot from plain string arrays; omitted parts are not rendered. */
export const StoryGrid = ({
  caption,
  captionProps,
  headers,
  headProps,
  rows,
  foot,
  footProps,
  ...tableProps
}: StoryGridProps) => (
  <Table {...tableProps}>
    {caption === undefined ? null : <Table.Caption {...captionProps}>{caption}</Table.Caption>}
    {gridHead(headers, headProps)}
    {gridBody(rows)}
    {gridFoot(foot, footProps)}
  </Table>
);
