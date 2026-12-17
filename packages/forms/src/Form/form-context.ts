import type { AnyFormApi, FormApi } from '@tanstack/react-form';
import { createContext, useContext } from 'react';

import { resolveEffectiveValidateOn } from './validate-on';
import type { FormValidateOn } from './validate-on';

// oxlint-disable-next-line typescript/no-explicit-any -- FormApi carries 11 validator type parameters that differ per form; `any` is the only argument that accepts them all
export type FormApiFor<TFormData> = FormApi<TFormData, any, any, any, any, any, any, any, any, any, any, any>;

export const FormContext = createContext<AnyFormApi | undefined>(undefined);

/**
 * The enclosing form. Outside a `<Form>` the value is `undefined` at runtime
 * (callers such as `useFormField` fall back to an explicit `form` prop).
 */
// oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the default shape of a form's values when the caller names none
export type DefaultFormValues = Record<string, unknown>;

export const useFormContext = <TParentData = DefaultFormValues>(): FormApiFor<TParentData> =>
  // SAFETY: every field and action rendered inside a <Form> sees the form it provides; callers outside one pass an explicit `form` and never read this value.
  // oxlint-disable-next-line typescript/no-non-null-assertion -- see the SAFETY note above
  useContext(FormContext)!;

export interface FormValidateContextValue {
  validateOn: FormValidateOn;
  /** True after ≥1 submit attempt (upgrades `"submit"` → blur-then-change). */
  hasSubmitted: boolean;
}

const defaultValidateContext: FormValidateContextValue = {
  validateOn: 'submit',
  hasSubmitted: false,
};

export const FormValidateContext = createContext<FormValidateContextValue>(defaultValidateContext);

export const useFormValidate = (): FormValidateContextValue => useContext(FormValidateContext);

export type FormSaveMode = 'embedded' | 'declarative';

export interface FormSaveModeContextValue {
  mode: FormSaveMode;
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a committed field value can be of any field type; the consumer owns the interpretation
  onAutoCommit?: (name: string, value: unknown) => void;
}

const defaultSaveMode: FormSaveModeContextValue = { mode: 'embedded' };

/** Declarative forms stage text/checkbox/radio; switches auto-commit. */
export const FormSaveModeContext = createContext<FormSaveModeContextValue>(defaultSaveMode);

export const useFormSaveMode = (): FormSaveModeContextValue => useContext(FormSaveModeContext);

/**
 * Effective timing for the current FormValidate context.
 * @internal
 */
export const useEffectiveValidateOn = () => {
  const { validateOn, hasSubmitted } = useFormValidate();
  return resolveEffectiveValidateOn(validateOn, hasSubmitted);
};
