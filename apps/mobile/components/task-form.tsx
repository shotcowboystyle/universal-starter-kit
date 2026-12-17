import { TaskStatus } from '@repo/store';
import type { User } from '@repo/store';
import { Text, View, useTheme } from '@tamagui/core';
import { selectionAsync } from 'expo-haptics';
import { Image } from 'expo-image';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput } from 'react-native';
import type { ScrollViewProps } from 'react-native';

import { AssigneeModal } from '@/components/assignee-modal';
import { DueDateField } from '@/components/due-date-field';
import type { TaskFormState } from '@/hooks/use-task-form-state';

const SPACE_BETWEEN = 'space-between';

const STATUS_OPTIONS = [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.DONE] as const;

const STATUS_LABEL_KEYS = {
  [TaskStatus.TODO]: 'statusTodo',
  [TaskStatus.IN_PROGRESS]: 'statusInProgress',
  [TaskStatus.DONE]: 'statusDone',
} as const satisfies Record<TaskStatus, string>;

interface TaskFormProps {
  form: TaskFormState;
  users: User[];
  /** Rendered before the scroll view (the screen's `Stack.Screen`). */
  children?: ReactNode;
  /** Rendered after the last field, inside the scroll view. */
  footer?: ReactNode;
  scrollViewProps?: ScrollViewProps;
}

/** Shared create/edit form for tasks: title, status, assignee, due date and description. */
export const TaskForm = ({ form, users, children, footer, scrollViewProps }: TaskFormProps) => {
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
  const { t } = useTranslation();
  const theme = useTheme();
  const [showAssigneeModal, setShowAssigneeModal] = useState(false);

  const assigneeUserName = users.find((u) => u._id === assigneeId)?.name;
  const assigneeName = assigneeUserName !== undefined && assigneeUserName !== '' ? assigneeUserName : 'Unassigned';

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1 }}>
      {children}

      <ScrollView
        style={{ flex: 1, backgroundColor: theme.background.val }}
        contentContainerStyle={{ padding: 16, gap: 24 }}
        {...scrollViewProps}>
        {/* Title */}
        <View gap={8}>
          <Text
            fontSize={14}
            fontWeight="500"
            color="$mutedForeground">
            {t('kanban.task.titleLabel') || 'Title'}
          </Text>
          <TextInput
            style={{
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.borderColor.val,
              backgroundColor: theme.input.val,
              padding: 12,
              color: theme.color.val,
              fontSize: 16,
            }}
            value={title}
            onChangeText={setTitle}
            placeholder={t('kanban.task.titlePlaceholder') || 'Task title'}
            placeholderTextColor={theme.mutedForeground.val}
          />
        </View>

        {/* Status */}
        <View gap={8}>
          <Text
            fontSize={14}
            fontWeight="500"
            color="$mutedForeground">
            {t('kanban.task.statusLabel') || 'Status'}
          </Text>
          <View
            flexDirection="row"
            gap={8}>
            {STATUS_OPTIONS.map((s) => (
              <Pressable
                key={s}
                onPress={() => {
                  void selectionAsync();
                  setStatus(s);
                }}
                style={{
                  flex: 1,
                  alignItems: 'center',
                  borderRadius: 8,
                  borderWidth: 1,
                  padding: 12,
                  borderColor: status === s ? theme.primary.val : theme.borderColor.val,
                  backgroundColor: status === s ? theme.primary.val : theme.card.val,
                }}>
                <Text
                  fontWeight="500"
                  color={status === s ? '$primaryForeground' : '$color'}>
                  {t(`kanban.task.${STATUS_LABEL_KEYS[s]}`) || s.replace('_', ' ')}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Assignee */}
        <View gap={8}>
          <Text
            fontSize={14}
            fontWeight="500"
            color="$mutedForeground">
            {t('kanban.task.assignToLabel') || 'Assignee'}
          </Text>
          <Pressable
            onPress={() => {
              setShowAssigneeModal(true);
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: SPACE_BETWEEN,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.borderColor.val,
              backgroundColor: theme.card.val,
              padding: 12,
            }}>
            <Text color="$color">{assigneeName}</Text>
            <Image
              source="sf:chevron.down"
              style={{ width: 12, height: 12 }}
              tintColor="gray"
            />
          </Pressable>
        </View>

        <DueDateField
          dueDate={dueDate}
          onChange={setDueDate}
        />

        {/* Description */}
        <View gap={8}>
          <Text
            fontSize={14}
            fontWeight="500"
            color="$mutedForeground">
            {t('kanban.task.descriptionLabel') || 'Description'}
          </Text>
          <TextInput
            style={{
              minHeight: 100,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.borderColor.val,
              backgroundColor: theme.input.val,
              padding: 12,
              color: theme.color.val,
              fontSize: 16,
              textAlignVertical: 'top',
            }}
            value={description}
            onChangeText={setDescription}
            placeholder={t('kanban.task.descriptionPlaceholder') || 'Add description...'}
            placeholderTextColor={theme.mutedForeground.val}
            multiline
          />
        </View>
        {footer}
      </ScrollView>

      <AssigneeModal
        visible={showAssigneeModal}
        users={users}
        assigneeId={assigneeId}
        onSelect={(id) => {
          setAssigneeId(id);
          setShowAssigneeModal(false);
        }}
        onClose={() => {
          setShowAssigneeModal(false);
        }}
      />
    </KeyboardAvoidingView>
  );
};
