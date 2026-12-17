import { useCallback, useEffect, useState } from 'react';

/**
 * Display state for a field used outside a form: follows the controlled
 * `value`, and reports each change through both the canonical `onChange` and
 * the deprecated `onValueChange` alias from a single emit.
 */
export const useStandaloneValue = ({
  controlledValue,
  initial,
  onChange,
  onValueChange,
}: {
  controlledValue: string | undefined;
  initial: string;
  onChange: ((value: string) => void) | undefined;
  onValueChange: ((value: string) => void) | undefined;
}) => {
  const [standaloneValue, setStandaloneValue] = useState<string>(initial);

  // oxlint-disable-next-line react-doctor/no-derived-state-effect -- the controlled `value` re-seeds the local edit state each time it changes
  useEffect(() => {
    if (controlledValue !== undefined) {
      // oxlint-disable-next-line react/set-state-in-effect, react-doctor/no-derived-state -- adopts the controlled `value` prop into display state; the user also edits this value locally
      setStandaloneValue(controlledValue);
    }
  }, [controlledValue]);

  const emitValueChange = useCallback(
    (newValue: string) => {
      onChange?.(newValue);
      onValueChange?.(newValue);
    },
    [onChange, onValueChange],
  );

  const handleStandaloneChange = useCallback(
    (newValue: string) => {
      setStandaloneValue(newValue);
      emitValueChange(newValue);
    },
    [emitValueChange],
  );

  return { standaloneValue, handleStandaloneChange, emitValueChange };
};
