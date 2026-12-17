import type React from 'react';
import { Card, Text, YStack } from 'tamagui';

interface GreenInfoCardProps {
  heading: string;
  children: React.ReactNode;
}

/** Green callout card (heading plus detail lines) used by the export / view-options stories. */
export const GreenInfoCard = ({ heading, children }: GreenInfoCardProps) => (
  <Card
    padding="$3"
    borderRadius="$4"
    backgroundColor="$green2">
    <YStack gap="$2">
      <Text
        fontSize="$3"
        fontWeight="500"
        color="$green11">
        {heading}
      </Text>
      {children}
    </YStack>
  </Card>
);

/** One detail line inside a GreenInfoCard. */
export const GreenInfoLine = ({ children }: { children: React.ReactNode }) => (
  <Text
    fontSize="$2"
    color="$green11">
    {children}
  </Text>
);
