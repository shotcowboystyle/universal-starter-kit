import { Text, View, useTheme } from '@tamagui/core';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Alert, KeyboardAvoidingView, ActivityIndicator, Pressable, TextInput, ScrollView } from 'react-native';

import { KEYBOARD_AVOIDING_BEHAVIOR } from '@/constants/keyboard';
import { useCreateBoard, useUpdateBoard, useBoard } from '@/hooks/use-boards';
import { textInputStyle } from '@/lib/input-style';
import { isNonEmpty } from '@/lib/text';
import { useAuthStore } from '@/stores/auth';

const renderHeaderLeft = (label: string, onCancel: () => void) => (
  <Pressable onPress={onCancel}>
    <Text
      fontSize={17}
      color="primary">
      {label}
    </Text>
  </Pressable>
);

const renderHeaderRight = (label: string, isPending: boolean, canSubmit: boolean, onSubmit: () => void) => (
  <Pressable
    onPress={onSubmit}
    disabled={isPending || !canSubmit}>
    {isPending ? (
      <ActivityIndicator />
    ) : (
      <Text
          fontSize={17}
          fontWeight="600"
          color={`${canSubmit ? "primary" : "mutedForeground"}`}>
        {label}
      </Text>
    )}
  </Pressable>
);

const formLabels = (t: TFunction, isEdit: boolean) =>
  isEdit
    ? { title: t('kanban.actions.editBoardTitle'), submit: t('kanban.actions.save') }
    : { title: t('kanban.actions.newBoardTitle'), submit: t('kanban.actions.create') };

interface BoardFormFieldsProps {
  title: string;
  description: string;
  onTitleChange: (title: string) => void;
  onDescriptionChange: (description: string) => void;
}

const BoardFormFields = ({ title, description, onTitleChange, onDescriptionChange }: BoardFormFieldsProps) => {
  const { t } = useTranslation();
  const theme = useTheme();
  const inputStyle = { ...textInputStyle(theme), borderColor: theme.input.val, borderCurve: 'continuous' } as const;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 16, gap: 16 }}
      keyboardShouldPersistTaps="handled">
      <View gap={8}>
        <Text
          fontWeight="600"
          color="color">
          {t('kanban.actions.boardTitleLabel')}
        </Text>
        <TextInput
          style={inputStyle}
          placeholder={t('kanban.actions.boardTitlePlaceholder')}
          placeholderTextColor={theme.mutedForeground.val}
          value={title}
          onChangeText={onTitleChange}
        />
      </View>

      <View gap={8}>
        <Text
          fontWeight="600"
          color="color">
          {t('kanban.actions.descriptionLabel')}
        </Text>
        <TextInput
          style={{ ...inputStyle, height: 128, textAlignVertical: 'top' }}
          placeholder={t('kanban.actions.descriptionPlaceholder')}
          placeholderTextColor={theme.mutedForeground.val}
          value={description}
          onChangeText={onDescriptionChange}
          multiline
        />
      </View>
    </ScrollView>
  );
};

const BoardFormScreen = () => {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ boardId?: string }>();
  const { boardId } = params;
  const isEdit = isNonEmpty(boardId);

  const { session } = useAuthStore();
  const { data: board, isLoading: isBoardLoading } = useBoard(boardId);
  const createMutation = useCreateBoard();
  const updateMutation = useUpdateBoard();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (board && isEdit) {
      // oxlint-disable-next-line react/set-state-in-effect -- seeds editable form state from fetched board
      setTitle(board.title);
      setDescription(board.description ?? '');
    }
  }, [board, isEdit]);

  const handleSubmit = () => {
    if (!title) {
      return;
    }

    if (isEdit && boardId) {
      updateMutation.mutate(
        { id: boardId, title, description },
        {
          onSuccess: () => {
            router.back();
          },
          onError: (error) => {
            Alert.alert(t('kanban.actions.error'), error.message);
          },
        },
      );
    } else {
      createMutation.mutate(
        { title, description, owner: session?.user._id },
        {
          onSuccess: () => {
            router.back();
          },
          onError: (error) => {
            Alert.alert(t('kanban.actions.error'), error.message);
          },
        },
      );
    }
  };

  const isPending = [createMutation, updateMutation].some((mutation) => mutation.isPending);
  const labels = formLabels(t, isEdit);

  return (
    <KeyboardAvoidingView
      behavior={KEYBOARD_AVOIDING_BEHAVIOR}
      style={{ flex: 1, backgroundColor: theme.background.val }}>
      <Stack.Screen
        options={{
          title: labels.title,
          presentation: 'formSheet',
          sheetGrabberVisible: true,
          headerLeft: () =>
            renderHeaderLeft(t('kanban.actions.cancel'), () => {
              router.back();
            }),
          headerRight: () =>
            renderHeaderRight(labels.submit, isPending, title !== '', handleSubmit),
        }}
      />

      {isBoardLoading ? (
        <ActivityIndicator style={{ marginTop: 40 }} />
      ) : (
        <BoardFormFields
          title={title}
          description={description}
          onTitleChange={setTitle}
          onDescriptionChange={setDescription}
        />
      )}
    </KeyboardAvoidingView>
  );
};

export default BoardFormScreen;
