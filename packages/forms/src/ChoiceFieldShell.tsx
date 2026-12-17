import type { ReactNode } from 'react';

import { Field, FieldLayout } from './FieldLayout';
import type { FieldLayoutProps } from './FieldLayout';
import { Input as InputParts } from './InputParts';
import { getFieldError, mergeFieldHandler } from './shared/utils';
import type { FieldValidators } from './shared/utils';
import type { AnyFormApi } from './types';

type ChoiceValue = string | string[] | undefined;

interface ChoiceFieldShellProps extends Omit<FieldLayoutProps, 'children' | 'error' | 'onBlur'> {
  /** Resolved form; with `name` it selects the form-bound branch, else the standalone one. */
  form: AnyFormApi | undefined;
  name?: string;
  defaultValue?: ChoiceValue;
  validators?: FieldValidators;
  error?: string | boolean;
  onBlur?: (...args: never[]) => void;
  /** Size of the InputParts frame around the control. */
  inputSize: ComponentSize;
  /** Value and change handler used when there is no form field (standalone, possibly controlled). */
  standaloneValue: ChoiceValue;
  standaloneChange?: (value: string | string[]) => void;
  renderControl: (
    value: ChoiceValue,
    onChange?: (value: string | string[]) => void,
    onBlur?: (...args: never[]) => void,
  ) => ReactNode;
}

type ComponentSize = Parameters<typeof InputParts>[0]['size'];

/** Field chrome for the select-like fields: standalone layout, or a form-bound Field around the same control. */
export const ChoiceFieldShell = ({
  form,
  name,
  defaultValue,
  validators,
  error,
  onBlur,
  inputSize,
  standaloneValue,
  standaloneChange,
  renderControl,
  ...layoutProps
}: ChoiceFieldShellProps) => {
  if (form == null || name == null || name === '') {
    return (
      <FieldLayout
        {...layoutProps}
        error={error}>
        <InputParts size={inputSize}>{renderControl(standaloneValue, standaloneChange, onBlur)}</InputParts>
      </FieldLayout>
    );
  }

  return (
    <Field<object, string, ChoiceValue>
      form={form}
      name={name}
      defaultValue={defaultValue}
      validators={validators}>
      {(field) => (
        <FieldLayout
          {...layoutProps}
          error={getFieldError(field, error)}>
          <InputParts size={inputSize}>
            {renderControl(
              field.state.value,
              (value) => {
                field.handleChange(value);
              },
              mergeFieldHandler(field, 'handleBlur', onBlur),
            )}
          </InputParts>
        </FieldLayout>
      )}
    </Field>
  );
};
