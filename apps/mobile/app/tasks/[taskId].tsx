import { Text, View, useTheme } from '@tamagui/core';
import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';

import { FullScreenSpinner } from '@/components/full-screen-spinner';
import { renderHeaderRight } from '@/components/header-buttons';
import { TaskForm } from '@/components/task-form';
import { useConfirmDeleteTask } from '@/hooks/use-confirm-delete-task';
import { useTaskFormState } from '@/hooks/use-task-form-state';
import { useTask, useUpdateTask, useDeleteTask } from '@/hooks/use-tasks';
import { useUsers } from '@/hooks/use-users';
import { translateOr } from '@/lib/confirm-delete';
import { taskFormValues } from '@/lib/task-form-values';

const TaskDetailScreen = () => {
  const { taskId } = useLocalSearchParams<{ taskId: string }>();
  const { t } = useTranslation();
  const theme = useTheme();
  const confirmDeleteTask = useConfirmDeleteTask();
  const router = useRouter();

  const { data: task, isLoading } = useTask(taskId);
  const updateTaskMutation = useUpdateTask();
  const deleteTaskMutation = useDeleteTask();
  const { data: users = [] } = useUsers();

  const form = useTaskFormState();
  const {
    title,
    setTitle,
    description,
    setDescription,
    status,
    setStatus,
    assigneeId,
    setAssigneeId,
    dueDate,
    setDueDate,
  } = form;

  useEffect(() => {
    if (task != null) {
      const values = taskFormValues(task);
      // oxlint-disable-next-line react/set-state-in-effect -- seeds editable form state from fetched task
      setTitle(values.title);
      setDescription(values.description);
      setStatus(values.status);
      setAssigneeId(values.assigneeId);
      setDueDate(values.dueDate);
    }
  }, [task]);

  const handleSave = () => {
    if (taskId === undefined || taskId === '') {
      return;
    }

    void notificationAsync(NotificationFeedbackType.Success);
    updateTaskMutation.mutate(
      {
        id: taskId,
        title,
        description,
        status,
        assigneeId,
        dueDate,
      },
      {
        onSuccess: () => {
          router.back();
        },
      },
    );
  };

  const handleDelete = () => {
    if (taskId === undefined || taskId === '') {
      return;
    }

    confirmDeleteTask(task?.title, () => {
      deleteTaskMutation.mutate(taskId, {
        onSuccess: () => {
          router.back();
        },
      });
    });
  };

  if (isLoading) {
    return <FullScreenSpinner />;
  }

  if (task == null) {
    return (
      <View
        flex={1}
        alignItems="center"
        justifyContent="center"
        backgroundColor="$background">
        <Text color="$color">Task not found</Text>
      </View>
    );
  }

  return (
    <TaskForm
      form={form}
      users={users}
      footer={
        <Pressable
          onPress={handleDelete}
          style={{
            marginTop: 16,
            alignItems: 'center',
            borderRadius: 8,
            backgroundColor: theme.destructiveAlpha10.val,
            padding: 16,
          }}>
          <Text
            fontWeight="600"
            color="$destructive">
            {translateOr(t, 'kanban.task.delete', 'Delete Task')}
          </Text>
        </Pressable>
      }>
      <Stack.Screen
        options={{
          title: translateOr(t, 'kanban.task.editTaskTitle', 'Edit Task'),
          headerBackButtonDisplayMode: 'minimal',
          headerRight: () =>
            renderHeaderRight(translateOr(t, 'common.save', 'Save'), updateTaskMutation.isPending, handleSave),
        }}
      />
    </TaskForm>
  );
};

export default TaskDetailScreen;
