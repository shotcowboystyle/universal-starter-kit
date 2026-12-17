import { Line } from '@tamagui/react-native-svg';

import { createRegularIcon } from './regular-icon';

export const MinusRegular = createRegularIcon('MinusRegular', (color) => (
  <Line
    x1="40"
    y1="128"
    x2="216"
    y2="128"
    fill="none"
    stroke={color}
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="16"
  />
));
