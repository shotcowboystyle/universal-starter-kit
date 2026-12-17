import { Alert } from 'react-native';

/** i18n lookup that keeps a readable fallback when a translation is empty. */
type Translate = (key: string, options?: Record<string, unknown>) => string;

export const translateOr = (t: Translate, key: string, fallback: string, options?: Record<string, unknown>) =>
  t(key, options) || fallback;

interface ConfirmDeleteTexts {
  title: string;
  message: string;
  cancelLabel: string;
  deleteLabel: string;
}

/** Native confirm dialog: Cancel, or a destructive Delete that runs `onConfirm`. */
export const confirmDelete = ({ title, message, cancelLabel, deleteLabel }: ConfirmDeleteTexts, onConfirm: () => void) => {
  Alert.alert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    { text: deleteLabel, style: 'destructive', onPress: onConfirm },
  ]);
};
