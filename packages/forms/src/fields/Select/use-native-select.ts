import { wasKeyboardFocus } from '@repo/theme';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { TamaguiElement } from 'tamagui';

import { toValueArray } from '../../shared/multi-value';
import { orderOptionsBySelected } from '../selected-order';

import { listKeyAction, nextListIndex } from './select-keys';
import type { FloatingSelectCoreProps } from './select-types';
import { toggleValue } from './select-values';
import { useSelectedValues } from './use-floating-select';

interface NativeKeyboard {
  setKbNav: (next: boolean) => void;
}

/** Sheet-select state: which row is highlighted, the display order, and select/keyboard handling. */
export const useNativeSelect = (props: FloatingSelectCoreProps, kb: NativeKeyboard) => {
  const { options, value, onValueChange, onBlur, multiple, selectedOrder } = props;
  const { setKbNav } = kb;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(0);
  const listRef = useRef<TamaguiElement | null>(null);
  const { getLabel, selectedValues, handleDismiss } = useSelectedValues({ options, value, multiple, onValueChange });

  const selectedOption = useMemo(
    () => (multiple ? undefined : options.find((o) => o.value === value)),
    [options, value, multiple],
  );

  const isSelected = useCallback(
    (optionValue: string) => (multiple ? selectedValues.includes(optionValue) : optionValue === value),
    [multiple, selectedValues, value],
  );

  const displayOptions = useMemo(() => {
    if (!multiple) {
      return options;
    }
    return orderOptionsBySelected(options, toValueArray(value), selectedOrder);
  }, [options, value, multiple, selectedOrder]);

  const selectedIndex = displayOptions.findIndex((o) => o.value === value);
  useEffect(() => {
    if (open) {
      // oxlint-disable-next-line react-doctor/no-chain-state-updates, react/set-state-in-effect -- the highlighted row must reset to the selection each time the sheet opens; open is driven by FloatingPanel so there is no event to hang this on
      setActiveIndex(selectedIndex === -1 ? 0 : selectedIndex);
      requestAnimationFrame(() => listRef.current?.focus());
    }
  }, [open, selectedIndex]);

  const handleSelect = useCallback(
    (optionValue: string) => {
      if (multiple) {
        onValueChange?.(toggleValue(toValueArray(value), optionValue));
      } else {
        onValueChange?.(optionValue);
        setOpen(false);
        onBlur?.();
      }
    },
    [onValueChange, onBlur, multiple, value],
  );

  const selectActive = useCallback(() => {
    const option = displayOptions[activeIndex ?? -1];
    if (option !== undefined) {
      handleSelect(option.value);
    }
  }, [displayOptions, activeIndex, handleSelect]);

  const handleListKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const count = displayOptions.length;
      const action = count === 0 ? null : listKeyAction(e);
      if (action === null) {
        return;
      }
      e.preventDefault();
      if (action === 'activate') {
        e.stopPropagation();
        selectActive();
        return;
      }
      setKbNav(true);
      setActiveIndex((prev) => nextListIndex(prev, action === 'down', count));
    },
    [displayOptions, selectActive, setKbNav],
  );

  const handleListFocus = useCallback(() => {
    setKbNav(wasKeyboardFocus());
  }, [setKbNav]);

  return {
    open,
    setOpen,
    activeIndex,
    setActiveIndex,
    listRef,
    getLabel,
    selectedValues,
    handleDismiss,
    selectedOption,
    isSelected,
    displayOptions,
    handleSelect,
    handleListKeyDown,
    handleListFocus,
  };
};

export type NativeSelect = ReturnType<typeof useNativeSelect>;
