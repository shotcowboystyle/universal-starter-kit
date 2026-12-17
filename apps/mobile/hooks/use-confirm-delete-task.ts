import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';

/** Returns a function that asks for confirmation before running `onConfirm` to delete a task. */
export const useConfirmDeleteTask = () => {
  const { t } = useTranslation();

  return useCallback(
    (taskTitle: string | undefined, onConfirm: () => void) => {
      Alert.alert(
        t('kanban.task.confirmDeleteTitle', { title: taskTitle }) || 'Delete Task',
        t('kanban.task.confirmDeleteDescription', { title: taskTitle }) || 'Are you sure you want to delete this task?',
        [
          { text: t('common.cancel') || 'Cancel', style: 'cancel' },
          {
            text: t('common.delete') || 'Delete',
            style: 'destructive',
            onPress: () => {
              void notificationAsync(NotificationFeedbackType.Success);
              onConfirm();
            },
          },
        ],
      );
    },
    [t],
  );
};
