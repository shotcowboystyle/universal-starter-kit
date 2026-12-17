import { formatAbsoluteDateTime } from '@repo/theme';
/**
 * Native DatetimePicker — iOS calendar then time wheel; Android date then time.
 */
import type { DeepKeys, DeepValue } from '@tanstack/form-core';

import { t } from '../../shared/t';
import type { Validator } from '../../types';

import { DatetimePicker as CatalogDatetimePicker } from './DatetimePicker.catalog';
import type { DatetimePickerProps } from './DatetimePicker.catalog';
import { NativeSheetPicker } from './NativeSheetControl';

type TimeFormat = '12h' | '24h';

export type { DatetimePickerProps } from './DatetimePicker.catalog';

const formatDatetimeDisplay = (date: Date | null, timeFormat: TimeFormat, showSeconds: boolean): string => {
  if (date == null) {
    return '';
  }
  return formatAbsoluteDateTime(date, {
    year: 'always',
    hour12: timeFormat === '12h',
    seconds: showSeconds,
  });
};

const NativeDatetimePicker = <
  TParentData,
  TName extends DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> = undefined,
  TFormValidator extends Validator<TParentData> = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
>(
  props: DatetimePickerProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
) => (
  <NativeSheetPicker
    props={props}
    mode="datetime"
    a11yLabel={t('Date and time')}
    defaultPlaceholder={t('Select date & time')}
    formatDisplay={(date) => formatDatetimeDisplay(date, props.timeFormat ?? '12h', props.showSeconds ?? false)}
  />
);

export const DatetimePicker = <
  TParentData,
  TName extends DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> = undefined,
  TFormValidator extends Validator<TParentData> = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
>(
  props: DatetimePickerProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
) => (props.native === false ? <CatalogDatetimePicker {...props} /> : <NativeDatetimePicker {...props} />);
