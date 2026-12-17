import { useTheme } from '@tamagui/core';
import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState, useEffect } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Alert, TextInput, ScrollView } from 'react-native';

import { FormField } from '@/components/form-field';
import { FullScreenSpinner } from '@/components/full-screen-spinner';
import { renderHeaderLeft, renderHeaderRight } from '@/components/header-buttons';
import { KEYBOARD_AVOIDING_BEHAVIOR } from '@/constants/keyboard';
import { useCreateProject, useUpdateProject, useProjects } from '@/hooks/use-projects';
import { translateOr } from '@/lib/confirm-delete';
import { textInputStyle } from '@/lib/input-style';
import { emptyToNull, isNonEmpty } from '@/lib/text';
import { useAuthStore } from '@/stores/auth';

const projectFormLabels = (t: TFunction, isEditMode: boolean) =>
  isEditMode
    ? {
        title: translateOr(t, 'kanban.project.editProjectTitle', 'Edit Project'),
        submit: translateOr(t, 'common.save', 'Save'),
      }
    : {
        title: translateOr(t, 'kanban.project.addNewProjectTitle', 'New Project'),
        submit: translateOr(t, 'common.create', 'Create'),
      };

const ProjectFormScreen = () => {
  const { boardId, projectId } = useLocalSearchParams<{ boardId: string; projectId?: string }>();
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { session } = useAuthStore();

  const { data: projects = [], isLoading: isLoadingProjects } = useProjects(boardId);
  const createProjectMutation = useCreateProject();
  const updateProjectMutation = useUpdateProject();

  const isEditMode = isNonEmpty(projectId);
  // No project has an empty id, so this finds nothing outside edit mode
  const project = projects.find((p) => p._id === projectId);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (project != null) {
      // oxlint-disable-next-line react/set-state-in-effect -- seeds editable form state from fetched project
      setTitle(project.title);
      setDescription(project.description ?? '');
    }
  }, [project]);

  const mutationCallbacks = {
    onSuccess: () => {
      router.back();
    },
    onError: (error: Error) => {
      Alert.alert(translateOr(t, 'common.error', 'Error'), error.message);
    },
  };

  const saveProject = () => {
    const fields = { title, description: emptyToNull(description) };
    if (isEditMode) {
      updateProjectMutation.mutate({ id: projectId, ...fields }, mutationCallbacks);
    } else if (boardId) {
      createProjectMutation.mutate({ ...fields, boardId, owner: session?.user._id }, mutationCallbacks);
    }
  };

  const handleSave = () => {
    if (!title.trim()) {
      Alert.alert('Error', 'Title is required');
      return;
    }

    void notificationAsync(NotificationFeedbackType.Success);
    saveProject();
  };

  if (isEditMode && isLoadingProjects) {
    return <FullScreenSpinner />;
  }

  const isPending = [createProjectMutation, updateProjectMutation].some((mutation) => mutation.isPending);
  const labels = projectFormLabels(t, isEditMode);

  return (
    <KeyboardAvoidingView
      behavior={KEYBOARD_AVOIDING_BEHAVIOR}
      style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: labels.title,
          presentation: 'formSheet',
          headerLeft: () =>
            renderHeaderLeft(translateOr(t, 'common.cancel', 'Cancel'), () => {
              router.back();
            }),
          headerRight: () => renderHeaderRight(labels.submit, isPending, handleSave),
        }}
      />

      <ScrollView
        style={{ flex: 1, backgroundColor: theme.background.val }}
        contentContainerStyle={{ padding: 16, gap: 24 }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled">
        <FormField label={translateOr(t, 'kanban.project.titleLabel', 'Title')}>
          <TextInput
            style={textInputStyle(theme)}
            value={title}
            onChangeText={setTitle}
            placeholder={translateOr(t, 'kanban.project.titlePlaceholder', 'Project title')}
            placeholderTextColor={theme.mutedForeground.val}
          />
        </FormField>

        <FormField label={translateOr(t, 'kanban.project.descriptionLabel', 'Description')}>
          <TextInput
            style={{ ...textInputStyle(theme), minHeight: 100, textAlignVertical: 'top' }}
            value={description}
            onChangeText={setDescription}
            placeholder={translateOr(t, 'kanban.project.descriptionPlaceholder', 'Add description...')}
            placeholderTextColor={theme.mutedForeground.val}
            multiline
          />
        </FormField>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default ProjectFormScreen;
