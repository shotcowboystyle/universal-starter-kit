/**
 * Native toolbar button — avoids Tooltip (from @repo/ui)
 * and CaretDownIcon (from @phosphor-icons/react) which pull in web-only code.
 */

import { Button } from '@repo/forms';
import type { ReactNode } from 'react';
import type { SizeTokens } from 'tamagui';
import { Text, XStack } from 'tamagui';

import { RichEditorContext } from '../context';

// ===========================================================================
// Types
// ===========================================================================

export interface ToolbarButtonProps {
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  children: ReactNode;
  'aria-label': string;
  /** Marks the button as a toggle; reflects the pressed state to AT */
  'aria-pressed'?: boolean;
  tooltip?: string;
  size?: SizeTokens;
  compact?: boolean;
}

export interface ToolbarDropdownButtonProps {
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  children: ReactNode;
  'aria-label': string;
  size?: SizeTokens;
  compact?: boolean;
}

// ===========================================================================
// Shared chrome
// ===========================================================================

/** Props override the context; the context fills what the caller leaves out. */
interface ChromeOverrides {
  size?: SizeTokens;
  compact?: boolean;
  disabled?: boolean;
}

const useToolbarChrome = ({ size: sizeProp, compact: compactProp, disabled }: ChromeOverrides) => {
  const ctx = RichEditorContext.useStyledContext();
  return {
    // SAFETY: the context size is a FontSizeTokens key; Tamagui font and size scales share their keys.
    size: sizeProp ?? (ctx.size as SizeTokens),
    compact: compactProp ?? ctx.compact,
    isDisabled: disabled ?? ctx.disabled,
  };
};

// DG-ST-03: aria-disabled explain, mirroring ToolbarButton.tsx —
// focusable, state announced, press swallowed, chrome dimmed.
const disabledProps = (isDisabled: boolean, onPress: () => void) => ({
  'aria-disabled': isDisabled || undefined,
  onPress: isDisabled ? undefined : onPress,
  opacity: isDisabled ? 0.5 : 1,
});

const activeTheme = (active = false) => (active ? { theme: 'active' } : undefined);

// ===========================================================================
// ToolbarButton
// ===========================================================================

export const ToolbarButton = ({
  active,
  disabled,
  onPress,
  children,
  size: sizeProp,
  compact: compactProp,
  'aria-pressed': ariaPressed,
  ...props
}: ToolbarButtonProps) => {
  const { size, compact, isDisabled } = useToolbarChrome({ size: sizeProp, compact: compactProp, disabled });
  const pressed = ariaPressed ?? active;

  return (
    <Button
      chromeless
      size={size}
      compact={compact}
      {...disabledProps(isDisabled, onPress)}
      paddingHorizontal="$2"
      {...(pressed === undefined ? undefined : { 'aria-pressed': pressed })}
      {...activeTheme(active)}
      {...props}>
      {children}
    </Button>
  );
};

// ===========================================================================
// ToolbarDropdownButton
// ===========================================================================

export const ToolbarDropdownButton = ({
  active,
  disabled,
  onPress,
  children,
  size: sizeProp,
  compact: compactProp,
  ...props
}: ToolbarDropdownButtonProps) => {
  const { size, compact, isDisabled } = useToolbarChrome({ size: sizeProp, compact: compactProp, disabled });

  return (
    <Button
      chromeless
      size={size}
      compact={compact}
      {...disabledProps(isDisabled, onPress)}
      {...activeTheme(active)}
      {...props}>
      <XStack
        alignItems="center"
        gap="$1">
        {children}
        <Text fontSize={10}>▼</Text>
      </XStack>
    </Button>
  );
};
