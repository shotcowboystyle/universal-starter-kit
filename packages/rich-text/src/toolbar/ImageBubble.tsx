/**
 * Bubble menu shown when an image node is selected.
 * Provides options to update alt text or remove the image.
 */

import { PencilSimpleIcon, TrashIcon } from '@phosphor-icons/react';
import { elevationShadow, useResolvedKnobs } from '@repo/theme';
import type { Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { useCallback, useState } from 'react';
import { Text, XStack } from 'tamagui';

import { t } from '../shared/t';

import { BubbleEditForm } from './BubbleEditForm';
import { ToolbarButton } from './ToolbarButton';

export interface ImageBubbleProps {
  editor: Editor | null;
}

export const ImageBubble = ({ editor }: ImageBubbleProps) => {
  const { knobProps } = useResolvedKnobs();
  const [editing, setEditing] = useState(false);
  const [altText, setAltText] = useState('');

  const handleEdit = useCallback(() => {
    if (!editor) {
      return;
    }
    // SAFETY: the image node schema declares `alt` as a string or null.
    const { alt } = editor.getAttributes('image') as { alt?: string | null };
    setAltText(alt ?? '');
    setEditing(true);
  }, [editor]);

  const handleSave = useCallback(() => {
    if (!editor) {
      return;
    }
    editor.chain().focus().updateAttributes('image', { alt: altText }).run();
    setEditing(false);
  }, [editor, altText]);

  const cancelEditing = useCallback(() => {
    setEditing(false);
  }, []);

  const handleDelete = useCallback(() => {
    if (!editor) {
      return;
    }
    editor.chain().focus().deleteSelection().run();
  }, [editor]);

  if (!editor) {
    return null;
  }

  return (
    <BubbleMenu
      editor={editor}
      className="rt-bubble-menu"
      shouldShow={({ editor: e }) => e.isActive('image')}>
      <XStack
        backgroundColor="background"
        borderWidth={1}
        borderColor="border-color"
        borderRadius={knobProps.borderRadius.borderRadius}
        padding="1-5"
        gap="1-5"
        alignItems="center"
        {...elevationShadow(knobProps.elevation)}>
        {editing ? (
          <BubbleEditForm
            heading={
              <Text
                fontSize={12}
                fontWeight="600">
                {t('Alt text')}
              </Text>
            }
            placeholder={t('Describe this image...')}
            value={altText}
            onChangeText={setAltText}
            onSave={handleSave}
            onCancel={cancelEditing}
            saveLabel={t('Save alt text')}
          />
        ) : (
          <>
            <Text
              fontSize={12}
              color="color10"
              maxWidth={200}
              numberOfLines={1}>
              {editor.getAttributes('image').alt ?? t('No alt text')}
            </Text>
            <ToolbarButton
              onPress={handleEdit}
              aria-label={t('Edit alt text')}
              tooltip={t('Edit alt text')}>
              <PencilSimpleIcon size={14} />
            </ToolbarButton>
            <ToolbarButton
              onPress={handleDelete}
              aria-label={t('Delete image')}
              tooltip={t('Delete image')}>
              <TrashIcon size={14} />
            </ToolbarButton>
          </>
        )}
      </XStack>
    </BubbleMenu>
  );
};
