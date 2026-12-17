import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View as RNView } from 'react-native';
import { useTheme } from 'tamagui';

import { hexToRgb } from '../fields/ColorPicker/color';

const FUNCTIONAL_COLOR = /^(?<model>rgb|hsl)a?\((?<args>[^)]+)\)$/iu;

/** The fully transparent variant of `color`, so a gradient can fade from it without a gray band. */
const toTransparent = (color: string): string => {
  const groups = FUNCTIONAL_COLOR.exec(color)?.groups;
  if (groups) {
    const [first, second, third] = groups.args.split(',').map((part) => part.trim());
    return `${groups.model.toLowerCase()}a(${first}, ${second}, ${third}, 0)`;
  }
  const rgb = color.startsWith('#') ? hexToRgb(color) : null;
  return rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)` : 'transparent';
};

const styles = StyleSheet.create({
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 2,
  },
});

/**
 * Cylinder fade toward the edges. Overlay (not row opacity) so inactive
 * numerals stay on the $color11 ramp (Wheel contrast contract).
 */
export const WheelEdgeFade = ({ height }: { height: number }) => {
  const theme = useTheme();
  const background = String(theme.background?.val ?? '#ffffff');
  const transparent = toTransparent(background);
  if (height <= 0) {
    return null;
  }
  return (
    <>
      <RNView
        pointerEvents="none"
        style={[styles.band, { top: 0, height }]}>
        <LinearGradient
          colors={[background, transparent]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </RNView>
      <RNView
        pointerEvents="none"
        style={[styles.band, { bottom: 0, height }]}>
        <LinearGradient
          colors={[transparent, background]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </RNView>
    </>
  );
};
