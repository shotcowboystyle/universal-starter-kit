import { useUrlState } from '@repo/router';
import { Preset, useResolvedKnobs } from '@repo/theme';
import { useForm, useSelector } from '@tanstack/react-form';
import type { AnyFormApi, FormOptions } from '@tanstack/react-form';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Form as TamaguiForm, XStack, YStack, isWeb } from 'tamagui';
import type { TamaguiElement, FormProps as TamaguiFormProps } from 'tamagui';

import { ContextualSaveBar } from '../ContextualSaveBar';
import type { ContextualSaveBarProps } from '../ContextualSaveBar';
import { ErrorSummary, collectFormFieldErrors } from '../ErrorSummary';
import type { ErrorSummaryItem } from '../ErrorSummary';
import { RequiredMarkingContext, mapHouseRequiredMarking } from '../required-marking';

import { FormContext, FormSaveModeContext, FormValidateContext } from './form-context';
import type { FormApiFor, FormSaveModeContextValue } from './form-context';
import { getFormSubmission } from './submission-controller';
import type { FormValidateOn } from './validate-on';

export {
  FormContext,
  useFormContext,
  FormValidateContext,
  useFormValidate,
  FormSaveModeContext,
  useFormSaveMode,
  useEffectiveValidateOn,
} from './form-context';
export type { FormValidateContextValue, FormSaveMode, FormSaveModeContextValue } from './form-context';
export type { FormValidateOn } from './validate-on';
export { resolveEffectiveValidateOn, remapValidatorsForTiming, type EffectiveValidateOn } from './validate-on';

// oxlint-disable-next-line typescript/no-explicit-any -- same 11 per-form validator type parameters as FormApiFor
type FormOptionsFor<TFormData> = FormOptions<TFormData, any, any, any, any, any, any, any, any, any, any, any>;

export interface FormProps<TFormData, _TFormValidator = unknown> extends Omit<TamaguiFormProps, 'onSubmit'> {
  children: ReactNode;
  form?: FormApiFor<TFormData>;
  formOptions?: FormOptionsFor<TFormData>;
  onSubmit?: (values: TFormData) => void | Promise<void>;
  syncWithUrl?: boolean;
  urlDebounceMs?: number;
  submitText?: string;
  /**
   * When true (default), render {@link ErrorSummary} above fields after a
   * failed submit that produced field errors. Set false to opt out
   * (embedded/inline forms).
   */
  showErrorSummary?: boolean;
  /** Heading for the auto ErrorSummary. */
  errorSummaryTitle?: string;
  /**
   * Preferred validation timing. Default `"submit"`.
   * After the first submit attempt, `"submit"` remaps field `onSubmit`
   * validators onto blur + change so errors clear live (blur-then-change).
   * Explicit `"blur"` / `"change"` always attach those listeners.
   */
  validateOn?: FormValidateOn;
  /**
   * Nested scale. Steps space/density down one level and wraps
   * descendants in a compact density Preset so fields inherit the same
   * gaps without a per-field `compact` prop. Density/space still own
   * gaps; size still owns control height (density≠size).
   */
  compact?: boolean;
  /**
   * Desk/record surfaces where the form IS the route. Renders
   * {@link ContextualSaveBar} and puts fields in declarative save mode —
   * text/checkbox/radio stage; Switch auto-commits and never raises the bar.
   * Resting/embedded forms keep {@link FormActions}.
   */
  saveBar?: boolean | ContextualSaveBarProps;
}

const AutoErrorSummary = ({
  form,
  title,
  formElement,
}: {
  form: AnyFormApi;
  title?: string;
  formElement: HTMLElement | null;
}) => {
  const fieldMeta = useSelector(form.store, (state) => state.fieldMeta);
  const submissionAttempts = useSelector(form.store, (state) => state.submissionAttempts);
  if (submissionAttempts < 1) {
    return null;
  }
  const errors: ErrorSummaryItem[] = collectFormFieldErrors(fieldMeta);
  if (errors.length === 0) {
    return null;
  }
  return (
    <ErrorSummary
      errors={errors}
      title={title}
      formElement={formElement}
    />
  );
};

const FormValidateProvider = ({
  form,
  validateOn,
  children,
}: {
  form: AnyFormApi;
  validateOn: FormValidateOn;
  children: ReactNode;
}) => {
  const submissionAttempts = useSelector(form.store, (state) => state.submissionAttempts);
  const hasSubmitted = submissionAttempts >= 1;
  const value = useMemo(() => ({ validateOn, hasSubmitted }), [validateOn, hasSubmitted]);
  return <FormValidateContext.Provider value={value}>{children}</FormValidateContext.Provider>;
};

/** Nothing to tear down when an effect has no subscription to remove. */
const noopCleanup = () => {
  // Intentionally empty: the effect registered nothing.
};

/** Props for the save bar: the object form's own props, nothing for `true`, `false` or omitted. */
const saveBarPropsFor = (saveBar: FormProps<object>['saveBar']): ContextualSaveBarProps =>
  saveBar === true || saveBar === false || saveBar === undefined ? {} : saveBar;

/** Mirror form state into the URL while `syncWithUrl` is on. */
const useUrlSync = <TFormData extends object>(
  form: FormApiFor<TFormData>,
  syncWithUrl: boolean,
  setUrlState: (values: TFormData) => void,
) => {
  useEffect(() => {
    if (!syncWithUrl) {
      return noopCleanup;
    }

    const subscription = form.store.subscribe(() => {
      const { values } = form.store.state;
      setUrlState(values);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [form, syncWithUrl, setUrlState]);
};

/** Capture the native form element for ErrorSummary focus targeting (web). */
const useFormElement = () => {
  const [formElement, setFormElement] = useState<HTMLElement | null>(null);
  const setFormRef = useCallback((node: TamaguiElement | null) => {
    if (!isWeb || !(node instanceof HTMLElement)) {
      setFormElement(null);
      return;
    }
    setFormElement(node.tagName === 'FORM' ? node : (node.querySelector<HTMLElement>('form') ?? node));
  }, []);
  return { formElement, setFormRef };
};

/**
 * House `formAutofocus`: default off (a11y). Only focus first control when knob is on.
 * `children` is deliberately a dependency: fields mount with the children, and the
 * first control can only be focused once it exists.
 */
const useFormAutofocus = (enabled: boolean, formElement: HTMLElement | null, children: ReactNode) => {
  const didAutofocusRef = useRef(false);
  useEffect(() => {
    if (!enabled || !isWeb || didAutofocusRef.current) {
      return;
    }
    const first = formElement?.querySelector<HTMLElement>(
      'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])',
    );
    if (!first) {
      return;
    }
    first.focus();
    didAutofocusRef.current = true;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- re-run when children change so the first control is found once it mounts
  }, [enabled, children, formElement]);
};

/**
 * Submit through the controller, ignoring a second fire while a submission is in flight.
 * v3's Tamagui Form already prevents the native submit and calls back with
 * `(values, details)` rather than the event, so the handler takes no arguments.
 */
const useSubmitHandler = (form: AnyFormApi) =>
  useMemo(
    () => () => {
      // Guard against double-fire while a submission is already in flight
      if (form.state.isSubmitting) {
        return;
      }
      // Trigger Tanstack Form's handleSubmit which calls our onSubmit callback
      void getFormSubmission(form).submit();
    },
    [form],
  );

/** Declarative save mode (and the bar's own props) when `saveBar` is on, embedded otherwise. */
const useSaveMode = (saveBar: FormProps<object>['saveBar']) => {
  const saveBarProps = saveBarPropsFor(saveBar);
  const hasSaveBar = saveBar !== undefined && saveBar !== false;
  const { onAutoCommit } = saveBarProps;
  const saveMode = useMemo<FormSaveModeContextValue>(
    () => ({ mode: hasSaveBar ? 'declarative' : 'embedded', onAutoCommit }),
    [hasSaveBar, onAutoCommit],
  );
  return { saveBarProps, hasSaveBar, saveMode };
};

/** The form instance: the provided one, or one built from `formOptions` seeded from the URL when asked. */
const useFormModel = <TFormData extends object>({
  form: providedForm,
  formOptions,
  onSubmit,
  syncWithUrl = false,
  urlDebounceMs = 500,
}: Pick<FormProps<TFormData>, 'form' | 'formOptions' | 'onSubmit' | 'syncWithUrl' | 'urlDebounceMs'>) => {
  // Get URL state — always call the hook, only use its values when syncWithUrl is true
  const [urlState, setUrlState] = useUrlState<TFormData>(
    // SAFETY: an empty object is only a placeholder default; it is read back only when syncWithUrl is true, and then the router deserializes URL params against these defaults.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- placeholder default described above
    formOptions?.defaultValues ?? ({} as TFormData),
    {
      debounceMs: urlDebounceMs,
    },
  );

  // Use a ref to always call the latest onSubmit
  const onSubmitRef = useRef(onSubmit);
  useEffect(() => {
    onSubmitRef.current = onSubmit;
  }, [onSubmit]);

  // Create form with URL state as default values.
  // Pass a minimal empty config when providedForm is given so the inner form is a no-op.
  const defaultForm = useForm(
    providedForm
      ? {}
      : {
          ...formOptions,
          defaultValues: syncWithUrl ? urlState : formOptions?.defaultValues,
          onSubmit: async ({ value, formApi }) => {
            // Call the component's onSubmit prop via ref to get latest value
            if (onSubmitRef.current) {
              await onSubmitRef.current(value);
            }
            // Also call formOptions onSubmit if provided (but not twice)
            else if (formOptions?.onSubmit) {
              await formOptions.onSubmit({ value, formApi, meta: {} });
            }
          },
        },
  );

  const form = providedForm ?? defaultForm;
  useUrlSync(form, syncWithUrl, setUrlState);
  return form;
};

type FormLayoutProps = Pick<
  FormProps<object>,
  'children' | 'showErrorSummary' | 'errorSummaryTitle' | 'compact' | 'validateOn'
> & {
  form: AnyFormApi;
  formElement: HTMLElement | null;
  hasSaveBar: boolean;
  saveBarProps: ContextualSaveBarProps | undefined;
  tamaguiFormProps: Omit<TamaguiFormProps, 'onSubmit'>;
  knobProps: ReturnType<typeof useResolvedKnobs>['knobProps'];
  onSubmit: () => void;
  setFormRef: ReturnType<typeof useFormElement>['setFormRef'];
};

const FormLayout = ({
  children,
  form,
  formElement,
  showErrorSummary = true,
  errorSummaryTitle,
  compact,
  hasSaveBar,
  saveBarProps,
  tamaguiFormProps,
  knobProps,
  onSubmit,
  setFormRef,
}: FormLayoutProps) => (
  <TamaguiForm
    ref={setFormRef}
    onSubmit={onSubmit}
    {...tamaguiFormProps}>
    <YStack
      data-mpo-form-layout=""
      data-gap={knobProps.gap.gap}
      data-density={knobProps.density}
      data-size={knobProps.size}
      data-nested={compact ? 'true' : undefined}
      width="100%"
      minWidth={0}
      {...knobProps.gap}
      {...(tamaguiFormProps.flex == null ? {} : { flex: tamaguiFormProps.flex })}>
      {showErrorSummary ? (
        <AutoErrorSummary
          form={form}
          title={errorSummaryTitle}
          formElement={formElement}
        />
      ) : null}
      {children}
      {hasSaveBar ? <ContextualSaveBar {...saveBarProps} /> : null}
    </YStack>
  </TamaguiForm>
);

/** Separates the Form's own props from what passes through to the Tamagui form element. */
const splitFormProps = <TFormData extends object>({
  children,
  form,
  formOptions,
  onSubmit,
  syncWithUrl,
  urlDebounceMs,
  submitText: _submitText,
  showErrorSummary,
  errorSummaryTitle,
  validateOn = 'submit',
  compact,
  saveBar,
  ...tamaguiFormProps
}: FormProps<TFormData>) => ({
  children,
  form,
  formOptions,
  onSubmit,
  syncWithUrl,
  urlDebounceMs,
  showErrorSummary,
  errorSummaryTitle,
  validateOn,
  compact,
  saveBar,
  tamaguiFormProps,
});

export const Form = <TFormData extends object>(props: FormProps<TFormData>) => {
  const {
    children,
    form: providedForm,
    formOptions,
    onSubmit,
    syncWithUrl,
    urlDebounceMs,
    showErrorSummary,
    errorSummaryTitle,
    validateOn,
    compact,
    saveBar,
    tamaguiFormProps,
  } = splitFormProps(props);
  const { knobProps } = useResolvedKnobs(compact === undefined ? undefined : { compact });
  const requiredMarkMode = mapHouseRequiredMarking(knobProps.requiredMarking);
  const { formElement, setFormRef } = useFormElement();
  const form = useFormModel({ form: providedForm, formOptions, onSubmit, syncWithUrl, urlDebounceMs });
  const handleSubmit = useSubmitHandler(form);
  useFormAutofocus(knobProps.formAutofocus === 'on', formElement, children);
  const { saveBarProps, hasSaveBar, saveMode } = useSaveMode(saveBar);
  const requiredMarking = useMemo(() => ({ mode: requiredMarkMode }), [requiredMarkMode]);

  const formNode = (
    <FormContext.Provider value={form}>
      <FormSaveModeContext.Provider value={saveMode}>
        <RequiredMarkingContext.Provider value={requiredMarking}>
          <FormValidateProvider
            form={form}
            validateOn={validateOn}>
            <FormLayout
              form={form}
              formElement={formElement}
              showErrorSummary={showErrorSummary}
              errorSummaryTitle={errorSummaryTitle}
              compact={compact}
              hasSaveBar={hasSaveBar}
              saveBarProps={saveBarProps}
              tamaguiFormProps={tamaguiFormProps}
              knobProps={knobProps}
              onSubmit={handleSubmit}
              setFormRef={setFormRef}>
              {children}
            </FormLayout>
          </FormValidateProvider>
        </RequiredMarkingContext.Provider>
      </FormSaveModeContext.Provider>
    </FormContext.Provider>
  );

  return compact ? <Preset overrides={{ density: 'compact' }}>{formNode}</Preset> : formNode;
};

export interface FormActionsProps {
  children: ReactNode;
  /** Eject the within-group gap recipe. */
  gap?: number | string;
}

/**
 * GOV.UK / Polaris action row: left-aligned, wraps, gapped via the space
 * recipe — never stretched to the form column and never sized from `sizeToken`.
 */
export const FormActions = ({ children, gap }: FormActionsProps) => {
  const { knobProps } = useResolvedKnobs();
  const resolvedGap = gap ?? knobProps.gap.gap;
  return (
    <XStack
      data-mpo-form-actions=""
      data-gap={String(resolvedGap)}
      data-density={knobProps.density}
      data-size={knobProps.size}
      // SAFETY: `gap` is a space token or a px number at every call site; Tamagui types token strings more narrowly than `string`.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
      gap={resolvedGap as never}
      alignSelf="flex-start"
      alignItems="center"
      flexWrap="wrap">
      {children}
    </XStack>
  );
};
