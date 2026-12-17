import type { useTheme } from '@tamagui/core';

/** Shared look of the form text inputs. */
export const textInputStyle = (theme: ReturnType<typeof useTheme>) =>
  ({
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.borderColor.val,
    backgroundColor: theme.input.val,
    padding: 12,
    color: theme.color.val,
    fontSize: 16,
  }) as const;
