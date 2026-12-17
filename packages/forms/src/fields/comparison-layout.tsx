import type { ReactNode } from 'react';
import { Paragraph, XStack, YStack } from 'tamagui';

const ComparisonColumn = ({ title, width, children }: { title: string; width: number; children: ReactNode }) => (
  <YStack
    gap="$3"
    width={width}>
    <Paragraph
      size="$2"
      color="$placeholderColor">
      {title}
    </Paragraph>
    {children}
  </YStack>
);

/** Side-by-side of the house control and the raw Tamagui control it wraps. */
export const ComparisonLayout = ({
  customTitle,
  custom,
  foreignTitle,
  foreign,
  columnWidth = 250,
}: {
  customTitle: string;
  custom: ReactNode;
  foreignTitle: string;
  foreign: ReactNode;
  columnWidth?: number;
}) => (
  <XStack
    gap="$6"
    alignItems="flex-start"
    padding="$4">
    <ComparisonColumn
      title={customTitle}
      width={columnWidth}>
      {custom}
    </ComparisonColumn>
    <ComparisonColumn
      title={foreignTitle}
      width={columnWidth}>
      {foreign}
    </ComparisonColumn>
  </XStack>
);
