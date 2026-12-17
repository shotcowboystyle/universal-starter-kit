/**
 * Image dialog for native: a small modal with a URL input.
 *
 * The web version uses a Popover; native uses an RN Modal. Same command
 * contract: executeCommand("image", { src }).
 */

import { Button } from '@repo/forms';

import { t } from '../shared/t';
import type { RichEditorRef } from '../types';

import { ImageIcon } from './icons';
import { ToolbarButton } from './ToolbarButton';
import { UrlDialogModal } from './UrlDialogModal.native';
import { useImageInsert } from './use-image-insert';

export interface ImageDialogProps {
  /** Reference to the editor */
  editorRef: React.RefObject<RichEditorRef | null>;
  /** Whether the dialog is disabled */
  disabled?: boolean;
}

export const ImageDialog = ({ editorRef, disabled }: ImageDialogProps) => {
  const { open, setOpen, imageUrl, setImageUrl, handleInsert } = useImageInsert(editorRef);

  return (
    <>
      <ToolbarButton
        disabled={disabled}
        onPress={() => {
          setOpen(true);
        }}
        aria-label={t('Insert Image')}>
        <ImageIcon />
      </ToolbarButton>
      <UrlDialogModal
        open={open}
        onClose={() => {
          setOpen(false);
        }}
        title={t('Insert Image')}
        placeholder="https://example.com/image.jpg"
        value={imageUrl}
        onChangeText={setImageUrl}
        onSubmit={handleInsert}>
        <Button
          size="$2"
          theme="active"
          onPress={handleInsert}
          disabled={!imageUrl.trim()}
          aria-label={t('Insert image')}>
          {t('Insert')}
        </Button>
      </UrlDialogModal>
    </>
  );
};
