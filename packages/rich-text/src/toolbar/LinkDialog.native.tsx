/**
 * Link dialog for native: a small modal with a URL input.
 *
 * The web version uses a Popover; native uses an RN Modal (10Tap has no
 * floating anchors). Same command contract: executeCommand("link",
 * { href }) to set, { href: null } to remove.
 */

import { useState } from 'react';

import { t } from '../shared/t';
import type { EditorState, RichEditorRef } from '../types';

import { LinkIcon } from './icons';
import { LinkActionButtons, useLinkCommands } from './link-dialog-parts';
import { ToolbarButton } from './ToolbarButton';
import { UrlDialogModal } from './UrlDialogModal.native';

export interface LinkDialogProps {
  /** Reference to the editor */
  editorRef: React.RefObject<RichEditorRef | null>;
  /** Current editor state */
  state: EditorState;
  /** Whether the dialog is disabled */
  disabled?: boolean;
}

export const LinkDialog = ({ editorRef, state, disabled }: LinkDialogProps) => {
  const [open, setOpen] = useState(false);
  const { linkUrl, setLinkUrl, handleSubmit, handleRemove } = useLinkCommands(editorRef, setOpen);

  return (
    <>
      <ToolbarButton
        active={state.isLink}
        disabled={disabled}
        onPress={() => {
          setOpen(true);
        }}
        aria-label={t('Link')}>
        <LinkIcon />
      </ToolbarButton>
      <UrlDialogModal
        open={open}
        onClose={() => {
          setOpen(false);
        }}
        title={state.isLink ? t('Edit Link') : t('Add Link')}
        placeholder="https://example.com"
        value={linkUrl}
        onChangeText={setLinkUrl}
        onSubmit={handleSubmit}>
        <LinkActionButtons
          isLink={state.isLink}
          linkUrl={linkUrl}
          onRemove={handleRemove}
          onSubmit={handleSubmit}
        />
      </UrlDialogModal>
    </>
  );
};
