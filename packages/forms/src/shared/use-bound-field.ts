import type { KnobProps } from '@repo/theme';
import type { ReactNode } from 'react';
import { useProps } from 'tamagui';

import type { FieldLayoutProps } from '../FieldLayout';
import type { AnyFormApi } from '../types';

import { useFormField, useResolvedValidators } from './utils';
import type { FieldValidators } from './utils';

export interface BoundFieldInput {
  form?: AnyFormApi;
  id?: string;
  compact?: boolean;
  required?: boolean;
  validators?: FieldValidators;
  label?: ReactNode;
  name?: string;
}

/** What a bound field's layout/Field wrapper needs from its resolved props. */
export interface BoundFieldState {
  resolvedForm: AnyFormApi | undefined;
  resolvedValidators: FieldValidators | undefined;
  knobProps: KnobProps;
  id: string;
  name?: string;
  defaultValue?: unknown;
  mode?: 'value' | 'array';
  preserveValue?: boolean;
  label?: ReactNode;
  labelProps?: FieldLayoutProps['labelProps'];
  error?: string | boolean;
  helperText?: string;
  required?: boolean;
  size?: FieldLayoutProps['size'];
  disabled?: boolean;
  onBlur?: FieldLayoutProps['onBlur'];
  skeleton?: boolean;
}

/**
 * Resolves Tamagui props, the form/knobs/id and the effective validators every
 * TanStack-bound field starts with. Returns the resolved props with `id`
 * replaced by the resolved id.
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- isEmpty predicate contract of useResolvedValidators takes any field value
export const useBoundField = <P extends BoundFieldInput>(props: P, isEmpty?: (value: unknown) => boolean) => {
  const resolvedProps = useProps(props);
  const { form, id: idProp, compact, required, validators, label, name } = resolvedProps;
  const { resolvedForm, knobProps, id } = useFormField({ form, id: idProp, compact });
  const resolvedValidators = useResolvedValidators(required, validators, label, name, isEmpty);
  return { ...resolvedProps, resolvedForm, knobProps, id, resolvedValidators };
};
