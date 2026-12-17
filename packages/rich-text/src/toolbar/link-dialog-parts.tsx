import { Button } from '@repo/forms';
import { useCallback, useState } from 'react';
import type { RefObject } from 'react';

import { t } from '../shared/t';
import { normalizeUrl } from '../shared/url';
import type { RichEditorRef } from '../types';

/** The URL draft plus submit / remove handlers behind the web and native `LinkDialog`. */
export const useLinkCommands = (editorRef: RefObject<RichEditorRef | null>, setOpen: (open: boolean) => void) => {
  const [linkUrl, setLinkUrl] = useState('');

  const handleSubmit = useCallback(() => {
    const normalized = normalizeUrl(linkUrl);
    if (normalized) {
      editorRef.current?.executeCommand('link', { href: normalized });
    }
    setLinkUrl('');
    setOpen(false);
  }, [linkUrl, editorRef, setOpen]);

  const handleRemove = useCallback(() => {
    editorRef.current?.executeCommand('link', { href: null });
    setOpen(false);
  }, [editorRef, setOpen]);

  return { linkUrl, setLinkUrl, handleSubmit, handleRemove };
};

interface LinkActionButtonsProps {
  isLink: boolean;
  linkUrl: string;
  onRemove: () => void;
  onSubmit: () => void;
}

/** Remove (only on an existing link) and Add / Update. */
export const LinkActionButtons = ({ isLink, linkUrl, onRemove, onSubmit }: LinkActionButtonsProps) => (
  <>
    {isLink && (
      <Button
        size="$2"
        error
        onPress={onRemove}
        aria-label={t('Remove link')}>
        {t('Remove')}
      </Button>
    )}
    <Button
      size="$2"
      theme="active"
      onPress={onSubmit}
      disabled={!linkUrl.trim()}
      aria-label={isLink ? t('Update link') : t('Add link')}>
      {isLink ? t('Update') : t('Add')}
    </Button>
  </>
);
