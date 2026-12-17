import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { confirmDelete, translateOr } from '@/lib/confirm-delete';

/** Returns a function that asks for confirmation before running `onConfirm` to delete a task. */
export const useConfirmDeleteTask = () => {
  const { t } = useTranslation();

  return useCallback(
    (taskTitle: string | undefined, onConfirm: () => void) => {
      confirmDelete(
        {
          title: translateOr(t, 'kanban.task.confirmDeleteTitle', 'Delete Task', { title: taskTitle }),
          message: translateOr(
            t,
            'kanban.task.confirmDeleteDescription',
            'Are you sure you want to delete this task?',
            { title: taskTitle },
          ),
          cancelLabel: translateOr(t, 'common.cancel', 'Cancel'),
          deleteLabel: translateOr(t, 'common.delete', 'Delete'),
        },
        () => {
          void notificationAsync(NotificationFeedbackType.Success);
          onConfirm();
        },
      );
    },
    [t],
  );
};
