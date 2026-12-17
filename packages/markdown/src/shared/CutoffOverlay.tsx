import { LinearGradient } from '@tamagui/linear-gradient';
import { Button, XStack } from 'tamagui';

const zIndex = { localTop: 100 };

interface CutoffOverlayProps {
  colors: [string, string];
  height: number;
  onShowMore: () => void;
}

/** Fade-out gradient plus a "Show more" button pinned to the bottom of a cut-off container. */
export const CutoffOverlay = ({ colors, height, onShowMore }: CutoffOverlayProps) => (
  <>
    <LinearGradient
      position="absolute"
      bottom={0}
      left={0}
      right={0}
      height={height}
      colors={colors}
      pointerEvents="none"
      zIndex={zIndex.localTop}
    />
    <XStack
      position="absolute"
      bottom="$4"
      left={0}
      right={0}
      justifyContent="center"
      zIndex={zIndex.localTop + 1}>
      <Button onPress={onShowMore}>Show more</Button>
    </XStack>
  </>
);
