import { useCallback, useRef } from 'react';

import { t } from '../../shared/t';

import type { NativePickerMode } from './file-picker-types';
import { pickFilesNatively } from './native-file-picker';
import { classifyPick } from './pick-outcome';

/** Holds `flag` true for the duration of `task`, releasing it even when `task` throws. */
const holdFlag = async (flag: { current: boolean }, task: () => Promise<void>): Promise<void> => {
  flag.current = true;
  try {
    await task();
  } finally {
    flag.current = false;
  }
};

interface NativePickerInput<TData> {
  accept: string | undefined;
  multiple: boolean;
  pickerMode: NativePickerMode;
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  handleFileSelect: (files: File[], onValueChange?: (nextValue: TData) => void) => void;
  setValidationError: (message: string | undefined) => void;
}

/**
 * Native has no <input type="file">. The same press opens the OS picker and
 * routes its result through the identical validate → setState → field path,
 * so `accept`, `maxSize`, `multiple` and the removal list behave as on web.
 */
export const useNativePicker = <TData>({
  accept,
  multiple,
  pickerMode,
  disabled,
  readOnly,
  handleFileSelect,
  setValidationError,
}: NativePickerInput<TData>) => {
  const inFlightRef = useRef(false);
  return useCallback(
    async (onValueChange?: (nextValue: TData) => void, onBlurHandler?: () => void) => {
      if (disabled || readOnly || inFlightRef.current) {
        return;
      }
      await holdFlag(inFlightRef, async () => {
        const outcome = await pickFilesNatively({ accept, multiple, mode: pickerMode });
        const kind = classifyPick(outcome);
        const failure = new Map([
          ['unavailable', t('No file picker is available on this device.')],
          ['denied', t('Permission to open your photo library was denied.')],
        ]).get(kind);
        if (failure !== undefined) {
          setValidationError(failure);
          return;
        }
        if (kind === 'ignored') {
          return;
        }
        // The picked shape is `{ uri, name, type, size }` — what React Native's
        // FormData accepts for a multipart upload — not a DOM File. Everything
        // downstream reads name/size/type only, so this cast is the whole bridge.
        // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- SAFETY: NativePickedFile and File share no type overlap; downstream reads only name/size/type/uri (see above)
        handleFileSelect(outcome.files as unknown as File[], onValueChange);
        onBlurHandler?.();
      });
    },
    [accept, disabled, handleFileSelect, multiple, pickerMode, readOnly, setValidationError],
  );
};
