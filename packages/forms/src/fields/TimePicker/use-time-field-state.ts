import { useEffect, useState } from 'react';

import { t } from '../../shared/t';
import { useFormField, useResolvedValidators } from '../../shared/utils';

import type { TimePickerProps } from './catalog';
import { isValidTimeString } from './parts';

type TimeFieldInput = Pick<
  TimePickerProps,
  'form' | 'id' | 'compact' | 'label' | 'required' | 'validators' | 'name' | 'value' | 'defaultValue'
>;

/** Field plumbing and open/value state shared by the web and native TimePicker. */
export const useTimeFieldState = ({
  form,
  id: idProp,
  compact,
  label,
  required,
  validators,
  name,
  value: valueProp,
  defaultValue,
}: TimeFieldInput) => {
  const { resolvedForm, knobProps, id } = useFormField({ form, id: idProp, compact });
  const hasLabel = Boolean(label);
  const resolvedValidators = useResolvedValidators(required, validators, label, name);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<string>(() => valueProp ?? defaultValue ?? '');
  useEffect(() => {
    if (valueProp === undefined) {
      return;
    }
    // oxlint-disable-next-line react/set-state-in-effect -- adopts the controlled `value` prop into display state
    setValue(valueProp);
  }, [valueProp]);
  const valueIsInvalid = !!value.trim() && !isValidTimeString(value);
  const formatError = valueIsInvalid ? t('Invalid time value') : undefined;
  return {
    resolvedForm,
    knobProps,
    id,
    hasLabel,
    resolvedValidators,
    open,
    setOpen,
    value,
    setValue,
    valueIsInvalid,
    formatError,
  };
};
