import { useResolvedKnobs } from '@repo/theme';
import { YStack, createStyledHOC, styled } from 'tamagui';

const PreFrame = styled(YStack, {
  displayName: 'Pre',
  overflow: 'visible',
  flex: 1,
  flexBasis: 'auto',
  padding: '4',
  borderRadius: '4',
  backgroundColor: 'background',
  render: 'pre',
});

export const Pre = createStyledHOC(PreFrame, (props, ref) => {
  const { knobProps } = useResolvedKnobs();
  return (
    <PreFrame
      ref={ref}
      {...knobProps.borderRadius}
      {...knobProps.panelPadding}
      {...props}
    />
  );
});
