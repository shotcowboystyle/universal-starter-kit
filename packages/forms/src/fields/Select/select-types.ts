import type { useInteractions } from '@floating-ui/react';
import type { useResolvedKnobs } from '@repo/theme';
import type { MouseEvent, RefObject } from 'react';

import type { SelectedOrder } from '../selected-order';

export interface SelectOption {
  value: string;
  label: string;
  /** Optional group label for grouping options */
  group?: string;
}

export type SelectValue = string | string[] | undefined;

export interface OverlayStyle {
  top: number;
  maxHeight: number;
}

export type SelectKnobProps = ReturnType<typeof useResolvedKnobs>['knobProps'];

export interface SelectItemHandlers {
  getItemProps: ReturnType<typeof useInteractions>['getItemProps'];
  handleSelect: (index: number, event?: MouseEvent) => void;
  setOpen: (open: boolean) => void;
  knobProps: SelectKnobProps;
  textColor: SelectKnobProps['textAccentColor'];
  /** Selected mark, already resolved to a paint. */
  markColor: string;
  allowSelectRef: RefObject<boolean>;
  allowMouseUpRef: RefObject<boolean>;
  selectTimeoutRef: RefObject<ReturnType<typeof setTimeout> | null>;
  isTypingRef: { current: { isTyping: boolean } };
  listItemsRef: RefObject<(HTMLElement | null)[]>;
  multiple?: boolean;
  kbNav: boolean;
  setKbNav: (next: boolean) => void;
}

export interface FloatingSelectCoreProps {
  options: SelectOption[];
  value: SelectValue;
  onValueChange?: (value: string | string[]) => void;
  onBlur?: (...args: never[]) => void;
  placeholder: string;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  /** When true, FieldLayout rendered `${id}-label` — wire aria-labelledby. */
  hasLabel?: boolean;
  knobProps: SelectKnobProps;
  groupLabel?: string;
  multiple?: boolean;
  selectedOrder?: SelectedOrder;
  dismissible?: boolean;
  native?: boolean;
}
