import { useTouchSurface } from '@repo/theme';
import type { DeepKeys, DeepValue } from '@tanstack/form-core';
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import { useProps, isWeb } from 'tamagui';

import { Field, FieldLayout } from '../../FieldLayout';
import type { FormFieldProps } from '../../FieldLayout';
import { t } from '../../shared/t';
import { getFieldError, mergeFieldHandler, useFormField, useResolvedValidators } from '../../shared/utils';
import { Skeleton } from '../../Skeleton';
import type { Validator, FieldComponentProps } from '../../types';
import { TextArea } from '../TextArea';
import type { TextAreaProps } from '../TextArea';

import { parseMentionValue } from './mention-model';
import type { MentionConfig, MentionItem, MentionValue } from './mention-model';
import { MentionDropdown } from './MentionDropdown';
import { useMentionField } from './use-mention-field';
import type { MentionField } from './use-mention-field';

export type { MentionConfig, MentionData, MentionItem, MentionValue } from './mention-model';
export { parseMentionValue } from './mention-model';

const mentionValuesEqual = (a: MentionValue, b: MentionValue): boolean =>
  a.text === b.text && JSON.stringify(a.mentions) === JSON.stringify(b.mentions);

const MentionFieldSync = ({
  fieldValue,
  current,
  disabled,
  onAdopt,
  children,
}: {
  fieldValue: unknown;
  current: MentionValue;
  disabled: boolean;
  onAdopt: (next: MentionValue) => void;
  children: ReactElement;
}) => {
  useEffect(() => {
    if (disabled || fieldValue === undefined) {
      return;
    }
    const next = parseMentionValue(fieldValue);
    if (mentionValuesEqual(next, current)) {
      return;
    }
    // oxlint-disable-next-line react-doctor/no-pass-data-to-parent -- adopts an externally written field value into local state, which is this sync component's job
    onAdopt(next);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- deps must stay [fieldValue, disabled]; re-running on local edits would revert them to the stale field value
  }, [fieldValue, disabled]);
  return children;
};

export type MentionInputProps<
  TParentData = object,
  TName extends DeepKeys<TParentData> = DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> | undefined = undefined,
  TFormValidator extends Validator<TParentData> | undefined = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
> = Omit<
  FormFieldProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
  // "onChange": FormFieldProps carries the DOM ChangeEventHandler from
  // YStackProps; this field exposes a canonical value callback instead.
  'children' | 'field' | 'onChange'
> &
  Partial<Omit<FieldComponentProps<TParentData, TName, TFieldValidator, TFormValidator, TData>, 'children'>> & {
    readOnly?: boolean;
    mentions: MentionConfig[];
    placeholder?: string;
    minHeight?: number;
    maxHeight?: number;
    autoResize?: boolean;
    onMentionSelect?: (mention: MentionItem, trigger: string) => void;
    /**
     * Canonical change handler. Fires the field value `{ text, mentions }` on
     * every user edit. String seeds still parse via {@link parseMentionValue}.
     */
    onChange?: (value: MentionValue) => void;
    /** @deprecated Use `onChange` instead. Fires the raw text from the same emit. */
    onTextChange?: (text: string) => void;
    /**
     * Controlled value. String or {@link MentionValue}. A value arriving after
     * mount must display without emitting onChange (create-mode seeding).
     */
    value?: string | MentionValue;
    textAreaProps?: TextAreaProps['textAreaProps'];
    /** When true, renders a skeleton placeholder instead of the mention input */
    skeleton?: boolean;
    /** When true, applies compact density (tighter layout gaps; control size unchanged) */
    compact?: boolean;
  };

// FieldLayout types onBlur as (...args: any[]); forward the args opaquely.
type BlurArgs = unknown[];
type BlurHandler = (...args: BlurArgs) => void;

type MentionAreaFieldProps = Pick<
  TextAreaProps,
  | 'disabled'
  | 'readOnly'
  | 'label'
  | 'labelProps'
  | 'helperText'
  | 'required'
  | 'size'
  | 'compact'
  | 'autoResize'
  | 'textAreaProps'
  | 'placeholder'
> & { onBlur?: BlurHandler; error?: string | boolean };

interface MentionAreaProps {
  m: MentionField;
  fieldProps: MentionAreaFieldProps;
  resolvedError?: string | boolean;
  fieldBlurHandler?: BlurHandler;
}

const MentionTextArea = ({ m, fieldProps, resolvedError, fieldBlurHandler }: MentionAreaProps) => {
  const { placeholder = t('Type @ to mention someone'), autoResize = false, onBlur, textAreaProps } = fieldProps;
  const { triggerActive, caret, editing } = m;
  return (
    <TextArea
      disabled={fieldProps.disabled}
      readOnly={fieldProps.readOnly}
      label={fieldProps.label}
      labelProps={fieldProps.labelProps}
      error={resolvedError ?? fieldProps.error}
      helperText={fieldProps.helperText}
      required={fieldProps.required}
      size={fieldProps.size}
      compact={fieldProps.compact}
      onBlur={(...args: BlurArgs) => {
        m.handleBlurInternal();
        (fieldBlurHandler ?? onBlur)?.(...args);
      }}
      value={m.doc.displayed.text}
      // oxlint-disable-next-line typescript/no-deprecated -- TextArea's canonical text callback is still onChangeText
      onChangeText={editing.handleTextChange}
      placeholder={placeholder}
      autoResize={autoResize}
      minRows={m.minRows}
      maxRows={m.maxRows}
      textAreaRef={caret.textAreaRef}
      textAreaProps={{
        onSelectionChange: editing.handleSelectionChange,
        onSelect: isWeb ? editing.handleWebSelect : undefined,
        onKeyDown: m.handleKeyDown,
        'aria-autocomplete': 'list',
        'aria-haspopup': 'listbox',
        'aria-expanded': triggerActive,
        'aria-controls': triggerActive ? m.suggestionListId : undefined,
        'aria-activedescendant': m.selectedOptionId,
        ...textAreaProps,
      }}
    />
  );
};

export const MentionInput = <
  TParentData,
  TName extends DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> | undefined = undefined,
  TFormValidator extends Validator<TParentData> | undefined = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
>(
  props: MentionInputProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
) => {
  const hydrationTouch = useTouchSurface();
  const resolved = useProps(props);
  const { form, compact, required, validators, label, name, skeleton, defaultValue, mode, preserveValue } = resolved;
  const { error: errorProp, onBlur, labelProps, helperText, size, disabled } = resolved;

  const { resolvedForm, knobProps, id } = useFormField({ form, id: resolved.id, compact });
  const resolvedValidators = useResolvedValidators(required, validators, label, name);
  const m = useMentionField(resolved, { id, knobProps, hydrationTouch });
  const { doc } = m;
  const dropdown = (
    <MentionDropdown
      m={m}
      id={id}
      knobProps={knobProps}
    />
  );

  // Render skeleton placeholder (after all hooks)
  if (skeleton) {
    return (
      <FieldLayout
        id={id}
        label={label}
        labelProps={labelProps}
        error={errorProp}
        helperText={helperText}
        required={required}
        size={size}
        knobProps={knobProps}
        disabled={disabled}>
        <Skeleton
          variant="rounded"
          width="100%"
          height={m.minHeight}
        />
      </FieldLayout>
    );
  }

  if (resolvedForm === undefined || name === undefined || name === '') {
    return (
      <>
        <MentionTextArea
          m={m}
          fieldProps={resolved}
        />
        {dropdown}
      </>
    );
  }

  return (
    <>
      <Field
        defaultValue={defaultValue}
        form={resolvedForm}
        mode={mode}
        name={name}
        preserveValue={preserveValue}
        validators={resolvedValidators}>
        {(field) => {
          doc.bindField((value: MentionValue) => {
            // SAFETY: this field stores the `{ text, mentions }` MentionValue shape; TData is only the caller's declared slot type.
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the SAFETY note above
            field.handleChange(value as TData);
          });
          return (
            <MentionFieldSync
              fieldValue={field.state.value}
              current={{ text: doc.text, mentions: doc.mentionList }}
              disabled={doc.isControlled}
              onAdopt={doc.handleAdoptValue}>
              <MentionTextArea
                m={m}
                fieldProps={resolved}
                resolvedError={getFieldError(field, errorProp)}
                fieldBlurHandler={mergeFieldHandler(field, 'handleBlur', onBlur)}
              />
            </MentionFieldSync>
          );
        }}
      </Field>
      {dropdown}
    </>
  );
};
