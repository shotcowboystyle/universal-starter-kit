import { FileIcon, UploadIcon, XIcon } from '@phosphor-icons/react';
import { elevationShadow, ensureFocusVisibleRing } from '@repo/theme';
import type { DragEvent, ReactNode, RefObject } from 'react';
import type { ViewStyle } from 'react-native';
import { Image, Text, XStack, YStack, isWeb, styled } from 'tamagui';
import type { TamaguiElement } from 'tamagui';

import { Button } from '../../Button';
import { formCommonColors, formDropzoneColors, formInputColors } from '../../shared/color-ramps';
import { flattenStateStyles } from '../../shared/flat-states';
import { t } from '../../shared/t';
import type { useKeyActivation } from '../../shared/use-key-activation';
import type { useFormField } from '../../shared/utils';

import { formatFileSize } from './file-validation';
import type { TransferItem } from './use-file-transfers';

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: web-only CSS value; RN's style type omits 'none' but react-native-web forwards it to the DOM.
const noOutlineStyle = 'none' as ViewStyle['outlineStyle'];

const UploadAreaFrame = styled(YStack, {
  width: '100%',
  position: 'relative',
  overflow: 'hidden',
  borderStyle: 'dashed',
  // BENTO-DERIVED: the zone ground
  // is TRANSPARENT — the page shows through and the dashed edge is the whole
  // control. Only the disabled wash paints the ground at rest; the
  // hover/drag $color4 flood is a held mpo state, not a ground.
  backgroundColor: 'transparent',
  // The dash is the legible $color9 step (boards media-01..04: 1px dashed
  // rgb(77,77,77) light / rgb(133,133,133) dark) — formInputColors.border.base
  // ($borderColor) measured near-invisible as a dashed edge.
  borderColor: formDropzoneColors.border,
  // Kill UA :focus-visible on the dropzone. House ring is painted
  // only on keyboard-origin focus via wasKeyboardFocus() below — never the
  // 1px browser outline (forms-fileupload--standalone audit Cluster C).
  outlineWidth: '0px focus:0px focus-visible:0px',
  outlineStyle: `${noOutlineStyle} focus:${noOutlineStyle} focus-visible:${noOutlineStyle}`,
});

/**
 * The house ring, applied so it survives the frame's own focus-visible kill.
 *
 * The kill above is what suppresses the 1px UA outline on a POINTER focus,
 * and it has to stay. But it is a `:focus-visible` rule, and a keyboard-origin
 * focus matches `:focus-visible` too — so spreading the ring as base props
 * only loses on specificity and the zone paints no ring at all. Restating the
 * same fragment in `focusStyle`/`focusVisibleStyle` beats the kill in exactly
 * the state that should carry a ring, and leaves pointer focus alone (the
 * caller only spreads this while `kbZoneFocus` is true).
 */
const withZoneFocusRing = () => {
  const ring = ensureFocusVisibleRing({ outlineOffset: 0 });
  return { ...ring, focusStyle: ring, focusVisibleStyle: ring };
};

const overlayGlyphColor = { color: formCommonColors.text };

const DropOverlayFrame = styled(YStack, {
  position: 'absolute',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
  zIndex: 2,
  backgroundColor: formInputColors.background.focus,
  borderStyle: 'solid',
  borderColor: formInputColors.border.focus,
});

// Bento: picked files live IN the zone, parted by the SAME dashed hairline
// as the frame edge — the solid 1px $color8 divider was the pre-Bento
// residue (bento-pickers-measured.md §5).
const UploadFileListFrame = styled(YStack, {
  width: '100%',
  borderTopWidth: 1,
  // A side with a declared style and no declared width is NOT a side with no
  // border: it takes the CSS initial `medium` (3px) in `currentColor`, which
  // boxed the picked files in a heavy $color12 dash.
  borderBottomWidth: 0,
  borderLeftWidth: 0,
  borderRightWidth: 0,
  borderStyle: 'dashed',
  // v3 pairs every border width with a higher-specificity `solid` side style
  // unless that side's style is declared; restate the dashed hairline.
  borderTopStyle: 'dashed',
  borderTopColor: formDropzoneColors.border,
});

// BENTO-DERIVED (Image Picker): picked IMAGES populate a tile grid, not the
// file-row list — each tile is the thumb itself with the remove disc riding
// its top-right corner. Non-image picks and in-flight transfers keep the row.
const UploadTileGridFrame = styled(XStack, {
  width: '100%',
  flexWrap: 'wrap',
});

/** `errorProp` is a message or a bare flag; '' / false / undefined mean no error. */
const isErrorShown = (errorProp?: string | boolean): boolean =>
  errorProp !== undefined && errorProp !== false && errorProp !== '';

const getErrorBorder = (hasError: boolean) => (hasError ? { borderColor: formCommonColors.error } : undefined);

const getHoverStyle = (canInteract: boolean, hasError: boolean) =>
  canInteract
    ? {
        borderColor: hasError ? formCommonColors.error : formInputColors.border.hover,
        // Held exception: the measured mpo $color4 hover flood stays
        // (Bento's hover/drag states were not measurable headlessly).
        backgroundColor: formInputColors.background.focus,
      }
    : undefined;

const removeLabel = (fileName: string): string => t('Remove {{name}}', { name: fileName });

/** Measurements shared by every part of the upload surface. */
export interface UploadLook {
  knobProps: ReturnType<typeof useFormField>['knobProps'];
  cappedRadius: string | number;
  rowMediaPx: number;
  rowGlyphSize: number;
  tilePx: number;
  tileRemoveInset: number;
  edgeWidth: number;
  canInteract: boolean;
}

const RemoveDisc = ({
  canInteract,
  ariaLabel,
  onPress,
}: {
  canInteract: boolean;
  ariaLabel: string;
  onPress: () => void;
}) =>
  canInteract ? (
    <Button
      // Bento remove: a filled $color12 disc with the inverse
      // ✕ — painted at nestedControl (32) with hitSlop
      // restoring the 44 floor via `nested` (held exception);
      // the nested icon step lands the board's 14px ✕.
      nested
      circular
      icon={XIcon}
      aria-label={ariaLabel}
      backgroundColor={`${formDropzoneColors.removeDisc.background.base} hover:${formDropzoneColors.removeDisc.background.hover} press:${formDropzoneColors.removeDisc.background.press}`}
      color={formDropzoneColors.removeDisc.ink}
      onPress={(e) => {
        e.stopPropagation();
        onPress();
      }}
    />
  ) : null;

const FileMeta = ({
  look,
  file,
  preview,
  extra,
}: {
  look: UploadLook;
  file: File;
  preview: string | null;
  extra?: ReactNode;
}) => {
  const { cappedRadius, rowMediaPx, rowGlyphSize, knobProps } = look;
  return (
    <XStack
      flex={1}
      gap="2"
      alignItems="center">
      {preview !== null && preview !== '' ? (
        <Image
          borderRadius={cappedRadius}
          // src (string), not source: the RN source object leaks
          // onto the DOM <img> as source="[object Object]" on web
          src={preview}
          alt={file.name}
          width={rowMediaPx}
          height={rowMediaPx}
          objectFit="cover"
        />
      ) : (
        <XStack
          width={rowMediaPx}
          height={rowMediaPx}
          justifyContent="center"
          alignItems="center">
          <FileIcon size={rowGlyphSize} />
        </XStack>
      )}
      <YStack
        flex={1}
        gap="1">
        <Text
          numberOfLines={1}
          {...knobProps.body}>
          {file.name}
        </Text>
        {/* Bento (bento-pickers-measured.md §2): the size is a
            SECOND LINE, BOLD, one type step down (the label
            tier — 13/24 at medium). The 700 is the Bento
            treatment, a deliberate eject over the weight knob. */}
        <Text
          numberOfLines={1}
          color={formCommonColors.text}
          {...knobProps.label}
          fontWeight="700">
          {formatFileSize(file.size)}
        </Text>
        {extra}
      </YStack>
    </XStack>
  );
};

const ImageTile = ({
  look,
  file,
  preview,
  onRemove,
}: {
  look: UploadLook;
  file: File;
  preview: string;
  onRemove: () => void;
}) => {
  const { cappedRadius, tilePx, tileRemoveInset, canInteract } = look;
  return (
    <YStack
      data-file-upload="tile"
      position="relative"
      width={tilePx}
      height={tilePx}>
      <Image
        borderRadius={cappedRadius}
        // src (string), not source: the RN source object leaks
        // onto the DOM <img> as source="[object Object]" on web
        src={preview}
        alt={file.name}
        width={tilePx}
        height={tilePx}
        objectFit="cover"
      />
      {canInteract ? (
        <YStack
          data-file-upload="tile-remove"
          position="absolute"
          top={tileRemoveInset}
          right={tileRemoveInset}
          zIndex={1}>
          <RemoveDisc
            canInteract={canInteract}
            ariaLabel={removeLabel(file.name)}
            onPress={onRemove}
          />
        </YStack>
      ) : null}
    </YStack>
  );
};

const UploadProgress = ({ item }: { item: TransferItem }) => (
  <YStack
    data-file-upload="progress"
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- tamagui YStack renders a div; a native <progress> cannot take the styled track/fill children
    role="progressbar"
    aria-label={t('Uploading {{name}}', { name: item.file.name })}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={item.progress}
    height={11}
    width="100%"
    borderRadius={1000}
    backgroundColor={formDropzoneColors.progress.track}
    overflow="hidden">
    <YStack
      height="100%"
      width={`${item.progress}%`}
      backgroundColor={formDropzoneColors.progress.fill}
    />
  </YStack>
);

const TransferFailure = ({
  failed,
  knobProps,
}: {
  failed: NonNullable<TransferItem['error']>;
  knobProps: UploadLook['knobProps'];
}) => (
  <YStack gap="1">
    <Text
      color={formCommonColors.error}
      {...knobProps.label}>
      {failed.problem}
    </Text>
    <Text
      color={formCommonColors.muted}
      {...knobProps.label}>
      {failed.action}
    </Text>
  </YStack>
);

interface TransferRowProps {
  look: UploadLook;
  item: TransferItem;
  preview: string | null;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
}

const TransferRow = ({ look, item, preview, onCancel, onRetry, onRemove }: TransferRowProps) => {
  const { knobProps, canInteract } = look;
  const isUploading = item.status === 'uploading';
  const failed = item.status === 'failed' ? item.error : undefined;
  return (
    <XStack
      data-transfer-status={item.status}
      width="100%"
      {...knobProps.gap}
      alignItems="center"
      justifyContent="space-between"
      {...knobProps.panelPadding}>
      <FileMeta
        look={look}
        file={item.file}
        preview={preview}
        extra={
          <>
            {isUploading ? <UploadProgress item={item} /> : null}
            {failed ? (
              <TransferFailure
                failed={failed}
                knobProps={knobProps}
              />
            ) : null}
          </>
        }
      />
      <XStack
        {...knobProps.gap}
        alignItems="center">
        {canInteract && failed ? (
          <Button
            outlined
            size="2"
            aria-label={t('Retry {{name}}', { name: item.file.name })}
            onPress={(e) => {
              e.stopPropagation();
              onRetry(item.id);
            }}>
            {failed.cta ?? t('Retry')}
          </Button>
        ) : null}
        <RemoveDisc
          canInteract={canInteract}
          ariaLabel={isUploading ? t('Cancel {{name}}', { name: item.file.name }) : removeLabel(item.file.name)}
          onPress={() => {
            (isUploading ? onCancel : onRemove)(item.id);
          }}
        />
      </XStack>
    </XStack>
  );
};

const DropOverlay = ({ look, hasError, multiple }: { look: UploadLook; hasError: boolean; multiple: boolean }) => {
  const { cappedRadius, edgeWidth, knobProps, rowMediaPx } = look;
  return (
    <DropOverlayFrame
      data-file-upload="overlay"
      borderRadius={cappedRadius}
      borderWidth={edgeWidth}
      {...getErrorBorder(hasError)}
      {...knobProps.gap}
      {...knobProps.panelPadding}>
      <XStack
        width={rowMediaPx}
        height={rowMediaPx}
        alignItems="center"
        justifyContent="center"
        // `color` tints the phosphor glyph via currentColor; Tamagui applies
        // it on web Stacks though the RN-flavored View type omits it.
        {...overlayGlyphColor}>
        <UploadIcon
          size={rowMediaPx}
          aria-hidden
        />
      </XStack>
      <Text
        color={formCommonColors.text}
        textAlign="center"
        {...knobProps.body}>
        {multiple ? t('Drop files to upload') : t('Drop a file to upload')}
      </Text>
    </DropOverlayFrame>
  );
};

interface FileListProps {
  look: UploadLook;
  selectedFiles: File[];
  transfers: TransferItem[];
  showPreview: boolean;
  getFilePreview: (file: File) => string | null;
  onRemoveFile: (file: File) => void;
  onCancelTransfer: (id: string) => void;
  onRetryTransfer: (id: string) => void;
  onRemoveTransfer: (id: string) => void;
}

/** Committed image picks become tiles; everything else (and in-flight transfers) stays a row. */
const FileList = (props: FileListProps) => {
  const { look, selectedFiles, transfers, showPreview, getFilePreview, onRemoveFile } = props;
  const { knobProps, edgeWidth, canInteract } = look;
  const imageTiles: { file: File; preview: string }[] = [];
  const fileRows: { file: File; preview: string | null; index: number }[] = [];
  for (const [index, file] of selectedFiles.entries()) {
    const preview = showPreview ? getFilePreview(file) : null;
    if (preview !== null && preview !== '') {
      imageTiles.push({ file, preview });
    } else {
      fileRows.push({ file, preview, index });
    }
  }
  return (
    <UploadFileListFrame
      data-file-upload="files"
      // The hairline tracks the frame edge's knob width — one dash voice.
      borderTopWidth={edgeWidth}>
      {imageTiles.length > 0 ? (
        <UploadTileGridFrame
          data-file-upload="tiles"
          {...knobProps.gap}
          {...knobProps.panelPadding}>
          {imageTiles.map(({ file, preview }) => (
            <ImageTile
              key={`${file.name}-${file.size}-${file.lastModified}`}
              look={look}
              file={file}
              preview={preview}
              onRemove={() => {
                onRemoveFile(file);
              }}
            />
          ))}
        </UploadTileGridFrame>
      ) : null}
      {fileRows.map(({ file, preview, index }) => (
        <XStack
          key={`${file.name}-${index}`}
          width="100%"
          {...knobProps.gap}
          alignItems="center"
          justifyContent="space-between"
          {...knobProps.panelPadding}>
          <FileMeta
            look={look}
            file={file}
            preview={preview}
          />
          <RemoveDisc
            canInteract={canInteract}
            ariaLabel={removeLabel(file.name)}
            onPress={() => {
              onRemoveFile(file);
            }}
          />
        </XStack>
      ))}
      {transfers.map((item) => (
        <TransferRow
          key={item.id}
          look={look}
          item={item}
          preview={showPreview ? getFilePreview(item.file) : null}
          onCancel={props.onCancelTransfer}
          onRetry={props.onRetryTransfer}
          onRemove={props.onRemoveTransfer}
        />
      ))}
    </UploadFileListFrame>
  );
};

interface PickerProps {
  look: UploadLook;
  requestFiles: () => void;
  buttonText: string;
  actions: ReactNode;
  placeholder: string;
  isEmpty: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  accept: string | undefined;
  multiple: boolean;
  onFiles: (files: FileList | null) => void;
}

const Picker = (props: PickerProps) => {
  const { look, requestFiles, buttonText, actions, placeholder, isEmpty, fileInputRef, accept, multiple } = props;
  const { knobProps, canInteract } = look;
  return (
    <YStack
      {...knobProps.panelPadding}
      flexGrow={1}
      width="100%"
      alignItems="center"
      justifyContent="center"
      {...knobProps.gap}>
      <XStack
        alignItems="center"
        {...knobProps.gap}>
        <Button
          onPress={requestFiles}
          disabled={!canInteract}
          size={knobProps.sizeToken}
          tabIndex={-1}
          // BENTO-DERIVED (bento-pickers-measured.md §2/§4): NO standalone
          // glyph exists — the upload mark rides INSIDE the CTA. Held at
          // the house 44 control with the recipe's 16px icon (Bento draws
          // 14 on its own 36/$3 button — ruled exception).
          icon={UploadIcon}>
          <Button.Text {...knobProps.body}>{buttonText}</Button.Text>
        </Button>
        {actions}
      </XStack>

      {isEmpty && (
        <Text
          color={formCommonColors.muted}
          textAlign="center"
          {...knobProps.body}>
          {placeholder}
        </Text>
      )}

      {isWeb ? (
        <input
          ref={fileInputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          tabIndex={-1}
          onChange={(e) => {
            props.onFiles(e.target.files);
          }}
          style={{ display: 'none' }}
          disabled={!canInteract}
        />
      ) : null}
    </YStack>
  );
};

interface ZoneInteractionInput {
  canInteract: boolean;
  disabled: boolean | undefined;
  dragDrop: boolean;
  requestFiles: () => void;
  handlers: {
    handleZoneFocus: () => void;
    handleZoneBlur: () => void;
    handleZoneClick: (e: { target: EventTarget | null; currentTarget: EventTarget | null }) => void;
    handleZoneKeyDown: ReturnType<typeof useKeyActivation>;
    handleDragEnter: (e: DragEvent) => void;
    handleDragOver: (e: DragEvent) => void;
    handleDragLeave: (e: DragEvent) => void;
  };
  onDrop: (e: DragEvent) => void;
}

/**
 * Drag-and-drop, keyboard activation and the focus ring are DOM concerns;
 * native gets a plain press target on the same surface instead.
 */
const zoneInteractionProps = ({
  canInteract,
  disabled,
  dragDrop,
  requestFiles,
  handlers,
  onDrop,
}: ZoneInteractionInput) => {
  if (!canInteract) {
    return { cursor: disabled ? ('not-allowed' as const) : undefined };
  }
  if (!isWeb) {
    return { role: 'button' as const, onPress: requestFiles };
  }
  return {
    // DROPZONE-FULL-TARGET: the entire surface is the click target.
    role: 'button' as const,
    tabIndex: 0,
    onFocus: handlers.handleZoneFocus,
    onBlur: handlers.handleZoneBlur,
    cursor: 'pointer' as const,
    onClick: handlers.handleZoneClick,
    onKeyDown: handlers.handleZoneKeyDown,
    ...(dragDrop
      ? {
          onDragEnter: handlers.handleDragEnter,
          onDragOver: handlers.handleDragOver,
          onDragLeave: handlers.handleDragLeave,
          onDrop,
        }
      : null),
  };
};

/**
 * Labeled fields get aria-labelledby auto-wired by the FieldLayout Label
 * (tamagui Label htmlFor → this id); the aria-label fallback covers
 * label-less usage, and is what a screen reader announces for the native
 * press target too.
 */
const zoneAriaLabelProps = (canInteract: boolean, label: ReactNode) => {
  if (!canInteract || Boolean(label)) {
    return null;
  }
  // An empty-string label is the only string that reaches here; it keeps its labeled phrasing.
  return { 'aria-label': label === '' ? t('{{label}}: choose file', { label }) : t('Choose file') };
};

export interface UploadAreaProps {
  id: string;
  look: UploadLook;
  disabledSurface: ReturnType<typeof useFormField>['disabledState']['surfaceKnobProps'];
  frameMinHeight: number;
  label: ReactNode;
  required: boolean | undefined;
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  dragDrop: boolean;
  multiple: boolean;
  accept: string | undefined;
  buttonText: string;
  placeholder: string;
  actions: ReactNode;
  showPreview: boolean;
  errorProp: string | boolean | undefined;
  isDragOver: boolean;
  kbZoneFocus: boolean;
  bindZoneNode: (node: TamaguiElement | null) => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  selectedFiles: File[];
  transfers: TransferItem[];
  getFilePreview: (file: File) => string | null;
  /** Opens the web dialog or the native picker, whichever the platform has. */
  requestFiles: () => void;
  zoneHandlers: ZoneInteractionInput['handlers'];
  onDrop: (e: DragEvent) => void;
  onFiles: (files: FileList | null) => void;
  onRemoveFile: (file: File) => void;
  onCancelTransfer: (id: string) => void;
  onRetryTransfer: (id: string) => void;
  onRemoveTransfer: (id: string) => void;
}

export const UploadArea = (props: UploadAreaProps) => {
  const { bindZoneNode } = props;
  const { look, disabled, readOnly, dragDrop, multiple, selectedFiles, transfers } = props;
  const { canInteract, cappedRadius, edgeWidth, knobProps } = look;
  const hasError = isErrorShown(props.errorProp);
  const showDropOverlay = props.isDragOver && canInteract && dragDrop;
  const hasRows = selectedFiles.length > 0 || transfers.length > 0;

  return (
    <UploadAreaFrame
      {...flattenStateStyles({
        // The dropzone is this field's control: it carries the FieldLayout id
        // so the rendered `<label htmlFor>` resolves (family pattern — see
        // Barcode / ColorPicker for other non-native-input controls).
        id: props.id,
        ref: bindZoneNode,
        'data-file-upload': 'dropzone',
        'data-drag-over': showDropOverlay ? 'true' : undefined,
        'data-kb-ring': props.kbZoneFocus ? 'true' : undefined,
        // No `outlined` here: UploadAreaFrame declares no such variant, so the
        // prop styled nothing and went straight to the DOM host ("Received
        // `false` for a non-boolean attribute"). The zone's ground is
        // TRANSPARENT by contract (see the frame), which is what an outlined
        // treatment would have asked for anyway.
        // Text-bearing chrome — surface wash, not an opacity dim
        // (a dim here stacks with the inner Button's treatment). This is the
        // ONLY treatment that paints the transparent zone ground at rest.
        ...(disabled ? props.disabledSurface : undefined),
        borderRadius: cappedRadius,
        // Keep width stable on drag (Polaris overlay, not a 1→2 layout shift).
        borderWidth: edgeWidth,
        ...getErrorBorder(hasError),
        ...elevationShadow(knobProps.elevation),
        transition: knobProps.transition,
        // CONTRACT (boards media-01..03): the getFieldHeight floor sits on
        // the FRAME, so the frame border-box measures 220 — hanging it on
        // the inner stack painted 222, a number no token expresses.
        minHeight: props.frameMinHeight,
        'aria-required': props.required ? true : undefined,
        'aria-invalid': hasError || undefined,
        'aria-readonly': readOnly ? true : undefined,
        'aria-disabled': disabled ? true : undefined,
        // One family ring rule (boards media-01 dz-ring): 2px $outlineColor at
        // offset 0. The old -2 inset was the F1 defect — an element's own
        // outline is never clipped by its own overflow:hidden.
        //
        // The ring must ALSO be spread into focusStyle/focusVisibleStyle. The
        // base props alone lose: the frame's ring kill is a :focus-visible
        // rule, the browser matches :focus-visible on a keyboard-origin focus,
        // and a pseudo-class rule outranks the plain-class atom — the zone
        // carried `_outlineWidth-2px` AND `_outlineWidth-0focus-visible-0px`
        // and computed outline-width 0px. Measured on the harness, not read off
        // the source: the pre-fix spec asserted the atom's PRESENCE, which was
        // true while nothing painted.
        ...(props.kbZoneFocus ? withZoneFocusRing() : undefined),
        hoverStyle: getHoverStyle(canInteract, hasError),
        ...zoneInteractionProps({
          canInteract,
          disabled,
          dragDrop,
          requestFiles: props.requestFiles,
          handlers: props.zoneHandlers,
          onDrop: props.onDrop,
        }),
        ...zoneAriaLabelProps(canInteract, props.label),
      })}>
      {showDropOverlay ? (
        <DropOverlay
          look={look}
          hasError={hasError}
          multiple={multiple}
        />
      ) : null}

      <Picker
        look={look}
        requestFiles={props.requestFiles}
        buttonText={props.buttonText}
        actions={props.actions}
        placeholder={props.placeholder}
        isEmpty={!hasRows}
        fileInputRef={props.fileInputRef}
        accept={props.accept}
        multiple={multiple}
        onFiles={props.onFiles}
      />

      {hasRows ? (
        <FileList
          look={look}
          selectedFiles={selectedFiles}
          transfers={transfers}
          showPreview={props.showPreview}
          getFilePreview={props.getFilePreview}
          onRemoveFile={props.onRemoveFile}
          onCancelTransfer={props.onCancelTransfer}
          onRetryTransfer={props.onRetryTransfer}
          onRemoveTransfer={props.onRemoveTransfer}
        />
      ) : null}
    </UploadAreaFrame>
  );
};
