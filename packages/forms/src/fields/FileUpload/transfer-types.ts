/** Structured per-file transport error. */
export interface FileTransferError {
  problem: string;
  action: string;
  cta?: string;
}

export type FileUploadHandler = (
  file: File,
  ctx: { onProgress: (percent: number) => void; signal: AbortSignal },
) => Promise<void>;
