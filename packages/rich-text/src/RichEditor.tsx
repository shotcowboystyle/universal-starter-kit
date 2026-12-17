/**
 * RichEditor compound component (web)
 *
 * Combines the TiptapEditor, FixedToolbar, and BubbleToolbar into a compound
 * component with static properties:
 * - RichEditor.FixedToolbar
 * - RichEditor.BubbleToolbar
 * - RichEditor.Editor
 *
 * Root provides RichEditorContext with resolved size, compact, and disabled.
 * Uses useResolvedKnobs for knobs integration and clampRadiusForLargeComponent
 * for radius clamping (max $4).
 */

import { clampRadiusForLargeComponent } from '@repo/forms';
import { useResolvedKnobs } from '@repo/theme';
import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { ComponentProps, Ref, RefObject } from 'react';
import type { FontSizeTokens, SizeTokens } from 'tamagui';
import { getConfig, withStaticProperties } from 'tamagui';

import { RichEditorContext } from './context';
import { delegatedEditorMethods, useEditorShell } from './editor-shell';
import { TiptapEditor } from './editor/TiptapEditor';
import { EditorFrame } from './styled';
import { BubbleToolbar } from './toolbar/BubbleToolbar';
import { FixedToolbar } from './toolbar/FixedToolbar';
import { ResizeHandle } from './toolbar/ResizeHandle';
import { StatusBar } from './toolbar/StatusBar';
import type { EditorMode, RichEditorProps, RichEditorRef, ToolbarSection } from './types';

// ===========================================================================
// Combined Props
// ===========================================================================

export interface RichEditorCombinedProps extends RichEditorProps {
  /** Size token for the editor */
  size?: SizeTokens;
  /** Use compact sizing for tighter controls */
  compact?: boolean;
  /** Show the fixed toolbar (default: true) */
  showToolbar?: boolean;
  /** Show the bubble toolbar on text selection (default: false, web only) */
  showBubbleToolbar?: boolean;
  /** Toolbar sections to display (shows all when omitted) */
  sections?: ToolbarSection[];
  /** Show a drag handle to resize the editor vertically (default: true) */
  resizable?: boolean;
  /** Show word/character count status bar (default: true) */
  showStatusBar?: boolean;
  /** Controlled fullscreen state (uncontrolled when omitted) */
  fullscreen?: boolean;
  /** Initial fullscreen state when uncontrolled (default: false) */
  defaultFullscreen?: boolean;
  /** Called when the fullscreen state changes */
  onFullscreenChange?: (fullscreen: boolean) => void;
  /**
   * Native only: render the embedded inline editor instead of the
   * preview + fullscreen edit modal. Ignored on web (the web editor is
   * always inline; fullscreen is the toolbar toggle).
   */
  inlineEditing?: boolean;
}

// ===========================================================================
// Hooks
// ===========================================================================

/** Effects that bail early still return a cleanup so every path is consistent. */
const noCleanup = (): void => undefined;

// Escape exits fullscreen -- but open menus/dialogs get Escape first:
// popover content is still mounted while it dismisses on the same
// keydown (React unmounts async), so the presence check skips this
// handler until the next Escape. The slash menu stops propagation when
// it consumes Escape, so it never reaches here. defaultPrevented is NOT
// a usable signal -- ProseMirror preventDefaults Escape unconditionally
// whenever focus is inside the editor.
const useEscapeExitsFullscreen = (fullscreen: boolean, onExit: () => void): void => {
  const exit = useEffectEvent(onExit);
  useEffect(() => {
    if (!fullscreen || typeof document === 'undefined') {
      return noCleanup;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      const openOverlay = [
        ...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="menu"], [role="listbox"]'),
      ].some((el) => el.getClientRects().length > 0);
      if (openOverlay) {
        return;
      }
      exit();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [fullscreen]);
};

// Lock page scroll while fullscreen and clear any drag-resize inline
// height (ResizeHandle writes style.height, which would beat inset 0)
const useFullscreenScrollLock = (fullscreen: boolean, frameRef: RefObject<HTMLElement | null>): void => {
  useEffect(() => {
    if (!fullscreen || typeof document === 'undefined') {
      return noCleanup;
    }
    const frame = frameRef.current;
    const prevHeight = frame?.style.height ?? '';
    if (frame) {
      frame.style.height = '';
    }
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    // scrollbar-gutter: stable shrinks the initial containing block, which
    // would leave a gutter-wide strip beside the fixed inset-0 frame
    const prevGutter = document.documentElement.style.scrollbarGutter;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.scrollbarGutter = 'auto';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.documentElement.style.scrollbarGutter = prevGutter;
      if (frame) {
        frame.style.height = prevHeight;
      }
    };
  }, [fullscreen, frameRef]);
};

const hasPlainModifier = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;

const isLinkShortcut = (event: KeyboardEvent): boolean => hasPlainModifier(event) && event.key.toLowerCase() === 'k';

// Mod+K opens the link dialog (GitLab parity). Scoped to the editor
// frame so multiple editors on a page do not fight over the shortcut.
const useLinkShortcut = (
  frameRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  openLinkDialog: () => void,
): void => {
  const open = useEffectEvent(openLinkDialog);
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !enabled || typeof document === 'undefined') {
      return noCleanup;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isLinkShortcut(event)) {
        return;
      }
      event.preventDefault();
      open();
    };
    frame.addEventListener('keydown', handleKeyDown);
    return () => {
      frame.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled, frameRef]);
};

type KnobProps = ReturnType<typeof useResolvedKnobs>['knobProps'];

const useEditorFontFamilies = ({ body, heading }: Pick<KnobProps, 'body' | 'heading'>) => {
  const bodyToken = body?.fontFamily;
  const headingToken = heading?.fontFamily;
  return useMemo(() => {
    const fonts = getConfig()?.fonts;
    const resolve = (token: string | undefined): string | undefined => {
      if (token === undefined || token === '') {
        return undefined;
      }
      const key = token.startsWith('$') ? token.slice(1) : token;
      // SAFETY: Tamagui font definitions carry `family` as a CSS font-family string.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
      return fonts?.[key]?.family as string | undefined;
    };
    return { bodyFontFamily: resolve(bodyToken), headingFontFamily: resolve(headingToken) };
  }, [bodyToken, headingToken]);
};

// ===========================================================================
// RichEditorImpl
// ===========================================================================

/** Host-facing methods delegate per call: see `useDelegatedRef`. */
const useDelegatedRef = (ref: Ref<RichEditorRef> | undefined, internalRef: RefObject<RichEditorRef | null>): void => {
  // Delegate per call — a frozen `internalRef.current` snapshot would bind
  // the first render's methods, where the Tiptap editor is still null
  // (immediatelyRender: false), leaving every host-facing method a no-op.
  useImperativeHandle(
    ref,
    () => ({
      ...delegatedEditorMethods(internalRef),
      getHTML: () => internalRef.current?.getHTML() ?? '',
      // oxlint-disable-next-line typescript/no-unsafe-return -- getJSON is `any` in the public RichEditorRef contract
      getJSON: () => internalRef.current?.getJSON() ?? null,
      getMarkdown: () => internalRef.current?.getMarkdown() ?? '',
      setHTML: (html) => internalRef.current?.setHTML(html),
      setJSON: (json) => internalRef.current?.setJSON(json),
      setMarkdown: (markdown) => internalRef.current?.setMarkdown(markdown),
      focus: () => internalRef.current?.focus(),
    }),
    [internalRef],
  );
};

/** Frame chrome: the fullscreen overlay replaces radius, border and inset. */
const frameChrome = (fullscreen: boolean, hasError: boolean, knobProps: KnobProps) => {
  const radius = clampRadiusForLargeComponent(knobProps.borderRadius.borderRadius, 4);
  return {
    borderRadius: fullscreen ? 0 : radius,
    borderWidth: fullscreen ? 0 : knobProps.borderRadius.borderWidth,
    borderColor: hasError ? '$red10' : '$color6',
    backgroundColor: fullscreen ? '$background' : (knobProps.inputBackground ?? '$color2'),
  } as const;
};

interface ResizeGripProps {
  resizable: boolean;
  disabled: boolean;
  fullscreen: boolean;
  frameRef: RefObject<HTMLElement | null>;
  minHeight: number | undefined;
  maxHeight: number | undefined;
}

/** The drag handle: only while the frame is resizable, enabled and not fullscreen. */
const ResizeGrip = ({ resizable, disabled, fullscreen, frameRef, minHeight = 150, maxHeight }: ResizeGripProps) => {
  if (!resizable || disabled || fullscreen) {
    return null;
  }
  return (
    <ResizeHandle
      // SAFETY: the handle only mounts after the frame, so the ref is populated when it reads it.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
      containerRef={frameRef as RefObject<HTMLElement>}
      minHeight={minHeight}
      maxHeight={maxHeight}
    />
  );
};

const FULLSCREEN_INSET = { top: 0, left: 0, right: 0, bottom: 0, zIndex: 100_000 } as const;

/** Fullscreen pins the frame to the viewport; otherwise it sits in the flow. */
const framePosition = (fullscreen: boolean) =>
  fullscreen
    ? {
        // SAFETY: web-only file; 'fixed' is valid CSS but absent from React Native's position type.
        // oxlint-disable-next-line typescript/no-explicit-any, typescript/no-unsafe-assignment, typescript/no-unsafe-type-assertion -- see SAFETY above
        position: 'fixed' as any,
        ...FULLSCREEN_INSET,
      }
    : { position: 'relative' as const };

type EditorToolbarProps = Pick<
  ComponentProps<typeof FixedToolbar>,
  'state' | 'sections' | 'capabilities' | 'hasError' | 'fullscreen' | 'linkDialogOpen' | 'onLinkDialogOpenChange'
> & {
  show: boolean;
  editorRef: RefObject<RichEditorRef | null>;
  onFullscreenChange: (fullscreen: boolean) => void;
};

/** The fixed toolbar, wired to the shell's fullscreen toggle; absent when the editor is read-only or in source mode. */
const EditorToolbar = ({ show, onFullscreenChange, fullscreen, ...toolbarProps }: EditorToolbarProps) => {
  if (!show) {
    return null;
  }
  return (
    <FixedToolbar
      {...toolbarProps}
      fullscreen={fullscreen}
      onFullscreenToggle={() => {
        onFullscreenChange(!fullscreen);
      }}
    />
  );
};

/** The word/character status bar, when shown. */
const StatusSlot = ({ show, ...statusProps }: { show: boolean } & ComponentProps<typeof StatusBar>) =>
  show ? <StatusBar {...statusProps} /> : null;

interface RichEditorFrameProps {
  frameRef: RefObject<HTMLElement | null>;
  internalRef: RefObject<RichEditorRef | null>;
  hasError: boolean | undefined;
  disabled: boolean;
  fullscreen: boolean;
  knobProps: KnobProps;
  toolbar: EditorToolbarProps;
  editor: ComponentProps<typeof TiptapEditor>;
  status: ComponentProps<typeof StatusSlot>;
  resize: ResizeGripProps;
}

/** The bordered frame: toolbar, editor, status bar and resize grip, in that order. */
const RichEditorFrame = ({
  frameRef,
  internalRef,
  hasError,
  disabled,
  fullscreen,
  knobProps,
  toolbar,
  editor,
  status,
  resize,
}: RichEditorFrameProps) => (
  <EditorFrame
    // SAFETY: web-only file; the frame renders a DOM element, so TamaguiElement is HTMLElement here.
    // oxlint-disable-next-line typescript/no-explicit-any, typescript/no-unsafe-assignment, typescript/no-unsafe-type-assertion -- see SAFETY above
    ref={frameRef as any}
    hasError={hasError}
    {...frameChrome(fullscreen, hasError === true, knobProps)}
    disabled={disabled}
    {...framePosition(fullscreen)}>
    <EditorToolbar {...toolbar} />
    <TiptapEditor
      ref={internalRef}
      {...editor}
    />
    <StatusSlot {...status} />
    <ResizeGrip {...resize} />
  </EditorFrame>
);

/** Escape exits fullscreen and the page stops scrolling behind it. */
const useFullscreenBehavior = (
  fullscreen: boolean,
  frameRef: RefObject<HTMLElement | null>,
  onFullscreenChange: (fullscreen: boolean) => void,
): void => {
  useEscapeExitsFullscreen(fullscreen, () => {
    onFullscreenChange(false);
  });
  useFullscreenScrollLock(fullscreen, frameRef);
};

type RichEditorImplProps = RichEditorCombinedProps & { ref?: Ref<RichEditorRef> };

/**
 * Everything the frame needs, resolved once: the shell state (fullscreen,
 * editor state, mode), the knobs, and the prop bags for each frame child.
 */
const useRichEditorShell = ({
  ref,
  size,
  compact = false,
  showToolbar = true,
  showBubbleToolbar = false,
  resizable = true,
  showStatusBar = true,
  sections,
  capabilities = 'full',
  hasError,
  editable = true,
  onStateChange,
  fullscreen: fullscreenProp,
  defaultFullscreen = false,
  onFullscreenChange,
  inlineEditing: _inlineEditing,
  ...editorProps
}: RichEditorImplProps) => {
  const internalRef = useRef<RichEditorRef>(null);
  const frameRef = useRef<HTMLElement>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>('richtext');
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);

  const { editorState, fullscreen, handleStateChange, handleFullscreenChange } = useEditorShell({
    fullscreen: fullscreenProp,
    defaultFullscreen,
    onStateChange,
    onFullscreenChange,
  });
  const { knobProps } = useResolvedKnobs({ component: 'RichEditor', size, compact });
  const { bodyFontFamily, headingFontFamily } = useEditorFontFamilies(knobProps);

  useFullscreenBehavior(fullscreen, frameRef, handleFullscreenChange);
  const showToolbarNow = showToolbar && editable && editorMode === 'richtext';
  useLinkShortcut(frameRef, showToolbarNow, () => {
    setLinkDialogOpen(true);
  });
  useDelegatedRef(ref, internalRef);

  const disabled = !editable;
  return {
    context: {
      // SAFETY: knobs resolve sizeToken to a `$`-prefixed size key, which every font-size scale shares.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
      size: (knobProps.sizeToken ?? '$true') as FontSizeTokens,
      compact,
      disabled,
    },
    frame: {
      frameRef,
      internalRef,
      hasError,
      disabled,
      fullscreen,
      knobProps,
      toolbar: {
        show: showToolbarNow,
        editorRef: internalRef,
        state: editorState,
        sections,
        capabilities,
        hasError,
        fullscreen,
        onFullscreenChange: handleFullscreenChange,
        linkDialogOpen,
        onLinkDialogOpenChange: setLinkDialogOpen,
      },
      editor: {
        ...editorProps,
        capabilities,
        editable,
        onStateChange: handleStateChange,
        showBubbleToolbar,
        bodyFontFamily,
        headingFontFamily,
        editorMode,
        fullscreen,
      },
      status: { show: showStatusBar, state: editorState, mode: editorMode, onModeChange: setEditorMode },
      resize: {
        resizable,
        disabled,
        fullscreen,
        frameRef,
        minHeight: editorProps.minHeight,
        maxHeight: editorProps.maxHeight,
      },
    } satisfies RichEditorFrameProps,
  };
};

const RichEditorImpl = (props: RichEditorImplProps) => {
  const { context, frame } = useRichEditorShell(props);
  return (
    <RichEditorContext.Provider {...context}>
      <RichEditorFrame {...frame} />
    </RichEditorContext.Provider>
  );
};

RichEditorImpl.displayName = 'RichEditor';

// ===========================================================================
// Compound Component
// ===========================================================================

export const RichEditor = withStaticProperties(RichEditorImpl, {
  FixedToolbar,
  BubbleToolbar,
  Editor: TiptapEditor,
});
