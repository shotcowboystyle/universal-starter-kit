import { useTouchSurface, ensureKeyboardModalityTracking } from '@repo/theme';
import type { DeepKeys, DeepValue } from '@tanstack/form-core';
import { useCallback } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { useProps, isWeb } from 'tamagui';
import type { SizeTokens } from 'tamagui';

import { Field, FieldLayout } from '../../FieldLayout';
import type { FormFieldProps } from '../../FieldLayout';
import { t } from '../../shared/t';
import {
  clampRadiusForLargeComponent,
  getFieldError,
  getFieldHeight,
  mergeFieldHandler,
  useFormField,
  useResolvedValidators,
} from '../../shared/utils';
import { Skeleton } from '../../Skeleton';
import type { FieldComponentProps, Validator } from '../../types';

import type { NativePickerMode } from './file-picker-types';
import { UploadArea } from './file-upload-parts';
import type { FileUploadHandler } from './transfer-types';
import { useUploadPipeline } from './use-upload-pipeline';

export type { FileTransferError, FileUploadHandler } from './transfer-types';

export type FileUploadProps<
  TParentData = unknown,
  TName extends DeepKeys<TParentData> = DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> | undefined = undefined,
  TFormValidator extends Validator<TParentData> | undefined = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
> = Omit<FormFieldProps<TParentData, TName, TFieldValidator, TFormValidator, TData>, 'children' | 'field'> &
  Partial<Omit<FieldComponentProps<TParentData, TName, TFieldValidator, TFormValidator, TData>, 'children'>> & {
    readOnly?: boolean;
    accept?: string;
    /** In bytes. */
    maxSize?: number;
    multiple?: boolean;
    dragDrop?: boolean;
    showPreview?: boolean;
    placeholder?: string;
    buttonText?: string;
    onFileSelect?: (files: FileList | null) => void;
    onFileRemove?: (file: File) => void;
    /**
     * Transport. When set, a chosen file enters the uploading row (name,
     * size, progress, cancel) and only joins the committed list when this
     * resolves. A rejection keeps the file visible with retry + remove
     * and does not clear siblings. Omit to commit
     * immediately — there is no transport.
     */
    onUpload?: FileUploadHandler;
    /**
     * Canonical change handler, consistent with the rest of the field family.
     * Fires in both standalone and form mode. Prefer this over `onValueChange`.
     */
    onChange?: (value: TData) => void;
    /** @deprecated Use `onChange` instead. */
    onValueChange?: (value: TData) => void;
    /**
     * Which native picker the field opens (no effect on web, which always
     * uses `<input type="file">`). `auto` sends an image-only `accept` to the
     * photo library and everything else to the document browser.
     * @default "auto"
     */
    pickerMode?: NativePickerMode;
    /** When true, renders a skeleton placeholder instead of the file upload */
    skeleton?: boolean;
    /** When true, applies compact density (tighter layout gaps; control size unchanged) */
    compact?: boolean;
    /**
     * Extra controls in the CTA row (Attach "From Library"). The dropzone
     * stays the OS-picker target; these are the carve-out children.
     */
    actions?: ReactNode;
  };

/** Display measurements shared by every part of the upload surface. */
const buildUploadLook = (
  knobProps: ReturnType<typeof useFormField>['knobProps'],
  hydrationTouch: boolean,
  canInteract: boolean,
) => {
  // SAFETY: knobProps.sizeToken is always one of the size tokens the field-height ladder is keyed by.
  const knobSizeToken = knobProps.sizeToken as SizeTokens;
  return {
    knobSizeToken,
    look: {
      knobProps,
      // Intentional: extract raw radius token to pass to clampRadiusForLargeComponent utility function.
      // The utility needs the token string (e.g. "$4") to clamp it, not a fragment.
      cappedRadius: clampRadiusForLargeComponent(knobProps.borderRadius.borderRadius),
      // Intentional: extract the nested-chrome step (32 at medium) for the row
      // thumb/glyph boxes — in-zone previews are nested chrome, not press
      // targets, so they take the px without the fragment's hitSlop. Compact
      // is a space-only dial, so the old `compact ? 24 : 32` size fork drops.
      rowMediaPx: knobProps.nestedControl.px,
      // Intentional: extract the recipe icon step (16 at the 44 control) for the
      // row file glyph — same held "icon 16" exception the CTA carries.
      rowGlyphSize: knobProps.controlIcon.width,
      // Intentional: the image TILE edge is two control steps (88 at medium) —
      // the same getFieldHeight ladder the 220 frame floor sits on, so tile and
      // frame move together per size. The corner remove disc hangs a quarter of
      // its own nestedControl step (8 at medium) outside the tile's top-right,
      // which is the Bento Image Picker overlap read under the house tokens.
      tilePx: getFieldHeight(knobSizeToken, 2, hydrationTouch),
      tileRemoveInset: -Math.round(knobProps.nestedControl.px / 4),
      edgeWidth: knobProps.borderRadius.borderWidth ?? 1,
      canInteract,
    },
  };
};

export const FileUpload = <
  TParentData,
  TName extends DeepKeys<TParentData>,
  TFieldValidator extends Validator<DeepValue<TParentData, TName>> | undefined = undefined,
  TFormValidator extends Validator<TParentData> | undefined = undefined,
  TData extends DeepValue<TParentData, TName> = DeepValue<TParentData, TName>,
>(
  props: FileUploadProps<TParentData, TName, TFieldValidator, TFormValidator, TData>,
) => {
  const hydrationTouch = useTouchSurface();
  const {
    defaultValue,
    form,
    accept,
    maxSize,
    multiple = false,
    dragDrop = true,
    showPreview = true,
    // Bento caption on web; native has nothing to drag so the same slot is the tap hint.
    placeholder = isWeb ? t('Drag a file into this area') : t('or tap to browse'),
    buttonText = t('Choose File'),
    onFileSelect,
    onFileRemove,
    onUpload,
    onChange: onChangeProp,
    // oxlint-disable-next-line typescript/no-deprecated -- `onValueChange` is a supported alias that must keep firing alongside `onChange`
    onValueChange: onValueChangeProp,
    pickerMode = 'auto',
    mode,
    name,
    preserveValue,
    validators,
    disabled,
    readOnly,
    skeleton,
    compact,
    actions,
    id: idProp,
    ...fieldProps
  } = useProps(props);

  const { resolvedForm, knobProps, disabledState, id } = useFormField({
    form,
    id: idProp,
    compact,
  });
  if (isWeb) {
    ensureKeyboardModalityTracking();
  }
  // Canonical `onChange` and the alias `onValueChange` both fire once per
  // change through the internal handler chain (same reconciliation as Switch).
  const emitChange = useCallback(
    (nextValue: TData) => {
      onChangeProp?.(nextValue);
      onValueChangeProp?.(nextValue);
    },
    [onChangeProp, onValueChangeProp],
  );
  const resolvedValidators = useResolvedValidators(fieldProps.required, validators, fieldProps.label, name);
  const canInteract = !disabled && !readOnly;
  const { look, knobSizeToken } = buildUploadLook(knobProps, hydrationTouch, canInteract);

  const { previews, committed, transfers, intake, zone, drop, openNativePicker } = useUploadPipeline<TData>({
    accept,
    maxSize,
    multiple,
    dragDrop,
    pickerMode,
    disabled,
    readOnly,
    onUpload,
    onFileSelect,
    onFileRemove,
  });
  const { handleFileSelect } = intake;
  const { getFilePreview } = previews;

  const frameMinHeight = getFieldHeight(fieldProps.size ?? knobSizeToken, 5, hydrationTouch);

  if (skeleton) {
    return (
      <FieldLayout
        id={id}
        label={fieldProps.label}
        size={fieldProps.size}
        knobProps={knobProps}>
        <Skeleton
          variant="rounded"
          width="100%"
          height={frameMinHeight}
        />
      </FieldLayout>
    );
  }

  const renderUploadArea = (
    errorProp?: string | boolean,
    onValueChange?: (nextValue: TData) => void,
    onBlurHandler?: () => void,
  ) => {
    committed.publishEmitter(onValueChange);
    return (
      <UploadArea
        id={id}
        look={look}
        disabledSurface={disabledState.surfaceKnobProps}
        frameMinHeight={frameMinHeight}
        label={fieldProps.label}
        required={fieldProps.required}
        disabled={disabled}
        readOnly={readOnly}
        dragDrop={dragDrop}
        multiple={multiple}
        accept={accept}
        buttonText={buttonText}
        placeholder={placeholder}
        actions={actions}
        showPreview={showPreview}
        errorProp={errorProp}
        isDragOver={drop.isDragOver}
        kbZoneFocus={zone.kbZoneFocus}
        bindZoneNode={zone.bindZoneNode}
        fileInputRef={drop.fileInputRef}
        selectedFiles={committed.selectedFiles}
        transfers={transfers.transfers}
        getFilePreview={getFilePreview}
        // The press that opens a picker: the hidden <input> on web, the OS sheet
        // on native. Both land in the same handleFileSelect pipeline.
        requestFiles={
          isWeb
            ? drop.openFileDialog
            : () => {
                void openNativePicker(onValueChange, onBlurHandler);
              }
        }
        zoneHandlers={{
          handleZoneFocus: zone.handleZoneFocus,
          handleZoneBlur: zone.handleZoneBlur,
          handleZoneClick: drop.handleZoneClick,
          handleZoneKeyDown: drop.handleZoneKeyDown,
          handleDragEnter: drop.handleDragEnter,
          handleDragOver: drop.handleDragOver,
          handleDragLeave: drop.handleDragLeave,
        }}
        onDrop={(e: DragEvent) => {
          drop.handleDrop(e, onValueChange);
          onBlurHandler?.();
        }}
        onFiles={(files) => {
          handleFileSelect(files, onValueChange, files);
          onBlurHandler?.();
        }}
        onRemoveFile={(file) => {
          committed.handleFileRemove(file, onValueChange);
        }}
        onCancelTransfer={transfers.handleCancelTransfer}
        onRetryTransfer={transfers.handleRetryTransfer}
        onRemoveTransfer={transfers.handleRemoveTransfer}
      />
    );
  };

  if (resolvedForm == null || name === undefined || name === '') {
    const standaloneError = fieldProps.error ?? intake.validationError;
    return (
      <FieldLayout
        id={id}
        label={fieldProps.label}
        labelProps={fieldProps.labelProps}
        error={standaloneError}
        helperText={fieldProps.helperText}
        required={fieldProps.required}
        size={fieldProps.size}
        knobProps={knobProps}
        // FieldLayout owns the dimWhole assembly dim (keepLabel pins
        // the sibling label/helper readable) — it needs the disabled state.
        disabled={disabled}>
        {renderUploadArea(standaloneError, emitChange)}
      </FieldLayout>
    );
  }

  return (
    <Field
      defaultValue={defaultValue}
      form={resolvedForm}
      mode={mode}
      name={name}
      preserveValue={preserveValue}
      validators={resolvedValidators}>
      {(field) => {
        const error = getFieldError(field, fieldProps.error) ?? intake.validationError;

        return (
          <FieldLayout
            id={id}
            label={fieldProps.label}
            labelProps={fieldProps.labelProps}
            error={error}
            helperText={fieldProps.helperText}
            required={fieldProps.required}
            size={fieldProps.size}
            knobProps={knobProps}
            // See standalone branch — FieldLayout carries dimWhole.
            disabled={disabled}>
            {renderUploadArea(
              error,
              (nextValue) => {
                field.handleChange(nextValue);
                // Form mode also notifies user callbacks (family norm).
                emitChange(nextValue);
              },
              mergeFieldHandler(field, 'handleBlur', fieldProps.onBlur),
            )}
          </FieldLayout>
        );
      }}
    </Field>
  );
};

/**
 * The value shape a native pick binds. `{ uri, name, type, size }` is what
 * React Native's FormData accepts for a multipart upload, so a form value can
 * be posted straight through; on web the value stays a DOM `File`.
 */
export type { NativePickedFile, NativePickerMode } from './file-picker-types';
