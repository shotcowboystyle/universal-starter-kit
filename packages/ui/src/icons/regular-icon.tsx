import { Rect, Svg } from '@tamagui/react-native-svg';
import { memo } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { themed } from './themed';

type RegularIconProps = Omit<ComponentProps<typeof Svg>, 'color'> & {
  color?: string;
  size?: number | string;
};

/**
 * A themed 256-unit "regular" icon: the shared Svg frame and background rect,
 * with `glyph` supplying the stroked shape in the resolved color.
 */
export const createRegularIcon = (displayName: string, glyph: (color: string) => ReactNode) => {
  const Icon = ({ color = 'currentColor', size = 24, ...otherProps }: RegularIconProps) => (
    <Svg
      viewBox="0 0 256 256"
      {...otherProps}
      height={size}
      width={size}>
      <Rect
        width="256"
        height="256"
        fill="none"
      />
      {glyph(color)}
    </Svg>
  );
  Icon.displayName = displayName;
  const Regular = memo(themed(Icon));
  Regular.displayName = displayName;
  return Regular;
};
