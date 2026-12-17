import { useCallback } from 'react';
import type { RefObject } from 'react';

import type { EditorCommand, RichEditorRef, ToolbarSection } from '../types';

/** What the web and native fixed toolbars both need from the editor ref and the `sections` prop. */
export const useToolbarCommands = (editorRef: RefObject<RichEditorRef | null>, sections?: ToolbarSection[]) => {
  const executeCommand = useCallback(
    (command: EditorCommand) => {
      editorRef.current?.executeCommand(command);
    },
    [editorRef],
  );

  const visible = (section: ToolbarSection): boolean => !sections || sections.includes(section);

  return { executeCommand, visible };
};
