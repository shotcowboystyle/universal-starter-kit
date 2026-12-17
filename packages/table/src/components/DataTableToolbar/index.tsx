import { CaretDownIcon, FloppyDiskIcon } from '@phosphor-icons/react';
import { Button, FloatingPanel, Input, SearchInput, Spinner } from '@repo/forms';
import { hairline, useResolvedKnobs } from '@repo/theme';
import { DropdownMenu } from '@repo/ui';
import { RovingFocusGroup } from '@tamagui/roving-focus';
import type React from 'react';
import { useState } from 'react';
import { XStack, YStack } from 'tamagui';

import { t } from '../../shared/t';
import type { TableView } from '../../types';
import { iconSizeForToken } from '../../utils/chrome-icons';
import { useDataTableState } from '../DataTable/data-table-state-context';
import { DataTableExport } from '../DataTableExport';
import { DataTableCardFilterButton, DataTableFilterButton } from '../DataTableFilterButton';

export interface DataTableToolbarProps {
  // Search
  globalFilter?: string;
  onGlobalFilterChange?: (value: string) => void;

  // Filters
  onClearFilters?: () => void;
  /** Number of active column filters for badge display */
  activeFilterCount?: number;

  // Views
  onSaveView?: (name: string) => void;
  onLoadView?: (viewId: string) => void;
  views?: TableView[];
  activeViewId?: string;

  // Feature flags
  enableViews?: boolean;
  enableGlobalSearch?: boolean;
  enableFiltering?: boolean;
  /** Mount DataTableExport in the action cluster (view-scoped CSV/JSON/print). */
  enableExport?: boolean;

  // Customization
  showFilterCount?: boolean;
  showViewSelector?: boolean;
  customActions?: React.ReactNode;
  /** Subtle refetch indicator — must not unmount the table body. */
  isFetching?: boolean;

  // Sizing
  size?: string;
  compact?: boolean;
}

const noop = (): void => undefined;

const searchMaxWidthForToken = (token: string): number => {
  if (token === '$3') {
    return 280;
  }
  if (token === '$5') {
    return 400;
  }
  return 320;
};

type ToolbarContext = ReturnType<typeof useDataTableState>;

const resolveToolbarActions = (props: DataTableToolbarProps, ctx: ToolbarContext) => ({
  onGlobalFilterChange: props.onGlobalFilterChange ?? ctx?.actions.setGlobalFilter ?? noop,
  onClearFilters: props.onClearFilters ?? ctx?.actions.clearFilters ?? noop,
  onSaveView: props.onSaveView ?? ctx?.actions.saveView ?? noop,
  onLoadView: props.onLoadView ?? ctx?.actions.loadView ?? noop,
});

const resolveToolbarState = (props: DataTableToolbarProps, ctx: ToolbarContext) => ({
  globalFilter: props.globalFilter ?? ctx?.state.globalFilter ?? '',
  views: props.views ?? ctx?.state.views ?? [],
  activeViewId: props.activeViewId ?? ctx?.state.activeViewId,
  isFetching: props.isFetching ?? ctx?.state.isFetching ?? false,
});

/** Props win; the surrounding DataTable context is the fallback; otherwise empty / no-op. */
const useResolvedToolbarSources = (props: DataTableToolbarProps) => {
  const ctx = useDataTableState();
  return { ctx, ...resolveToolbarActions(props, ctx), ...resolveToolbarState(props, ctx) };
};

type ToolbarKnobProps = ReturnType<typeof useResolvedKnobs>['knobProps'];

interface ToolbarViewPickerProps {
  views: TableView[];
  activeViewId?: string;
  onLoadView: (viewId: string) => void;
  controlSize: string;
  iconPx: number;
  cardLayout: boolean;
}

const ToolbarViewPicker = ({
  views,
  activeViewId,
  onLoadView,
  controlSize,
  iconPx,
  cardLayout,
}: ToolbarViewPickerProps) => {
  const activeView = views.find((v) => v.id === activeViewId);
  const picker = (
    <DropdownMenu
      closeOnSelect
      placement="bottom-end">
      <DropdownMenu.Trigger asChild>
        <RovingFocusGroup.Item
          focusable
          asChild>
          <Button
            chromeless
            size={controlSize}
            iconAfter={<CaretDownIcon size={iconPx} />}
            aria-label={t('Saved views')}
            {...(cardLayout ? { minWidth: 0, maxWidth: '100%' as const } : {})}
            aria-haspopup="menu">
            {activeView?.name ?? t('Views')}
          </Button>
        </RovingFocusGroup.Item>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content>
        {views.map((view) => (
          <DropdownMenu.CheckboxItem
            key={view.id}
            checked={view.id === activeViewId}
            closeOnSelect
            onSelect={() => {
              onLoadView(view.id);
            }}>
            {view.name}
          </DropdownMenu.CheckboxItem>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
  return cardLayout ? (
    <XStack
      minWidth={0}
      maxWidth="100%"
      flexBasis="auto"
      flexGrow={0}
      flexShrink={1}>
      {picker}
    </XStack>
  ) : (
    picker
  );
};

interface ToolbarSaveViewProps {
  onSaveView: (name: string) => void;
  controlSize: string;
  iconPx: number;
  compact?: boolean;
  knobProps: ToolbarKnobProps;
}

const ToolbarSaveView = ({ onSaveView, controlSize, iconPx, compact, knobProps }: ToolbarSaveViewProps) => {
  const [showSaveViewDialog, setShowSaveViewDialog] = useState(false);
  const [newViewName, setNewViewName] = useState('');

  const handleSaveView = () => {
    if (newViewName.trim()) {
      onSaveView(newViewName.trim());
      setNewViewName('');
      setShowSaveViewDialog(false);
    }
  };

  return (
    <FloatingPanel
      open={showSaveViewDialog}
      onOpenChange={setShowSaveViewDialog}
      triggerSizing="content"
      widthMode="fit-content"
      trigger={
        <RovingFocusGroup.Item
          focusable
          asChild>
          <Button
            chromeless
            size={controlSize}
            icon={<FloppyDiskIcon size={iconPx} />}
            aria-label={t('Save view')}
          />
        </RovingFocusGroup.Item>
      }>
      <YStack
        {...knobProps.gap}
        minWidth={240}
        data-dismiss-class="compose">
        <Input
          placeholder={t('View name')}
          value={newViewName}
          onChangeText={setNewViewName}
          size={controlSize}
          {...(compact === undefined ? {} : { compact })}
          inputProps={{
            'aria-label': t('View name'),
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === 'Enter') {
                handleSaveView();
              }
            },
          }}
        />
        <XStack
          {...knobProps.gap}
          justifyContent="flex-end">
          <Button
            size={controlSize}
            onPress={() => {
              setShowSaveViewDialog(false);
            }}>
            {t('Cancel')}
          </Button>
          <Button
            size={controlSize}
            onPress={handleSaveView}
            disabled={!newViewName.trim()}
            disabledReason={t('Enter a view name')}>
            {t('Save')}
          </Button>
        </XStack>
      </YStack>
    </FloatingPanel>
  );
};

const FetchingIndicator = () => (
  <XStack
    alignItems="center"
    aria-live="polite"
    data-table-fetching="true">
    <Spinner size="small" />
  </XStack>
);

interface ToolbarTrailingProps {
  knobProps: ToolbarKnobProps;
  showFilterButton: boolean;
  enableExport: boolean;
  customActions: React.ReactNode;
  isFetching: boolean;
  /** The view picker / save-view slots, already resolved (false when not shown). */
  viewPicker: React.ReactNode;
  saveView: React.ReactNode;
  showViewPicker: boolean;
  showSave: boolean;
}

/** Card chrome: a primary row (filter + custom actions) over a wrapping secondary row. */
const CardTrailing = ({
  knobProps,
  showFilterButton,
  enableExport,
  customActions,
  isFetching,
  viewPicker,
  saveView,
  showViewPicker,
  showSave,
}: ToolbarTrailingProps) => {
  const hasCardPrimary = showFilterButton || Boolean(customActions);
  const showSecondary = showViewPicker || showSave || enableExport || isFetching;
  return (
    <>
      {hasCardPrimary && (
        <RovingFocusGroup
          orientation="horizontal"
          loop
          asChild>
          <XStack
            data-table-card-primary=""
            width="100%"
            minWidth={0}
            alignItems="center"
            flexWrap="nowrap"
            {...knobProps.gap}>
            {showFilterButton && (
              <XStack flexShrink={0}>
                <DataTableCardFilterButton />
              </XStack>
            )}
            {customActions}
          </XStack>
        </RovingFocusGroup>
      )}
      {showSecondary && (
        <RovingFocusGroup
          orientation="horizontal"
          loop
          asChild>
          <XStack
            data-table-card-secondary=""
            width="100%"
            minWidth={0}
            flexWrap="wrap"
            alignItems="center"
            {...knobProps.gap}>
            {enableExport && (
              <XStack
                maxWidth="100%"
                minWidth={0}>
                <DataTableExport />
              </XStack>
            )}
            {viewPicker}
            {saveView}
            {isFetching && <FetchingIndicator />}
          </XStack>
        </RovingFocusGroup>
      )}
    </>
  );
};

/** Inline chrome: one action cluster, then the fetching indicator. */
const InlineTrailing = ({
  knobProps,
  showFilterButton,
  enableExport,
  customActions,
  isFetching,
  viewPicker,
  saveView,
  showViewPicker,
  showSave,
}: ToolbarTrailingProps) => {
  const hasPrimaryActions = Boolean(customActions ?? showFilterButton);
  const showActionCluster = hasPrimaryActions || showViewPicker || showSave || enableExport;
  return (
    <XStack
      alignItems="center"
      {...knobProps.gap}
      flexShrink={0}>
      {showActionCluster && (
        <RovingFocusGroup
          orientation="horizontal"
          loop
          asChild>
          <XStack
            alignItems="center"
            {...knobProps.gap}>
            {showFilterButton && <DataTableFilterButton />}

            {enableExport && <DataTableExport />}

            {customActions}

            {viewPicker}
            {saveView}
          </XStack>
        </RovingFocusGroup>
      )}

      {isFetching && <FetchingIndicator />}
    </XStack>
  );
};

type ToolbarCtx = ReturnType<typeof useResolvedToolbarSources>['ctx'];

/** True when the table context publishes at least one filterable field (the Filter surface needs the compound context). */
const hasFilterFields = (ctx: ToolbarCtx) =>
  !!ctx && Array.isArray(ctx.computed?.filterFields) && ctx.computed.filterFields.length > 0;

/** Which trailing clusters the toolbar shows, given the props and the resolved table sources. */
const toolbarFlags = (props: DataTableToolbarProps, ctx: ToolbarCtx, viewCount: number, isFetching: boolean) => {
  const { enableViews = false, enableFiltering = true, enableExport = false, showViewSelector = true } = props;
  // Toolbar Filter surface (hidden-column filtering): DataTableFilterButton reads fields/actions from the context.
  const showFilterButton = enableFiltering && hasFilterFields(ctx);
  const showSave = enableViews && showViewSelector;
  const showViewPicker = showSave && viewCount > 0;
  const trailing = [
    Boolean(props.customActions ?? showFilterButton),
    showViewPicker,
    showSave,
    enableExport,
    isFetching,
  ];
  return { showFilterButton, showViewPicker, showSave, hasTrailing: trailing.some(Boolean) };
};

interface ToolbarSearchProps {
  value: string;
  onChange: (value: string) => void;
  onClear: (() => void) | undefined;
  compact: boolean | undefined;
  controlSize: ToolbarTrailingProps['knobProps']['sizeToken'];
  cardLayout: boolean;
}

const ToolbarSearch = ({ value, onChange, onClear, compact, controlSize, cardLayout }: ToolbarSearchProps) => (
  <XStack
    flex={cardLayout ? undefined : 1}
    minWidth={cardLayout ? 0 : 160}
    maxWidth={cardLayout ? undefined : searchMaxWidthForToken(controlSize)}
    flexShrink={1}>
    <SearchInput
      value={value}
      onChange={onChange}
      // Clear-X semantics follow filter ownership: when the toolbar
      // owns a filter surface (enableFiltering) the X clears search
      // AND filters (explicit clear intent). When the filter chrome
      // is suppressed (enableFiltering=false — an outer surface owns
      // filtering and injects tuples via initialState/state), the X
      // must not mutate those injected filters; SearchInput already
      // clears the text through onChange("").
      onClear={onClear}
      placeholder={t('Search')}
      aria-label={t('Search table data')}
      {...(compact === undefined ? {} : { compact })}
      size={controlSize}
    />
  </XStack>
);

/** Row layout normally; a full-width column in the card layout. */
const toolbarFrameProps = (cardLayout: boolean) =>
  cardLayout
    ? { alignItems: 'stretch' as const, flexDirection: 'column' as const, width: '100%' as const, minWidth: 0 }
    : { alignItems: 'center' as const, flexDirection: 'row' as const };

const ToolbarLayout = ({ cardLayout = false, ...props }: DataTableToolbarProps & { cardLayout?: boolean }) => {
  const {
    ctx,
    globalFilter,
    onGlobalFilterChange,
    onClearFilters,
    onSaveView,
    onLoadView,
    views,
    activeViewId,
    isFetching,
  } = useResolvedToolbarSources(props);
  const {
    enableGlobalSearch = true,
    enableFiltering = true,
    enableExport = false,
    customActions,
    size,
    compact,
  } = props;
  const { showFilterButton, showViewPicker, showSave, hasTrailing } = toolbarFlags(
    props,
    ctx,
    views.length,
    isFetching,
  );

  const { knobProps } = useResolvedKnobs(size === undefined && compact === undefined ? undefined : { size, compact });
  const controlSize = knobProps.sizeToken;
  const iconPx = iconSizeForToken(controlSize);

  const trailingProps: ToolbarTrailingProps = {
    knobProps,
    showFilterButton,
    enableExport,
    customActions,
    isFetching,
    showViewPicker,
    showSave,
    viewPicker: showViewPicker && (
      <ToolbarViewPicker
        views={views}
        activeViewId={activeViewId}
        onLoadView={onLoadView}
        controlSize={controlSize}
        iconPx={iconPx}
        cardLayout={cardLayout}
      />
    ),
    saveView: showSave && (
      <ToolbarSaveView
        onSaveView={onSaveView}
        controlSize={controlSize}
        iconPx={iconPx}
        compact={compact}
        knobProps={knobProps}
      />
    ),
  };

  return (
    <XStack
      {...toolbarFrameProps(cardLayout)}
      // LC-39: flush band — no painted panel, so no horizontal inset.
      paddingVertical={knobProps.panelPadding.padding}
      paddingHorizontal={0}
      {...knobProps.gap}
      {...hairline.bottom}
      borderColor="$borderColor"
      flexWrap="nowrap"
      justifyContent={enableGlobalSearch && hasTrailing ? 'space-between' : 'flex-start'}
      role="toolbar"
      aria-label={t('Table toolbar')}
      aria-busy={isFetching || undefined}>
      {enableGlobalSearch && (
        <ToolbarSearch
          value={globalFilter}
          onChange={onGlobalFilterChange}
          onClear={enableFiltering ? onClearFilters : undefined}
          compact={compact}
          controlSize={controlSize}
          cardLayout={cardLayout}
        />
      )}

      {cardLayout ? <CardTrailing {...trailingProps} /> : hasTrailing && <InlineTrailing {...trailingProps} />}
    </XStack>
  );
};

export const DataTableToolbar = (props: DataTableToolbarProps) => <ToolbarLayout {...props} />;

export const DataTableCardToolbar = (props: DataTableToolbarProps) => (
  <ToolbarLayout
    {...props}
    cardLayout
  />
);
