import { useEffect } from 'react';
import { isWeb } from 'tamagui';

import type { NativePickerMode } from './file-picker-types';
import type { FileUploadHandler } from './transfer-types';
import { useDropHandlers } from './use-drop-handlers';
import { useCommittedFiles, useFileIntake } from './use-file-selection';
import { useFileTransfers } from './use-file-transfers';
import { useNativePicker } from './use-native-picker';
import { usePreviewUrls } from './use-preview-urls';
import { useZoneFocus } from './use-zone-focus';

// Native owns no listeners or object URLs, so its effect cleanup has nothing to release.
const noopCleanup = () => {
  // intentionally empty
};

interface UploadPipelineInput {
  accept: string | undefined;
  maxSize: number | undefined;
  multiple: boolean;
  dragDrop: boolean;
  pickerMode: NativePickerMode;
  disabled: boolean | undefined;
  readOnly: boolean | undefined;
  onUpload: FileUploadHandler | undefined;
  onFileSelect: ((files: FileList | null) => void) | undefined;
  onFileRemove: ((file: File) => void) | undefined;
}

/** Preview URLs, the committed list, the upload queue and the validating intake, wired together. */
const useFilePipeline = <TData>({
  accept,
  maxSize,
  multiple,
  onUpload,
  onFileSelect,
  onFileRemove,
}: Pick<UploadPipelineInput, 'accept' | 'maxSize' | 'multiple' | 'onUpload' | 'onFileSelect' | 'onFileRemove'>) => {
  const previews = usePreviewUrls();
  const committed = useCommittedFiles<TData>({ multiple, onFileRemove, revokePreviewUrl: previews.revokePreviewUrl });
  const transfers = useFileTransfers({
    onUpload,
    multiple,
    onCommit: committed.commitUploaded,
    revokePreviewUrl: previews.revokePreviewUrl,
  });
  const intake = useFileIntake<TData>({
    maxSize,
    accept,
    multiple,
    onFileSelect,
    committed,
    hasUploader: transfers.hasUploader,
    startTransfer: transfers.startTransfer,
  });
  return { previews, committed, transfers, intake };
};

/** Everything the upload surface reads: the file pipeline plus the zone focus, drop and native-picker wiring. */
export const useUploadPipeline = <TData>(input: UploadPipelineInput) => {
  const { accept, multiple, dragDrop, pickerMode, disabled, readOnly } = input;
  const pipeline = useFilePipeline<TData>(input);
  const { handleFileSelect, setValidationError } = pipeline.intake;
  const zone = useZoneFocus();
  const drop = useDropHandlers<TData>({ dragDrop, disabled, readOnly, handleFileSelect });
  const openNativePicker = useNativePicker<TData>({
    accept,
    multiple,
    pickerMode,
    disabled,
    readOnly,
    handleFileSelect,
    setValidationError,
  });

  const { releasePreviewUrls } = pipeline.previews;
  const { abortAllTransfers } = pipeline.transfers;
  const { releaseZoneListeners } = zone;
  useEffect(() => {
    if (!isWeb) {
      return noopCleanup;
    }
    return () => {
      releasePreviewUrls();
      abortAllTransfers();
      releaseZoneListeners();
    };
  }, [releasePreviewUrls, abortAllTransfers, releaseZoneListeners]);

  return { ...pipeline, zone, drop, openNativePicker };
};
