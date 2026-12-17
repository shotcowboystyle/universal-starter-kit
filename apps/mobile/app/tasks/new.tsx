import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';

import { renderHeaderLeft, renderHeaderRight } from '@/components/header-buttons';
import { TaskForm } from '@/components/task-form';
import { useTaskFormState } from '@/hooks/use-task-form-state';
import { useCreateTask } from '@/hooks/use-tasks';
import { useUsers } from '@/hooks/use-users';

const NewTaskScreen = () => {
  const { projectId, boardId } = useLocalSearchParams<{ projectId: string; boardId: string }>();
  const { t } = useTranslation();
  const router = useRouter();

  const createTaskMutation = useCreateTask();
  const { data: users = [] } = useUsers();

  const form = useTaskFormState();
  const { title, description, status, assigneeId, dueDate } = form;

  const handleCreate = () => {
    if (!title) {
      Alert.alert('Error', 'Title is required');
      return;
    }

    void notificationAsync(NotificationFeedbackType.Success);
    createTaskMutation.mutate(
      {
        title,
        description,
        status,
        assignee: assigneeId ?? undefined,
        dueDate: dueDate ?? undefined,
        project: projectId,
        board: boardId,
      },
      {
        onSuccess: () => {
          router.back();
        },
      },
    );
  };

  return (
    <TaskForm
      form={form}
      users={users}
      scrollViewProps={{ contentInsetAdjustmentBehavior: 'automatic', keyboardShouldPersistTaps: 'handled' }}>
      <Stack.Screen
        options={{
          title: t('kanban.task.addNewTaskTitle') || 'New Task',
          presentation: 'formSheet',
          headerLeft: () =>
            renderHeaderLeft(t('common.cancel') || 'Cancel', () => {
              router.back();
            }),
          headerRight: () =>
            renderHeaderRight(t('common.create') || 'Create', createTaskMutation.isPending, handleCreate),
        }}
      />
    </TaskForm>
  );
};

export default NewTaskScreen;
