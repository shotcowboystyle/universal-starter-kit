import { Text, useTheme } from '@tamagui/core';
import { Image } from 'expo-image';
import { Pressable } from 'react-native';

interface SelectRowProps {
  value: string;
  /** SF Symbol shown at the trailing edge. */
  icon: `sf:${string}`;
  iconSize: number;
  onPress: () => void;
}

/** A bordered row showing the current value; tapping it opens the picker for that value. */
export const SelectRow = ({ value, icon, iconSize, onPress }: SelectRowProps) => {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.borderColor.val,
        backgroundColor: theme.card.val,
        padding: 12,
      }}>
      <Text color="$color">{value}</Text>
      <Image
        source={icon}
        style={{ width: iconSize, height: iconSize }}
        tintColor="gray"
      />
    </Pressable>
  );
};
