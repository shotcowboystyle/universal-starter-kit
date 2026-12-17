import { Polyline } from '@tamagui/react-native-svg';

import { createRegularIcon } from './regular-icon';

export const CheckRegular = createRegularIcon('CheckRegular', (color) => (
  <Polyline
    points="216 72 104 184 48 128"
    fill="none"
    stroke={color}
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="16"
  />
));
