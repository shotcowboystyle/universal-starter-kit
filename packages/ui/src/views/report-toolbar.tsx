import { ChartBarIcon, DownloadSimpleIcon } from '@phosphor-icons/react';
import { Button } from '@repo/forms';
import { pressTargetStyle, useResolvedKnobs } from '@repo/theme';
import { XStack } from 'tamagui';

import { DropdownMenu } from '../DropdownMenu';
import { useTranslation } from '../shared/i18n';

import { aggregationFieldLabel, AGGREGATIONS } from './report-data';
import type { GroupByConfig, ReportColumn } from './report-data';

const MENU_MAX_HEIGHT = 360;

type AggregationLabels = Record<GroupByConfig['aggregation'], string>;

/** A chromeless toolbar button that opens a menu. */
const MenuTrigger = ({ children }: { children: string }) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <DropdownMenu.Trigger asChild>
      <Button
        size={knobProps.sizeToken}
        chromeless
        {...pressTargetStyle()}>
        {children}
      </Button>
    </DropdownMenu.Trigger>
  );
};

interface ColumnsMenuProps {
  columns: ReportColumn[];
  enabledColumnSet: Set<string>;
  enabledCount: number;
  onToggleColumn: (fieldname: string) => void;
}

const ColumnsMenu = ({ columns, enabledColumnSet, enabledCount, onToggleColumn }: ColumnsMenuProps) => {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <MenuTrigger>
        {t('Columns ({{enabled}}/{{total}})', {
          enabled: enabledCount,
          total: columns.length,
        })}
      </MenuTrigger>
      <DropdownMenu.Content maxHeight={MENU_MAX_HEIGHT}>
        <DropdownMenu.Label>{t('Report columns')}</DropdownMenu.Label>
        {columns.map((column) => {
          const checked = enabledColumnSet.has(column.fieldname);
          const lastEnabled = checked && enabledColumnSet.size === 1;
          return (
            <DropdownMenu.CheckboxItem
              key={column.fieldname}
              checked={checked}
              disabled={lastEnabled}
              disabledReason={lastEnabled ? t('At least one column stays visible') : undefined}
              onCheckedChange={() => {
                onToggleColumn(column.fieldname);
              }}>
              {column.label}
            </DropdownMenu.CheckboxItem>
          );
        })}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

interface GroupByMenuProps {
  columns: ReportColumn[];
  groupBy: GroupByConfig | null | undefined;
  onSelectGroupField: (fieldname: string | null) => void;
}

const GroupByMenu = ({ columns, groupBy, onSelectGroupField }: GroupByMenuProps) => {
  const { t } = useTranslation();
  const groupByCol = groupBy ? columns.find((c) => c.fieldname === groupBy.field) : undefined;
  return (
    <DropdownMenu>
      <MenuTrigger>{groupByCol ? t('Group by: {{field}}', { field: groupByCol.label }) : t('Group by')}</MenuTrigger>
      <DropdownMenu.Content maxHeight={MENU_MAX_HEIGHT}>
        <DropdownMenu.CheckboxItem
          checked={!groupBy}
          closeOnSelect
          onCheckedChange={() => {
            onSelectGroupField(null);
          }}>
          {t('No grouping')}
        </DropdownMenu.CheckboxItem>
        <DropdownMenu.Separator />
        {columns.map((column) => (
          <DropdownMenu.CheckboxItem
            key={column.fieldname}
            checked={groupBy?.field === column.fieldname}
            closeOnSelect
            onCheckedChange={() => {
              onSelectGroupField(column.fieldname);
            }}>
            {column.label}
          </DropdownMenu.CheckboxItem>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

interface AggregationMenuProps {
  groupBy: GroupByConfig;
  hasNumericColumns: boolean;
  aggregationLabels: AggregationLabels;
  onSelectAggregation: (aggregation: GroupByConfig['aggregation']) => void;
}

const AggregationMenu = ({
  groupBy,
  hasNumericColumns,
  aggregationLabels,
  onSelectAggregation,
}: AggregationMenuProps) => {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <MenuTrigger>{aggregationLabels[groupBy.aggregation]}</MenuTrigger>
      <DropdownMenu.Content>
        {AGGREGATIONS.map((aggregation) => {
          const needsNumeric = aggregation !== 'count' && !hasNumericColumns;
          return (
            <DropdownMenu.CheckboxItem
              key={aggregation}
              checked={groupBy.aggregation === aggregation}
              closeOnSelect
              disabled={needsNumeric}
              disabledReason={needsNumeric ? t('No numeric fields to aggregate') : undefined}
              onCheckedChange={() => {
                onSelectAggregation(aggregation);
              }}>
              {aggregationLabels[aggregation]}
            </DropdownMenu.CheckboxItem>
          );
        })}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

interface AggregationFieldMenuProps {
  columns: ReportColumn[];
  groupBy: GroupByConfig;
  numericColumns: ReportColumn[];
  onSelectAggregationField: (fieldname: string) => void;
}

const AggregationFieldMenu = ({
  columns,
  groupBy,
  numericColumns,
  onSelectAggregationField,
}: AggregationFieldMenuProps) => {
  const { t } = useTranslation();
  const { aggregationField } = groupBy;
  return (
    <DropdownMenu>
      <MenuTrigger>
        {t('of {{field}}', {
          field: aggregationFieldLabel(columns, aggregationField) ?? t('field'),
        })}
      </MenuTrigger>
      <DropdownMenu.Content maxHeight={MENU_MAX_HEIGHT}>
        {numericColumns.map((column) => (
          <DropdownMenu.CheckboxItem
            key={column.fieldname}
            checked={aggregationField === column.fieldname}
            closeOnSelect
            onCheckedChange={() => {
              onSelectAggregationField(column.fieldname);
            }}>
            {column.label}
          </DropdownMenu.CheckboxItem>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

interface ReportToolbarProps {
  columns: ReportColumn[];
  enabledColumnSet: Set<string>;
  enabledCount: number;
  numericColumns: ReportColumn[];
  groupBy: GroupByConfig | null | undefined;
  aggregationLabels: AggregationLabels;
  chartAvailable: boolean;
  chartVisible: boolean;
  onToggleColumn: (fieldname: string) => void;
  onSelectGroupField: (fieldname: string | null) => void;
  onSelectAggregation: (aggregation: GroupByConfig['aggregation']) => void;
  onSelectAggregationField: (fieldname: string) => void;
  onToggleChart: () => void;
  onExport: (() => void) | undefined;
}

/** The group-by menus: aggregation always, its field only for the numeric aggregations. */
const GroupingMenus = (props: ReportToolbarProps & { groupBy: GroupByConfig }) => {
  const { groupBy, numericColumns } = props;
  const hasNumericColumns = numericColumns.length > 0;
  return (
    <>
      <AggregationMenu
        groupBy={groupBy}
        hasNumericColumns={hasNumericColumns}
        aggregationLabels={props.aggregationLabels}
        onSelectAggregation={props.onSelectAggregation}
      />
      {groupBy.aggregation !== 'count' && hasNumericColumns && (
        <AggregationFieldMenu
          columns={props.columns}
          groupBy={groupBy}
          numericColumns={numericColumns}
          onSelectAggregationField={props.onSelectAggregationField}
        />
      )}
    </>
  );
};

export const ReportToolbar = (props: ReportToolbarProps) => {
  const { columns, groupBy, chartAvailable, chartVisible, onToggleChart, onExport } = props;
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  return (
    <XStack
      {...knobProps.surface}
      {...knobProps.containerRadius}
      {...knobProps.panelPadding}
      {...knobProps.gap}
      alignItems="center"
      flexWrap="wrap">
      <ColumnsMenu
        columns={columns}
        enabledColumnSet={props.enabledColumnSet}
        enabledCount={props.enabledCount}
        onToggleColumn={props.onToggleColumn}
      />
      <GroupByMenu
        columns={columns}
        groupBy={groupBy}
        onSelectGroupField={props.onSelectGroupField}
      />
      {groupBy && (
        <GroupingMenus
          {...props}
          groupBy={groupBy}
        />
      )}

      <XStack flex={1} />

      {chartAvailable && (
        <Button
          size={knobProps.sizeToken}
          chromeless
          icon={ChartBarIcon}
          aria-pressed={chartVisible}
          onPress={onToggleChart}
          theme={chartVisible ? 'active' : undefined}
          {...pressTargetStyle()}>
          {t('Chart')}
        </Button>
      )}

      {onExport && (
        <Button
          size={knobProps.sizeToken}
          chromeless
          icon={DownloadSimpleIcon}
          onPress={onExport}
          {...pressTargetStyle()}>
          {t('Export')}
        </Button>
      )}
    </XStack>
  );
};
