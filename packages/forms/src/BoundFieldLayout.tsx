import type { ReactNode } from 'react';

import { Field, FieldLayout } from './FieldLayout';
import type { FieldLayoutProps } from './FieldLayout';
import { getFieldError, mergeFieldHandler } from './shared/utils';
import type { FieldValidators } from './shared/utils';
import type { AnyFormApi, SimpleFieldApi } from './types';

/** Props shared by every form field, ahead of its own value and options. */
export interface BaseFieldProps {
  name?: string;
  form?: AnyFormApi;
  validators?: FieldValidators;
  label?: FieldLayoutProps['label'];
  labelProps?: FieldLayoutProps['labelProps'];
  helperText?: string;
  error?: string | boolean;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  size?: FieldLayoutProps['size'];
  id?: string;
}

/** Base props for a field with a single typed value. */
export interface ValueFieldProps<TValue> extends BaseFieldProps {
  value?: TValue;
  defaultValue?: TValue;
  onChange?: (value: TValue) => void;
  onBlur?: FieldLayoutProps['onBlur'];
}

/** Base props for a field whose value is a string. */
export type StringFieldProps = ValueFieldProps<string>;

interface BoundFieldLayoutProps<TValue> extends Omit<FieldLayoutProps, 'onBlur' | 'children'> {
  form: AnyFormApi;
  name: string;
  defaultValue?: TValue;
  validators?: FieldValidators;
  onBlur?: FieldLayoutProps['onBlur'];
  /** Renders the control, given the bound field and the error (prop error wins over field error). */
  children: (field: SimpleFieldApi<TValue>, error: string | boolean | undefined) => ReactNode;
}

/** A FieldLayout bound to a form field: resolves the error and merges the field's blur handler. */
export const BoundFieldLayout = <TValue,>({
  form,
  name,
  defaultValue,
  validators,
  error,
  onBlur,
  children,
  ...layoutProps
}: BoundFieldLayoutProps<TValue>) => (
  <Field
    form={form}
    name={name}
    defaultValue={defaultValue}
    validators={validators}>
    {(field) => {
      const resolvedError = getFieldError(field, error);
      return (
        <FieldLayout
          {...layoutProps}
          error={resolvedError}
          onBlur={mergeFieldHandler(field, 'handleBlur', onBlur)}>
          {children(field, resolvedError)}
        </FieldLayout>
      );
    }}
  </Field>
);
