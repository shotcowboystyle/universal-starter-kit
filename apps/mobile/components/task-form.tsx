import { TaskStatus } from '@repo/store';
import type { User } from '@repo/store';
import { Text, View, useTheme } from '@tamagui/core';
import { selectionAsync } from 'expo-haptics';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Pressable, ScrollView, TextInput } from 'react-native';
import type { ScrollViewProps } from 'react-native';

import { AssigneeModal } from '@/components/assignee-modal';
import { DueDateField } from '@/components/due-date-field';
import { FormField } from '@/components/form-field';
import { SelectRow } from '@/components/select-row';
import { KEYBOARD_AVOIDING_BEHAVIOR } from '@/constants/keyboard';
import type { TaskFormState } from '@/hooks/use-task-form-state';
import { translateOr } from '@/lib/confirm-delete';
import { textInputStyle } from '@/lib/input-style';
import { assigneeDisplayName } from '@/lib/task-form-values';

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

interface StatusOptionProps {
  label: string;
  selected: boolean;
  onPress: () => void;
}

const StatusOption = ({ label, selected, onPress }: StatusOptionProps) => {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        flex: 1,
        alignItems: 'center',
        borderRadius: 8,
        borderWidth: 1,
        padding: 12,
        borderColor: selected ? theme.primary.val : theme.borderColor.val,
        backgroundColor: selected ? theme.primary.val : theme.card.val,
      }}>
      <Text
        fontWeight="500"
        color={`${selected ? "primaryForeground" : "color"}`}>
        {label}
      </Text>
    </Pressable>
  );
};

const StatusPicker = ({ status, onChange }: { status: TaskStatus; onChange: (status: TaskStatus) => void }) => {
  const { t } = useTranslation();
  return (
    <FormField label={translateOr(t, 'kanban.task.statusLabel', 'Status')}>
      <View
        flexDirection="row"
        gap={8}>
        {STATUS_OPTIONS.map((s) => (
          <StatusOption
            key={s}
            label={translateOr(t, `kanban.task.${STATUS_LABEL_KEYS[s]}`, s.replace('_', ' '))}
            selected={status === s}
            onPress={() => {
              void selectionAsync();
              onChange(s);
            }}
          />
        ))}
      </View>
    </FormField>
  );
};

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

  return (
    <KeyboardAvoidingView
      behavior={KEYBOARD_AVOIDING_BEHAVIOR}
      style={{ flex: 1 }}>
      {children}

      <ScrollView
        style={{ flex: 1, backgroundColor: theme.background.val }}
        contentContainerStyle={{ padding: 16, gap: 24 }}
        {...scrollViewProps}>
        <FormField label={translateOr(t, 'kanban.task.titleLabel', 'Title')}>
          <TextInput
            style={textInputStyle(theme)}
            value={title}
            onChangeText={setTitle}
            placeholder={translateOr(t, 'kanban.task.titlePlaceholder', 'Task title')}
            placeholderTextColor={theme.mutedForeground.val}
          />
        </FormField>

        <StatusPicker
          status={status}
          onChange={setStatus}
        />

        <FormField label={translateOr(t, 'kanban.task.assignToLabel', 'Assignee')}>
          <SelectRow
            value={assigneeDisplayName(users, assigneeId)}
            icon="sf:chevron.down"
            iconSize={12}
            onPress={() => {
              setShowAssigneeModal(true);
            }}
          />
        </FormField>

        <DueDateField
          dueDate={dueDate}
          onChange={setDueDate}
        />

        <FormField label={translateOr(t, 'kanban.task.descriptionLabel', 'Description')}>
          <TextInput
            style={{ ...textInputStyle(theme), minHeight: 100, textAlignVertical: 'top' }}
            value={description}
            onChangeText={setDescription}
            placeholder={translateOr(t, 'kanban.task.descriptionPlaceholder', 'Add description...')}
            placeholderTextColor={theme.mutedForeground.val}
            multiline
          />
        </FormField>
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
