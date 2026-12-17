import { useCallback, useRef } from 'react';
import { isWeb } from 'tamagui';

import type { NativePickedFile } from './file-picker-types';

/** Preview source for a picked file: a device URI on native, an object URL (cached, released on demand) on web. */
export const usePreviewUrls = () => {
  const previewUrlsRef = useRef(new Map<File, string>());

  const releasePreviewUrls = useCallback(() => {
    for (const url of previewUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    previewUrlsRef.current.clear();
  }, []);

  const revokePreviewUrl = useCallback((file: File) => {
    const previewUrl = previewUrlsRef.current.get(file);
    if (previewUrl !== undefined) {
      URL.revokeObjectURL(previewUrl);
      previewUrlsRef.current.delete(file);
    }
  }, []);

  const getFilePreview = useCallback((file: File) => {
    if (!isWeb) {
      // Native picks carry a device URI instead of a blob; tamagui's Image
      // takes it through the same `src` prop the web preview uses.
      // SAFETY: native picks are NativePickedFile objects (see useNativePicker), so `uri` is present or the object is a plain File without it.
      const { uri } = file as Partial<NativePickedFile>;
      return uri !== undefined && uri !== '' && file.type?.startsWith('image/') ? uri : null;
    }
    if (!file.type.startsWith('image/')) {
      return null;
    }
    const existingUrl = previewUrlsRef.current.get(file);
    if (existingUrl !== undefined) {
      return existingUrl;
    }
    const nextUrl = URL.createObjectURL(file);
    previewUrlsRef.current.set(file, nextUrl);
    return nextUrl;
  }, []);

  return { releasePreviewUrls, revokePreviewUrl, getFilePreview };
};
