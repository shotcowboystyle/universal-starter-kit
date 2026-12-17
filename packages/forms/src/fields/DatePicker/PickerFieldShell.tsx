import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { Field, FieldLayout } from '../../FieldLayout';
import { Input as InputParts } from '../../InputParts';
import type { BoundFieldState } from '../../shared/use-bound-field';
import { getFieldError, hasErrorValue, mergeFieldHandler } from '../../shared/utils';
import { Skeleton } from '../../Skeleton';

interface PickerFieldShellProps<TValue> {
  /** The picker's resolved props, as returned by `useBoundField`. */
  bound: BoundFieldState;
  /** Also hand `onBlur` to the FieldLayout when standalone (the control otherwise owns blur). */
  layoutOnBlur?: boolean;
  /** Size of the InputParts frame around the control. */
  inputSize: ComponentProps<typeof InputParts>['size'];
  /** Replaces the default skeleton (a FieldLayout around a rounded block). */
  renderSkeleton?: () => ReactElement;
  /** Change handler passed to the control when standalone (no form field to commit into). */
  standaloneChange?: (value: TValue) => void;
  /** Mirrors the live field value into the picker's display state (form branch only). */
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the live TanStack field value is untyped; each picker's sync component owns coercion
  renderSync: (value: unknown) => ReactNode;
  renderControl: (hasError: boolean, blurHandler?: () => void, fieldChange?: (value: TValue) => void) => ReactNode;
}

/**
 * The field chrome shared by the date and time pickers: skeleton, standalone
 * FieldLayout, and the form-bound Field with its value sync. The picker only
 * supplies the control.
 */
export const PickerFieldShell = <TValue,>({
  bound,
  layoutOnBlur = false,
  inputSize,
  renderSkeleton,
  standaloneChange,
  renderSync,
  renderControl,
}: PickerFieldShellProps<TValue>) => {
  const {
    resolvedForm: form,
    resolvedValidators: validators,
    knobProps,
    id,
    name,
    defaultValue,
    mode,
    preserveValue,
    label,
    labelProps,
    error,
    helperText,
    required,
    size,
    disabled,
    onBlur,
    skeleton,
  } = bound;
  if (skeleton) {
    return (
      renderSkeleton?.() ?? (
        <FieldLayout
          id={id}
          label={label}
          size={size}
          knobProps={knobProps}>
          <Skeleton
            variant="rounded"
            width="100%"
            height={knobProps.sizeToken}
          />
        </FieldLayout>
      )
    );
  }

  if (form == null || name == null || name === '') {
    return (
      <FieldLayout
        id={id}
        label={label}
        labelProps={labelProps}
        error={error}
        helperText={helperText}
        required={required}
        size={size}
        knobProps={knobProps}
        onBlur={layoutOnBlur ? onBlur : undefined}
        // FieldLayout owns the dimWhole assembly dim (keepLabel pins
        // the sibling label/helper readable) — it needs the disabled state.
        disabled={disabled}>
        <InputParts size={inputSize}>{renderControl(hasErrorValue(error), undefined, standaloneChange)}</InputParts>
      </FieldLayout>
    );
  }

  return (
    <Field
      defaultValue={defaultValue}
      form={form}
      mode={mode}
      name={name}
      preserveValue={preserveValue}
      validators={validators}>
      {(field) => {
        const resolvedError = getFieldError(field, error);
        return (
          <>
            {/* The form branch displays from the picker's own state — keep it
                synced to the live field value (late seeds / programmatic updates). */}
            {renderSync(field.state.value)}
            <FieldLayout
              id={id}
              label={label}
              labelProps={labelProps}
              error={resolvedError}
              helperText={helperText}
              required={required}
              size={size}
              knobProps={knobProps}
              disabled={disabled}>
              <InputParts size={inputSize}>
                {renderControl(
                  hasErrorValue(resolvedError),
                  mergeFieldHandler(field, 'handleBlur', onBlur),
                  mergeFieldHandler(field, 'handleChange'),
                )}
              </InputParts>
            </FieldLayout>
          </>
        );
      }}
    </Field>
  );
};
