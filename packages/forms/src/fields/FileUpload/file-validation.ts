import { t } from '../../shared/t';

export interface FileLimits {
  /** In bytes; `0` or unset means no limit. */
  maxSize?: number;
  /** Comma-separated extensions (`.pdf`) and MIME patterns (`image/*`). */
  accept?: string;
}

const SIZE_UNITS = ['Bytes', 'KB', 'MB', 'GB'];
const BYTES_PER_UNIT = 1024;

/** Human size ("1.5 MB"); the unit is localized. */
export const formatFileSize = (bytes: number): string => {
  if (bytes === 0) {
    return t('0 Bytes');
  }
  const unit = Math.floor(Math.log(bytes) / Math.log(BYTES_PER_UNIT));
  return `${Number((bytes / BYTES_PER_UNIT ** unit).toFixed(2))} ${t(SIZE_UNITS[unit])}`;
};

const matchesAcceptToken = (file: File, token: string): boolean => {
  if (token.startsWith('.')) {
    return file.name.toLowerCase().endsWith(token.toLowerCase());
  }
  return new RegExp(token.replace('*', '.*'), 'u').test(file.type);
};

/** The reason `file` is rejected, or `null` when it satisfies `limits`. */
export const validateFile = (file: File, { maxSize, accept }: FileLimits): string | null => {
  if (maxSize !== undefined && maxSize !== 0 && file.size > maxSize) {
    return t('File size must be less than {{size}}', { size: formatFileSize(maxSize) });
  }
  if (accept === undefined || accept === '') {
    return null;
  }
  const tokens = accept.split(',').map((token) => token.trim());
  if (tokens.some((token) => matchesAcceptToken(file, token))) {
    return null;
  }
  return t('File type not accepted. Accepted types: {{types}}', { types: accept });
};

export interface FilePartition {
  valid: File[];
  errors: string[];
}

/** Splits a selection into accepted files and one `name: reason` line per rejected file. */
export const partitionFiles = (files: readonly File[], limits: FileLimits): FilePartition => {
  const valid: File[] = [];
  const errors: string[] = [];
  for (const file of files) {
    const reason = validateFile(file, limits);
    if (reason === null) {
      valid.push(file);
    } else {
      errors.push(`${file.name}: ${reason}`);
    }
  }
  return { valid, errors };
};
