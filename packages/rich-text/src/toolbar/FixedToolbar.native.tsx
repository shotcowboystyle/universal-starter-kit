/**
 * Fixed toolbar for the rich text editor (native)
 *
 * Same interface as web version but uses NATIVE_SUPPORTED_COMMANDS to hide
 * unsupported features entirely (not show disabled buttons).
 * Uses React Native ScrollView horizontal instead of CSS-based scroll.
 */

import { ScrollView } from '@repo/ui';
import type { ReactNode } from 'react';
import { Text, XStack } from 'tamagui';

import { NATIVE_SUPPORTED_COMMANDS } from '../constants';
import { t } from '../shared/t';
import { ToolbarFrame } from '../styled';
import type { EditorCommand, EditorState, RichEditorRef, ToolbarSection } from '../types';
import { defaultEditorState } from '../types';

import { TextColorPicker, HighlightColorPicker } from './ColorPicker';
import {
  UndoIcon,
  RedoIcon,
  BoldIcon,
  ItalicIcon,
  UnderlineIcon,
  StrikeIcon,
  AlignLeftIcon,
  AlignCenterIcon,
  AlignRightIcon,
  AlignJustifyIcon,
  BlockquoteIcon,
  ClearFormattingIcon,
} from './icons';
import { ImageDialog } from './ImageDialog';
import { LinkDialog } from './LinkDialog';
import { ToolbarButton } from './ToolbarButton';
import { ToolbarGroup } from './ToolbarGroup';
import { useToolbarCommands } from './use-toolbar-commands';

// ===========================================================================
// Types
// ===========================================================================

export interface FixedToolbarProps {
  /** Reference to the editor */
  editorRef: React.RefObject<RichEditorRef | null>;
  /** Current editor state */
  state?: EditorState;
  /** Toolbar sections to show (shows all when omitted) */
  sections?: ToolbarSection[];
  /** Whether the toolbar has an error state */
  hasError?: boolean;
  /**
   * Which edge the toolbar docks to (default: "top"). "bottom" flips the
   * hairline to the top edge -- used by the fullscreen modal where the
   * toolbar rides above the keyboard.
   */
  docked?: 'top' | 'bottom';
  /** Interface parity with web (native fullscreen is the modal; no toggle button) */
  fullscreen?: boolean;
  /** Interface parity with web (ignored on native) */
  onFullscreenToggle?: () => void;
}

// ===========================================================================
// Helpers
// ===========================================================================

/**
 * Checks if a command is supported on native (10Tap).
 * Unsupported commands are hidden entirely rather than shown disabled.
 */
const isNativeSupported = (command: EditorCommand): boolean => NATIVE_SUPPORTED_COMMANDS[command];

/**
 * Checks if any command in a group is supported on native.
 * If no commands in a section are supported, the entire section is hidden.
 */
const hasAnySupportedCommand = (commands: EditorCommand[]): boolean => commands.some(isNativeSupported);

// ===========================================================================
// Button table
// ===========================================================================

interface ButtonSpec {
  command: EditorCommand;
  /** Localized at render time, so the locale can change after import. */
  label: () => string;
  glyph: ReactNode;
  /** Toggle state; omitted for buttons without one. */
  isActive?: (state: EditorState) => boolean | undefined;
}

interface SectionSpec {
  section: ToolbarSection;
  /** Commands that decide whether the section shows at all (a superset of its buttons). */
  commands: EditorCommand[];
  buttons: ButtonSpec[];
}

const FORMATTING: SectionSpec = {
  // subscript and superscript are NOT supported on native -- hidden entirely
  section: 'formatting',
  commands: ['bold', 'italic', 'underline', 'strike', 'code'],
  buttons: [
    { command: 'bold', label: () => t('Bold'), glyph: <BoldIcon>B</BoldIcon>, isActive: (s) => s.isBold },
    { command: 'italic', label: () => t('Italic'), glyph: <ItalicIcon>I</ItalicIcon>, isActive: (s) => s.isItalic },
    {
      command: 'underline',
      label: () => t('Underline'),
      glyph: <UnderlineIcon>U</UnderlineIcon>,
      isActive: (s) => s.isUnderline,
    },
    {
      command: 'strike',
      label: () => t('Strikethrough'),
      glyph: <StrikeIcon>S</StrikeIcon>,
      isActive: (s) => s.isStrike,
    },
    { command: 'code', label: () => t('Code'), glyph: <Text>{'</>'}</Text>, isActive: (s) => s.isCode },
  ],
};

const HEADING: SectionSpec = {
  section: 'heading',
  commands: ['heading1', 'heading2', 'heading3', 'paragraph'],
  buttons: [
    {
      command: 'heading1',
      label: () => t('Heading 1'),
      glyph: <Text fontWeight="700">H1</Text>,
      isActive: (s) => s.isHeading1,
    },
    {
      command: 'heading2',
      label: () => t('Heading 2'),
      glyph: <Text fontWeight="600">H2</Text>,
      isActive: (s) => s.isHeading2,
    },
    {
      command: 'heading3',
      label: () => t('Heading 3'),
      glyph: <Text fontWeight="600">H3</Text>,
      isActive: (s) => s.isHeading3,
    },
  ],
};

// Alignment is not supported on native -- the whole group hides
const ALIGNMENT: SectionSpec = {
  section: 'alignment',
  commands: ['alignLeft', 'alignCenter', 'alignRight', 'alignJustify'],
  buttons: [
    {
      command: 'alignLeft',
      label: () => t('Align Left'),
      glyph: <AlignLeftIcon />,
      isActive: (s) => s.textAlign === 'left',
    },
    {
      command: 'alignCenter',
      label: () => t('Align Center'),
      glyph: <AlignCenterIcon />,
      isActive: (s) => s.textAlign === 'center',
    },
    {
      command: 'alignRight',
      label: () => t('Align Right'),
      glyph: <AlignRightIcon />,
      isActive: (s) => s.textAlign === 'right',
    },
    {
      command: 'alignJustify',
      label: () => t('Justify'),
      glyph: <AlignJustifyIcon />,
      isActive: (s) => s.textAlign === 'justify',
    },
  ],
};

const LIST: SectionSpec = {
  section: 'list',
  commands: ['bulletList', 'orderedList', 'taskList'],
  buttons: [
    { command: 'bulletList', label: () => t('Bullet List'), glyph: <Text>•</Text>, isActive: (s) => s.isBulletList },
    {
      command: 'orderedList',
      label: () => t('Ordered List'),
      glyph: <Text>1.</Text>,
      isActive: (s) => s.isOrderedList,
    },
    { command: 'taskList', label: () => t('Task List'), glyph: <Text>[ ]</Text>, isActive: (s) => s.isTaskList },
  ],
};

// Block: only blockquote is supported on native; codeBlock and horizontalRule hide
const BLOCK: SectionSpec = {
  section: 'block',
  commands: ['blockquote', 'codeBlock', 'horizontalRule'],
  buttons: [
    { command: 'blockquote', label: () => t('Blockquote'), glyph: <BlockquoteIcon />, isActive: (s) => s.isBlockquote },
  ],
};

// ===========================================================================
// Sections
// ===========================================================================

interface SectionContext {
  editorRef: FixedToolbarProps['editorRef'];
  state: EditorState;
  executeCommand: (command: EditorCommand) => void;
  visible: (section: ToolbarSection) => boolean;
}

/** One toolbar button; unsupported commands render nothing (hidden, never disabled). */
const CommandButton = ({
  spec,
  state,
  executeCommand,
}: { spec: ButtonSpec } & Pick<SectionContext, 'state' | 'executeCommand'>) => {
  if (!isNativeSupported(spec.command)) {
    return null;
  }
  return (
    <ToolbarButton
      active={spec.isActive?.(state)}
      onPress={() => {
        executeCommand(spec.command);
      }}
      aria-label={spec.label()}>
      {spec.glyph}
    </ToolbarButton>
  );
};

const ButtonSection = ({ spec, ...ctx }: { spec: SectionSpec } & SectionContext) => (
  <ToolbarGroup visible={ctx.visible(spec.section) && hasAnySupportedCommand(spec.commands)}>
    {spec.buttons.map((button) => (
      <CommandButton
        key={button.command}
        spec={button}
        state={ctx.state}
        executeCommand={ctx.executeCommand}
      />
    ))}
  </ToolbarGroup>
);

const HistoryGroup = ({ visible, state, executeCommand }: SectionContext) => (
  <ToolbarGroup visible={visible('history') && hasAnySupportedCommand(['undo', 'redo'])}>
    {isNativeSupported('undo') && (
      <ToolbarButton
        disabled={!state.canUndo}
        onPress={() => {
          executeCommand('undo');
        }}
        aria-label={t('Undo')}>
        <UndoIcon />
      </ToolbarButton>
    )}
    {isNativeSupported('redo') && (
      <ToolbarButton
        disabled={!state.canRedo}
        onPress={() => {
          executeCommand('redo');
        }}
        aria-label={t('Redo')}>
        <RedoIcon />
      </ToolbarButton>
    )}
  </ToolbarGroup>
);

/**
 * Color must open a picker: bare textColor/highlight with no payload is a
 * no-op at best and historically wiped Tentap content when ColorBridge
 * received an undefined setColor.
 */
const ColorGroup = ({ visible, editorRef, state }: SectionContext) => (
  <ToolbarGroup visible={visible('color') && hasAnySupportedCommand(['textColor', 'highlight'])}>
    {isNativeSupported('textColor') && (
      <TextColorPicker
        editorRef={editorRef}
        state={state}
      />
    )}
    {isNativeSupported('highlight') && (
      <HighlightColorPicker
        editorRef={editorRef}
        state={state}
      />
    )}
  </ToolbarGroup>
);

/** Link, image and clear-formatting: dialogs / single actions rather than toggles. */
const TailGroups = ({ visible, editorRef, state, executeCommand }: SectionContext) => {
  const clearVisible = visible('clear') && isNativeSupported('clearFormatting');
  return (
    <>
      {/* Link (modal dialog -- a bare "link" command has no href and is a no-op) */}
      <ToolbarGroup visible={visible('link') && isNativeSupported('link')}>
        <LinkDialog
          editorRef={editorRef}
          state={state}
        />
      </ToolbarGroup>

      {/* Image (modal dialog -- a bare "image" command has no src and is a no-op) */}
      <ToolbarGroup
        visible={visible('image') && isNativeSupported('image')}
        showSeparator={!clearVisible}>
        <ImageDialog editorRef={editorRef} />
      </ToolbarGroup>

      {/* Clear formatting (not supported on native -- hidden entirely) */}
      <ToolbarGroup
        visible={clearVisible}
        showSeparator={false}>
        <ToolbarButton
          onPress={() => {
            executeCommand('clearFormatting');
          }}
          aria-label={t('Clear Formatting')}>
          <ClearFormattingIcon />
        </ToolbarButton>
      </ToolbarGroup>
    </>
  );
};

// ===========================================================================
// FixedToolbar (Native)
// ===========================================================================

/** The bottom-docked toolbar flips its hairline to the top edge. */
const dockedFrame = (docked: 'top' | 'bottom', hasError = false) =>
  docked === 'bottom'
    ? { borderBottomWidth: 0, borderTopWidth: 1, borderTopColor: hasError ? '$red10' : '$color6' }
    : undefined;

export const FixedToolbar = ({
  editorRef,
  state = defaultEditorState,
  sections,
  hasError,
  docked = 'top',
}: FixedToolbarProps) => {
  const { executeCommand, visible } = useToolbarCommands(editorRef, sections);
  const ctx: SectionContext = { editorRef, state, executeCommand, visible };

  return (
    <ToolbarFrame
      hasError={hasError}
      {...dockedFrame(docked, hasError)}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 8, gap: 2 }}>
        <XStack
          alignItems="center"
          gap={4}>
          <HistoryGroup {...ctx} />
          <ButtonSection
            spec={FORMATTING}
            {...ctx}
          />
          <ColorGroup {...ctx} />
          <ButtonSection
            spec={HEADING}
            {...ctx}
          />
          <ButtonSection
            spec={ALIGNMENT}
            {...ctx}
          />
          <ButtonSection
            spec={LIST}
            {...ctx}
          />
          <ButtonSection
            spec={BLOCK}
            {...ctx}
          />
          <TailGroups {...ctx} />
        </XStack>
      </ScrollView>
    </ToolbarFrame>
  );
};
