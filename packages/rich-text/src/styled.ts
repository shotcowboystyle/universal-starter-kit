/**
 * Shared styled components for the rich text editor
 */

import { menuRowFrame } from '@repo/theme';
import { Separator, View, XStack, styled } from 'tamagui';
import type { SizeTokens } from 'tamagui';

import { RichEditorContext } from './context';

// ===========================================================================
// EditorFrame
// ===========================================================================

export const EditorFrame = styled(View, {
  name: 'EditorFrame',
  context: RichEditorContext,
  borderWidth: 1,
  borderColor: 'color7',
  backgroundColor: 'color2',
  overflow: 'hidden',
  variants: {
    hasError: {
      true: {
        borderColor: 'red10',
      },
    },
    size: styled.dynamic<SizeTokens>(() => null),
    compact: {
      true: {},
      false: {},
    },
    disabled: {
      true: {
        opacity: 0.5,
        pointerEvents: 'none',
      },
    },
  } as const,
});

// ===========================================================================
// ToolbarFrame
// ===========================================================================

export const ToolbarFrame = styled(XStack, {
  name: 'ToolbarFrame',
  context: RichEditorContext,
  backgroundColor: 'color3',
  borderBottomWidth: 1,
  borderBottomColor: 'color6',
  paddingVertical: '1',
  position: 'relative',
  variants: {
    hasError: {
      true: {
        borderBottomColor: 'red10',
      },
    },
    size: styled.dynamic<SizeTokens>(() => null),
    compact: {
      true: {},
      false: {},
    },
    disabled: {
      true: {},
      false: {},
    },
  } as const,
});

// ===========================================================================
// ToolbarGroupFrame
// ===========================================================================

export const ToolbarGroupFrame = styled(XStack, {
  name: 'ToolbarGroupFrame',
  context: RichEditorContext,
  alignItems: 'center',
  gap: 2,

  variants: {
    size: styled.dynamic<SizeTokens>(() => null),
    compact: {
      true: {},
      false: {},
    },
    disabled: {
      true: {},
      false: {},
    },
  } as const,
});

// ===========================================================================
// ToolbarSeparatorFrame
// ===========================================================================

export const ToolbarSeparatorFrame = styled(Separator, {
  name: 'ToolbarSeparatorFrame',
  context: RichEditorContext,
  vertical: true,
  backgroundColor: 'color6',
  width: 1,
  height: 16,
  marginHorizontal: '2',
  variants: {
    size: styled.dynamic<SizeTokens>(() => null),
    compact: {
      true: {},
      false: {},
    },
    disabled: {
      true: {},
      false: {},
    },
  } as const,
});

// ===========================================================================
// DropdownMenuItemFrame
// ===========================================================================

export const DropdownMenuItemFrame = styled(XStack, {
  name: 'DropdownMenuItemFrame',
  context: RichEditorContext,
  // SP-EDGE geometry comes from the shared LC-16 `menuRowFrame` recipe
  // (theme): full-width row, own horizontal padding, flat corners, no focus
  // outline — the same frame DropdownMenu items, Select options, and
  // MentionInput suggestions use. Menu-only concerns stay local: cursor,
  // gap, vertical padding, and the color ramp.
  ...menuRowFrame,
  paddingVertical: '2',
  gap: '2',
  cursor: 'pointer',
  // Focus highlight doubles as the focus indicator (full-width row);
  // menuRowFrame suppresses the outline by design.
  // Restates menuRowFrame's transparent rest: this key replaces the spread one.
  backgroundColor: 'transparent hover:color4 press:color5 focus-visible:color4',
  outlineStyle: 'focus-visible:none',
  // Pressable rows must expose a real control role — without it screen
  // readers (and role-based queries) see an unnamed generic div.
  role: 'button',
  variants: {
    active: {
      true: {
        // A variant fill replaces the base clauses in v3; restate press.
        backgroundColor: 'color4 press:color5',
      },
    },
    size: styled.dynamic<SizeTokens>(() => null),
    compact: {
      true: {},
      false: {},
    },
    disabled: {
      true: {},
      false: {},
    },
  } as const,
});
