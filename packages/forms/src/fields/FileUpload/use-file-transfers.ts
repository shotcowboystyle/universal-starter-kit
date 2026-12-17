import { useCallback, useEffect, useRef, useState } from 'react';

import { t } from '../../shared/t';

import type { FileTransferError, FileUploadHandler } from './transfer-types';

export type TransferStatus = 'uploading' | 'failed';

export interface TransferItem {
  id: string;
  file: File;
  status: TransferStatus;
  progress: number;
  error?: FileTransferError | null;
  controller: AbortController;
}

const clampPercent = (percent: number) => Math.min(100, Math.max(0, Math.round(percent || 0)));

const isAbort = (error: Error | undefined, controller: AbortController) =>
  controller.signal.aborted || error?.name === 'AbortError';

const messageOf = (error: Error | undefined): string => {
  const message = error?.message ?? '';
  return message === '' ? t('Upload failed') : message;
};

const failureOf = (error: Error | undefined): FileTransferError => ({
  problem: messageOf(error),
  action: t('Try again or remove the file'),
  cta: t('Retry'),
});

interface TransferStoreInput {
  onUpload: FileUploadHandler | undefined;
  multiple: boolean;
}

/** The transfer rows plus the refs the async upload pipeline reads. */
const useTransferStore = ({ onUpload, multiple }: TransferStoreInput) => {
  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const transfersRef = useRef<TransferItem[]>([]);
  const onUploadRef = useRef(onUpload);
  const multipleRef = useRef(multiple);
  useEffect(() => {
    onUploadRef.current = onUpload;
    multipleRef.current = multiple;
  }, [onUpload, multiple]);

  const setTransfersAndRef = useCallback((updater: (prev: TransferItem[]) => TransferItem[]) => {
    setTransfers((prev) => {
      const next = updater(prev);
      transfersRef.current = next;
      return next;
    });
  }, []);

  const removeTransferRow = useCallback(
    (transferId: string) => {
      setTransfersAndRef((prev) => prev.filter((item) => item.id !== transferId));
    },
    [setTransfersAndRef],
  );

  const patchTransferRow = useCallback(
    (transferId: string, patch: Partial<TransferItem>) => {
      setTransfersAndRef((prev) => prev.map((item) => (item.id === transferId ? { ...item, ...patch } : item)));
    },
    [setTransfersAndRef],
  );

  const abortAllTransfers = useCallback(() => {
    for (const item of transfersRef.current) {
      item.controller.abort();
    }
  }, []);

  return {
    transfers,
    transfersRef,
    onUploadRef,
    multipleRef,
    setTransfersAndRef,
    removeTransferRow,
    patchTransferRow,
    abortAllTransfers,
  };
};

type TransferStore = ReturnType<typeof useTransferStore>;

interface TransferRunnerInput extends Pick<TransferStore, 'onUploadRef' | 'removeTransferRow' | 'patchTransferRow'> {
  /** Called once a file's upload resolved and it joins the committed list. */
  onCommit: (file: File) => void;
}

const useTransferRunner = ({ onUploadRef, removeTransferRow, patchTransferRow, onCommit }: TransferRunnerInput) =>
  useCallback(
    async (transferId: string, file: File, controller: AbortController) => {
      const upload = onUploadRef.current;
      if (!upload) {
        return;
      }
      try {
        await upload(file, {
          onProgress: (percent) => {
            patchTransferRow(transferId, { progress: clampPercent(percent) });
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted) {
          return;
        }
        removeTransferRow(transferId);
        onCommit(file);
      } catch (error) {
        const fault = error instanceof Error ? error : undefined;
        if (isAbort(fault, controller)) {
          removeTransferRow(transferId);
          return;
        }
        patchTransferRow(transferId, { status: 'failed', error: failureOf(fault) });
      }
    },
    [onUploadRef, patchTransferRow, removeTransferRow, onCommit],
  );

interface FileTransfersInput extends TransferStoreInput {
  onCommit: (file: File) => void;
  /** Releases the preview for a file whose row is removed (web). */
  revokePreviewUrl: (file: File) => void;
}

/**
 * Upload queue: each chosen file becomes an uploading row (progress, cancel,
 * retry); it joins the committed list through `onCommit` only when the
 * transport resolves.
 */
export const useFileTransfers = ({ onUpload, multiple, onCommit, revokePreviewUrl }: FileTransfersInput) => {
  const store = useTransferStore({ onUpload, multiple });
  const { transfersRef, multipleRef, onUploadRef, setTransfersAndRef, removeTransferRow, patchTransferRow } = store;
  const { abortAllTransfers } = store;
  const runTransfer = useTransferRunner({ onUploadRef, removeTransferRow, patchTransferRow, onCommit });
  const seqRef = useRef(0);
  const hasUploader = useCallback(() => onUploadRef.current !== undefined, [onUploadRef]);

  const startTransfer = useCallback(
    (file: File) => {
      if (!multipleRef.current) {
        abortAllTransfers();
        setTransfersAndRef(() => []);
      }
      seqRef.current += 1;
      const transferId = `xfer-${seqRef.current}`;
      const controller = new AbortController();
      setTransfersAndRef((prev) => [...prev, { id: transferId, file, status: 'uploading', progress: 0, controller }]);
      void runTransfer(transferId, file, controller);
    },
    [multipleRef, abortAllTransfers, setTransfersAndRef, runTransfer],
  );

  const cancelTransfer = useCallback(
    (transferId: string) => {
      transfersRef.current.find((row) => row.id === transferId)?.controller.abort();
      removeTransferRow(transferId);
    },
    [transfersRef, removeTransferRow],
  );

  const retryTransfer = useCallback(
    (transferId: string) => {
      const item = transfersRef.current.find((row) => row.id === transferId);
      if (!item) {
        return;
      }
      item.controller.abort();
      const controller = new AbortController();
      patchTransferRow(transferId, { status: 'uploading', progress: 0, error: null, controller });
      void runTransfer(transferId, item.file, controller);
    },
    [transfersRef, patchTransferRow, runTransfer],
  );

  const removeTransfer = useCallback(
    (transferId: string) => {
      const item = transfersRef.current.find((row) => row.id === transferId);
      item?.controller.abort();
      if (item) {
        revokePreviewUrl(item.file);
      }
      removeTransferRow(transferId);
    },
    [transfersRef, removeTransferRow, revokePreviewUrl],
  );

  return {
    transfers: store.transfers,
    abortAllTransfers,
    hasUploader,
    startTransfer,
    handleCancelTransfer: cancelTransfer,
    handleRetryTransfer: retryTransfer,
    handleRemoveTransfer: removeTransfer,
  };
};
