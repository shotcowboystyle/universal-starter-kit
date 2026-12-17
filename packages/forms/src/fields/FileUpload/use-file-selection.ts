import { useCallback, useEffect, useRef, useState } from 'react';
import { isWeb } from 'tamagui';

import { partitionFiles } from './file-validation';
import type { FileLimits } from './file-validation';

export type ValueEmitter<TData> = (nextValue: TData) => void;

interface CommittedFilesInput {
  multiple: boolean;
  onFileRemove: ((file: File) => void) | undefined;
  revokePreviewUrl: (file: File) => void;
}

/** The committed file list and the writes that mirror it into the bound field value. */
export const useCommittedFiles = <TData>({ multiple, onFileRemove, revokePreviewUrl }: CommittedFilesInput) => {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const emitFieldRef = useRef<ValueEmitter<TData> | null>(null);
  const multipleRef = useRef(multiple);
  useEffect(() => {
    multipleRef.current = multiple;
  }, [multiple]);

  const syncFieldValue = useCallback((nextFiles: File[], onValueChange?: ValueEmitter<TData> | null) => {
    if (onValueChange == null) {
      return;
    }
    // SAFETY: the bound field value is File[] in multiple mode and File | null otherwise.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TData is the caller's field value type; File shapes cannot be expressed against a generic DeepValue
    onValueChange((multipleRef.current ? nextFiles : (nextFiles[0] ?? null)) as TData);
  }, []);

  /** An upload resolved: the file joins the committed list. */
  const commitUploaded = useCallback(
    (file: File) => {
      setSelectedFiles((prev) => {
        const nextFiles = multipleRef.current ? [...prev, file] : [file];
        syncFieldValue(nextFiles, emitFieldRef.current);
        return nextFiles;
      });
    },
    [syncFieldValue],
  );

  const handleFileRemove = useCallback(
    (fileToRemove: File, onValueChange?: ValueEmitter<TData>) => {
      if (isWeb) {
        revokePreviewUrl(fileToRemove);
      }
      setSelectedFiles((prev) => {
        const nextFiles = prev.filter((file) => file !== fileToRemove);
        syncFieldValue(nextFiles, onValueChange);
        return nextFiles;
      });
      onFileRemove?.(fileToRemove);
    },
    [onFileRemove, revokePreviewUrl, syncFieldValue],
  );

  /** Records which field emitter the next async commit reports to. */
  const publishEmitter = useCallback((emit: ValueEmitter<TData> | undefined) => {
    emitFieldRef.current = emit ?? null;
  }, []);

  return {
    selectedFiles,
    setSelectedFiles,
    emitFieldRef,
    publishEmitter,
    syncFieldValue,
    commitUploaded,
    handleFileRemove,
  };
};

type CommittedFiles<TData> = ReturnType<typeof useCommittedFiles<TData>>;

interface FileIntakeInput<TData> extends FileLimits {
  multiple: boolean;
  onFileSelect: ((files: FileList | null) => void) | undefined;
  committed: Pick<CommittedFiles<TData>, 'setSelectedFiles' | 'emitFieldRef' | 'syncFieldValue'>;
  /** True when an upload transport is set: valid files then start transfers instead of committing. */
  hasUploader: () => boolean;
  startTransfer: (file: File) => void;
}

/** Validates a selection: rejects are reported together, valid files start transfers or commit directly. */
export const useFileIntake = <TData>({
  maxSize,
  accept,
  multiple,
  onFileSelect,
  committed,
  hasUploader,
  startTransfer,
}: FileIntakeInput<TData>) => {
  const { setSelectedFiles, emitFieldRef, syncFieldValue } = committed;
  const [validationError, setValidationError] = useState<string | undefined>();

  const handleFileSelect = useCallback(
    (files: FileList | File[] | null, onValueChange?: ValueEmitter<TData>, rawFileList?: FileList | null) => {
      if (!files) {
        return;
      }
      const fileArray = [...files];
      const { valid, errors } = partitionFiles(fileArray, { maxSize, accept });

      // Surface every rejected file (even when other files passed); clear only on a fully valid selection
      setValidationError(errors.length > 0 ? errors.join('\n') : undefined);
      if (valid.length === 0) {
        return;
      }
      emitFieldRef.current = onValueChange ?? null;
      if (hasUploader()) {
        for (const file of valid) {
          startTransfer(file);
        }
      } else {
        setSelectedFiles((prev) => {
          const nextFiles = multiple ? [...prev, ...valid] : valid.slice(0, 1);
          syncFieldValue(nextFiles, onValueChange);
          return nextFiles;
        });
      }
      onFileSelect?.(rawFileList ?? null);
    },
    [
      maxSize,
      accept,
      multiple,
      hasUploader,
      startTransfer,
      emitFieldRef,
      setSelectedFiles,
      syncFieldValue,
      onFileSelect,
    ],
  );

  return { validationError, setValidationError, handleFileSelect };
};
