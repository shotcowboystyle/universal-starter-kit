import { toValueArray } from '../../shared/multi-value';
import type { SelectionValue } from '../../shared/multi-value';
import { orderOptionsBySelected } from '../selected-order';
import type { SelectedOrder } from '../selected-order';

import type { ComboboxOption } from './combobox-types';

/**
 * A multi-select list puts the selected rows first only when it first opens;
 * it never reorders while searching or selecting. This pins that first order.
 */
export interface FirstOpenOrder {
  pinned: ComboboxOption[] | null;
  searched: boolean;
}

export const createFirstOpenOrder = (): FirstOpenOrder => ({ pinned: null, searched: false });

export const resetFirstOpenOrder = (order: FirstOpenOrder) => {
  order.pinned = null;
  order.searched = false;
};

interface OrderInput {
  filtered: ComboboxOption[];
  filter: string;
  open: boolean;
  multiple: boolean | undefined;
  value: SelectionValue;
  selectedOrder?: SelectedOrder;
}

/** The rows to show: natural order, except a multi-select's first un-searched open, which is pinned selected-first. */
export const sortForOpenList = (
  order: FirstOpenOrder,
  { filtered, filter, open, multiple, value, selectedOrder }: OrderInput,
) => {
  if (filter.trim()) {
    order.searched = true;
    return filtered;
  }
  if (!multiple || !open || order.searched) {
    return filtered;
  }
  order.pinned ??= orderOptionsBySelected(filtered, toValueArray(value), selectedOrder);
  return order.pinned;
};
