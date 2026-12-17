import type { DeepKeys, DeepValue } from '@tanstack/form-core';

import type { FormFieldProps } from './FieldLayout';
import type { useResolvedValidators } from './shared/utils';
import type { FieldComponentProps, Validator } from './types';

/**
 * Props every TanStack-bound field accepts: the layout props, the field
 * component props, and a read-only switch. Each field adds its own options.
 */
export type TanstackFieldProps<
  TParentData,
  TName extends DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>>,
  TFormValidator extends Validator<TParentData>,
  TData extends DeepValue<TParentData, TName>,
> = Omit<
  FormFieldProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
  // "onChange": FormFieldProps carries the DOM ChangeEventHandler from
  // YStackProps; these fields expose a canonical value callback instead.
  'children' | 'field' | 'onChange'
> &
  Partial<
    Omit<FieldComponentProps<TParentData, TName, TFieldValidator, TFormValidator, TData>, 'children' | 'validators'>
  > & {
    validators?: Parameters<typeof useResolvedValidators>[1];
    readOnly?: boolean;
  };
