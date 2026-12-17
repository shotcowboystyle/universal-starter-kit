import { useCallback, useState } from 'react';
import type { RefObject } from 'react';

import type { EditorState, RichEditorRef } from './types';
import { defaultEditorState } from './types';

interface EditorShellOptions {
  /** Controlled fullscreen; wins over the internal value. */
  fullscreen?: boolean;
  defaultFullscreen: boolean;
  onStateChange?: (state: EditorState) => void;
  onFullscreenChange?: (fullscreen: boolean) => void;
}

/** The editor state mirror and the fullscreen flag, shared by the web and native `RichEditor`. */
export const useEditorShell = ({
  fullscreen: fullscreenProp,
  defaultFullscreen,
  onStateChange,
  onFullscreenChange,
}: EditorShellOptions) => {
  const [editorState, setEditorState] = useState<EditorState>(defaultEditorState);
  const [internalFullscreen, setInternalFullscreen] = useState(defaultFullscreen);
  const fullscreen = fullscreenProp ?? internalFullscreen;

  const handleStateChange = useCallback(
    (state: EditorState) => {
      setEditorState(state);
      onStateChange?.(state);
    },
    [onStateChange],
  );

  const handleFullscreenChange = useCallback(
    (next: boolean) => {
      setInternalFullscreen(next);
      onFullscreenChange?.(next);
    },
    [onFullscreenChange],
  );

  return { editorState, fullscreen, handleStateChange, handleFullscreenChange };
};

/**
 * The `RichEditorRef` methods that are a plain per-call delegation to the live
 * editor on both platforms. Delegating per call matters: a frozen
 * `editorRef.current` snapshot would bind the first render's methods.
 */
export const delegatedEditorMethods = (
  editorRef: RefObject<RichEditorRef | null>,
): Pick<RichEditorRef, 'blur' | 'executeCommand' | 'getState'> => ({
  executeCommand: (command, payload) => editorRef.current?.executeCommand(command, payload),
  getState: () => editorRef.current?.getState() ?? defaultEditorState,
  // oxlint-disable-next-line github/no-blur -- forwards the editor API's blur(), not a DOM element blur
  blur: () => editorRef.current?.blur(),
});
