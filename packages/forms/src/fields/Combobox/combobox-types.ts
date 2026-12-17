import type { useInteractions } from '@floating-ui/react';
import type { useResolvedKnobs } from '@repo/theme';
import type { MouseEvent, KeyboardEvent, ReactNode, RefObject } from 'react';

import type { SelectionValue } from '../../shared/multi-value';
import type { SelectedOrder } from '../selected-order';

export interface ComboboxOption {
  value: string;
  label: string;
  keywords?: string;
  /** Optional group label for grouping options */
  group?: string;
  /** Optional secondary line (muted) rendered under the label, e.g. a doc description */
  description?: string;
}

// A handler may return nothing or a cleanup function, so `void` must stay in the return union.
// oxlint-disable-next-line typescript/no-invalid-void-type -- return-position void keeps callbacks that return nothing assignable
export type SearchHandler = (query: string) => void | (() => void);

// oxlint-disable-next-line typescript/no-invalid-void-type -- return-position void keeps callbacks that return nothing assignable
export type CreateHandler = (value: string) => ComboboxOption | void;

export type TriggerRender = (selected: ComboboxOption | ComboboxOption[] | undefined, open: boolean) => ReactNode;

export type KnobProps = ReturnType<typeof useResolvedKnobs>['knobProps'];

export interface ComboboxItemHandlers {
  getItemProps: ReturnType<typeof useInteractions>['getItemProps'];
  onSelect: (option: ComboboxOption, index: number, event?: MouseEvent) => void;
  onItemHover?: (e: MouseEvent<HTMLElement>) => void;
  onItemKeyDown?: (e: KeyboardEvent, index: number) => void;
  knobProps: KnobProps;
  textColor: string;
  /** Selected mark, already resolved to a paint. */
  markColor: string;
  listItemsRef: RefObject<(HTMLElement | null)[]>;
}

export interface FloatingComboboxCoreProps {
  options: ComboboxOption[];
  value: SelectionValue;
  onValueChange?: (value: string | string[]) => void;
  onBlur?: (...args: never[]) => void;
  placeholder: string;
  searchPlaceholder: string;
  emptyMessage: string;
  onSearch?: SearchHandler;
  loading?: boolean;
  searchError?: string;
  valueLabel?: string;
  clearable?: boolean;
  onLoadMore?: () => void;
  hasMore?: boolean;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  hasLabel?: boolean;
  tabIndexOverride?: number;
  popoverWidth?: number;
  trigger?: TriggerRender;
  triggerSizing?: 'stretch' | 'content';
  knobProps: KnobProps;
  multiple?: boolean;
  selectedOrder?: SelectedOrder;
  dismissible?: boolean;
  creatable?: boolean;
  onCreate?: CreateHandler;
  createLabel?: string;
  hideSearch?: boolean;
  searchValue?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}
