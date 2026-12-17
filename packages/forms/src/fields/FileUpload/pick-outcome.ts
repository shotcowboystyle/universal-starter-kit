import type { NativePickOutcome } from './file-picker-types';

export type PickKind = 'unavailable' | 'denied' | 'ignored' | 'files';

/**
 * What a native pick amounts to. A dismissed picker (or an empty result) is
 * not an interaction: the value, the error and the touched state stay exactly
 * as they were (web cancels the same way).
 */
export const classifyPick = ({ unavailable, denied, canceled, files }: NativePickOutcome): PickKind => {
  if (unavailable) {
    return 'unavailable';
  }
  if (denied) {
    return 'denied';
  }
  return canceled || files.length === 0 ? 'ignored' : 'files';
};
