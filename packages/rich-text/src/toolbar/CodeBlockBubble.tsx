/**
 * Bubble menu shown when cursor is inside a code block.
 * Provides language selection, copy-to-clipboard, and remove actions.
 */

import { CheckIcon, CopyIcon, TrashIcon } from '@phosphor-icons/react';
import { elevationShadow, useResolvedKnobs } from '@repo/theme';
import { PopoverContent } from '@repo/ui';
import type { Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Popover, Text, XStack, YStack } from 'tamagui';

import { getBlockVirtualElement } from '../editor/block-anchor';
import { t } from '../shared/t';
import { DropdownMenuItemFrame } from '../styled';

import { ToolbarButton, ToolbarDropdownButton } from './ToolbarButton';

const PLAIN_TEXT = 'Plain text';

const LANGUAGES = [
  { value: null, label: PLAIN_TEXT },
  { value: 'bash', label: 'Bash' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'csharp', label: 'C#' },
  { value: 'css', label: 'CSS' },
  { value: 'go', label: 'Go' },
  { value: 'graphql', label: 'GraphQL' },
  { value: 'java', label: 'Java' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'json', label: 'JSON' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'math', label: 'Math (TeX)' },
  { value: 'mermaid', label: 'Mermaid' },
  { value: 'php', label: 'PHP' },
  { value: 'python', label: 'Python' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'rust', label: 'Rust' },
  { value: 'scss', label: 'SCSS' },
  { value: 'sql', label: 'SQL' },
  { value: 'swift', label: 'Swift' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'xml', label: 'XML / HTML' },
  { value: 'yaml', label: 'YAML' },
] as const;

export interface CodeBlockBubbleProps {
  editor: Editor | null;
}

/** Reads the text of the code block the selection sits in */
const getActiveCodeBlockText = (editor: Editor): string => {
  const { $from } = editor.state.selection;
  for (let { depth } = $from; depth >= 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === 'codeBlock') {
      return node.textContent;
    }
  }
  return '';
};

const CODE_BLOCK_NODE = 'codeBlock';
const COPIED_RESET_MS = 1500;

type Language = (typeof LANGUAGES)[number];

/** The plain-text entry is localized; every other label is a proper name. */
const optionLabel = (lang: Language): string => (lang.value === null ? t(PLAIN_TEXT) : lang.label);

/** Label for the trigger: the known name, else the raw language id, else plain text. */
const currentLanguageLabel = (current: string | null): string => {
  const known = LANGUAGES.find((l) => l.value === current);
  return known ? optionLabel(known) : (current ?? t(PLAIN_TEXT));
};

/** Copies the active code block and shows "Copied" briefly. */
const useCopyCode = (editor: Editor | null) => {
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) {
        clearTimeout(copiedTimer.current);
      }
    },
    [],
  );

  const copyCode = useCallback(async () => {
    if (!editor) {
      return;
    }
    try {
      await navigator.clipboard.writeText(getActiveCodeBlockText(editor));
      setCopied(true);
      if (copiedTimer.current !== null) {
        clearTimeout(copiedTimer.current);
      }
      copiedTimer.current = setTimeout(() => {
        setCopied(false);
      }, COPIED_RESET_MS);
    } catch (error) {
      console.warn('[rich-text] copy failed:', error);
    }
  }, [editor]);

  return { copied, copyCode };
};

interface LanguageMenuProps {
  currentLang: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (lang: string | null) => void;
}

const LanguageMenu = ({ currentLang, open, onOpenChange, onSelect }: LanguageMenuProps) => (
  <Popover
    open={open}
    onOpenChange={onOpenChange}
    placement="bottom-start">
    <Popover.Trigger asChild>
      <ToolbarDropdownButton
        onPress={() => {
          onOpenChange(true);
        }}
        aria-label={t('Select language')}>
        <Text fontSize={12}>{currentLanguageLabel(currentLang)}</Text>
      </ToolbarDropdownButton>
    </Popover.Trigger>
    <PopoverContent
      // SP-EDGE: container owns only its border — items own all padding.
      padding={0}
      overflow="hidden">
      <YStack
        gap="0-5"
        minWidth={160}
        maxHeight={280}
        overflow="scroll">
        {LANGUAGES.map((lang) => (
          <DropdownMenuItemFrame
            key={lang.label}
            active={currentLang === lang.value}
            onPress={() => {
              onSelect(lang.value);
            }}
            aria-label={optionLabel(lang)}>
            <Text fontSize={13}>{optionLabel(lang)}</Text>
          </DropdownMenuItemFrame>
        ))}
      </YStack>
    </PopoverContent>
  </Popover>
);

export const CodeBlockBubble = ({ editor }: CodeBlockBubbleProps) => {
  const { knobProps } = useResolvedKnobs();
  const [langOpen, setLangOpen] = useState(false);
  const { copied, copyCode } = useCopyCode(editor);

  // SAFETY: the codeBlock node schema (CodeBlockLowlight) declares `language` as a string or null.
  const { language } = (editor?.getAttributes(CODE_BLOCK_NODE) ?? {}) as { language?: string | null };

  const setLanguage = useCallback(
    (lang: string | null) => {
      if (!editor) {
        return;
      }
      editor.chain().focus().updateAttributes(CODE_BLOCK_NODE, { language: lang }).run();
      setLangOpen(false);
    },
    [editor],
  );

  const removeCodeBlock = useCallback(() => {
    if (!editor) {
      return;
    }
    editor.chain().focus().toggleCodeBlock().run();
  }, [editor]);

  if (!editor) {
    return null;
  }

  return (
    <BubbleMenu
      editor={editor}
      className="rt-bubble-menu"
      shouldShow={({ editor: e }) => e.isActive(CODE_BLOCK_NODE)}
      // Anchor to the <pre> rect (not the caret) so the bubble sits above
      // the block instead of covering its first line, and does not chase
      // the caret while typing.
      getReferencedVirtualElement={() => getBlockVirtualElement(editor, CODE_BLOCK_NODE)}
      options={{ placement: 'top-start', offset: 6 }}>
      <XStack
        backgroundColor="background"
        borderWidth={1}
        borderColor="border-color"
        borderRadius={knobProps.borderRadius.borderRadius}
        padding="1"
        gap="1"
        alignItems="center"
        {...elevationShadow(knobProps.elevation)}>
        <LanguageMenu
          currentLang={language ?? null}
          open={langOpen}
          onOpenChange={setLangOpen}
          onSelect={setLanguage}
        />

        <ToolbarButton
          onPress={() => {
            void copyCode();
          }}
          aria-label={copied ? t('Copied') : t('Copy code')}
          tooltip={copied ? t('Copied') : t('Copy code')}>
          {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
        </ToolbarButton>

        <ToolbarButton
          onPress={removeCodeBlock}
          aria-label={t('Remove code block')}
          tooltip={t('Remove code block')}>
          <TrashIcon size={14} />
        </ToolbarButton>
      </XStack>
    </BubbleMenu>
  );
};
