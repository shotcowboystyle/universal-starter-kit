/**
 * Native DatePicker — OS calendar (iOS inline / Android dialog).
 *
 * Replaces `index.tsx` on native via Metro. Sibling pickers (range, month,
 * calendar) stay the catalog implementations.
 */
import type { DeepKeys, DeepValue } from '@tanstack/form-core';

import { t } from '../../shared/t';
import type { Validator } from '../../types';

import { DatePicker as CatalogDatePicker } from './catalog';
import type { DatePickerProps } from './catalog';
import { NativeSheetPicker } from './NativeSheetControl';
import { formatDateDisplay } from './parts';

export type { DatePickerProps } from './catalog';

export type { ViewMode } from './parts';
export { MultiDatePicker } from './MultiDatePicker';
export type { MultiDatePickerProps } from './MultiDatePicker';
export { DateRangePicker } from './DateRangePicker';
export type { DateRange, DateRangePickerProps } from './DateRangePicker';
export { Calendar } from './Calendar';
export type { CalendarProps, CalendarMode } from './Calendar';
export { MonthPicker } from './MonthPicker';
export type { MonthPickerProps, MonthPickerValue } from './MonthPicker';
export { DatetimePicker } from './DatetimePicker';
export type { DatetimePickerProps } from './DatetimePicker';

const NativeDatePicker = (props: DatePickerProps) => (
  <NativeSheetPicker
    props={props}
    mode="date"
    a11yLabel={t('Date')}
    defaultPlaceholder={t('Select date')}
    formatDisplay={formatDateDisplay}
  />
);

export const DatePicker = <
  TParentData,
  TName extends DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> | undefined = undefined,
  TFormValidator extends Validator<TParentData> | undefined = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
>(
  props: DatePickerProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
) => (props.native === false ? <CatalogDatePicker {...props} /> : <NativeDatePicker {...props} />);
