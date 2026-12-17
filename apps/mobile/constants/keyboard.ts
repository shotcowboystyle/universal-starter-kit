import { Platform } from 'react-native';

/** `behavior` for KeyboardAvoidingView: iOS pads, Android shrinks the view. */
export const KEYBOARD_AVOIDING_BEHAVIOR = Platform.OS === 'ios' ? 'padding' : 'height';
