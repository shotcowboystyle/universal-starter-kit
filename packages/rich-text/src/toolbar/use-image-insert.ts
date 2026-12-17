import { useCallback, useState } from 'react';
import type { RefObject } from 'react';

import type { RichEditorRef } from '../types';

/** Open state, URL draft and the insert handler behind the web and native `ImageDialog`. */
export const useImageInsert = (editorRef: RefObject<RichEditorRef | null>) => {
  const [open, setOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState('');

  const handleInsert = useCallback(() => {
    const trimmed = imageUrl.trim();
    if (trimmed) {
      editorRef.current?.executeCommand('image', { src: trimmed });
      setImageUrl('');
      setOpen(false);
    }
  }, [imageUrl, editorRef]);

  return { open, setOpen, imageUrl, setImageUrl, handleInsert };
};
