import type { Project } from '@repo/store';
import { Text, View, useTheme } from '@tamagui/core';
import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Modal, ActivityIndicator, Platform, ActionSheetIOS, Pressable, ScrollView } from 'react-native';

import { useProjects } from '@/hooks/use-projects';
import { useMoveTask } from '@/hooks/use-tasks';
import { translateOr } from '@/lib/confirm-delete';

interface MoveTaskSheetProps {
  visible: boolean;
  taskId: string;
  currentProjectId: string;
  boardId: string;
  onClose: () => void;
}

type MoveTaskMutation = ReturnType<typeof useMoveTask>;

const useMoveTargets = ({ taskId, currentProjectId, boardId, onClose }: Omit<MoveTaskSheetProps, 'visible'>) => {
  const { data: projects = [], isLoading } = useProjects(boardId);
  const moveTaskMutation = useMoveTask();

  const availableProjects = projects.filter((p: Project) => p._id !== currentProjectId);

  const handleMove = (targetProjectId: string) => {
    void impactAsync(ImpactFeedbackStyle.Medium);
    moveTaskMutation.mutate(
      {
        taskId,
        projectId: targetProjectId,
        orderInProject: 0,
      },
      {
        onSuccess: () => {
          onClose();
        },
      },
    );
  };

  return { availableProjects, isLoading, moveTaskMutation, handleMove };
};

interface ActionSheetRequest {
  projects: Project[];
  t: TFunction;
  onMove: (projectId: string) => void;
  onClose: () => void;
}

const showMoveActionSheet = ({ projects, t, onMove, onClose }: ActionSheetRequest) => {
  ActionSheetIOS.showActionSheetWithOptions(
    {
      options: [...projects.map((p) => p.title), translateOr(t, 'common.cancel', 'Cancel')],
      cancelButtonIndex: projects.length,
      title: translateOr(t, 'kanban.task.moveToTitle', 'Move to Project'),
      message: translateOr(t, 'kanban.task.moveToDescription', 'Select a project to move this task to'),
    },
    (buttonIndex) => {
      if (buttonIndex < projects.length) {
        onMove(projects[buttonIndex]._id);
      } else {
        onClose();
      }
    },
  );
};

/** iOS presents the targets in a native action sheet instead of rendering UI. */
const IosMoveTaskSheet = ({ visible, ...props }: MoveTaskSheetProps) => {
  const { t } = useTranslation();
  const { availableProjects, isLoading, handleMove } = useMoveTargets(props);

  if (visible && !isLoading && availableProjects.length > 0) {
    showMoveActionSheet({ projects: availableProjects, t, onMove: handleMove, onClose: props.onClose });
  }
  return null;
};

const MessageState = ({ message, isLoading = false }: { message: string; isLoading?: boolean }) => (
  <View
    alignItems="center"
    padding={32}>
    {isLoading ? <ActivityIndicator size="large" /> : null}
    <Text
      marginTop={isLoading ? 8 : 0}
      color="$mutedForeground">
      {message}
    </Text>
  </View>
);

interface ProjectOptionProps {
  project: Project;
  isMoving: boolean;
  disabled: boolean;
  onPress: () => void;
}

const ProjectOption = ({ project, isMoving, disabled, onPress }: ProjectOptionProps) => {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottomWidth: 1,
        borderColor: theme.borderColor.val,
        padding: 16,
        backgroundColor: pressed ? theme.secondaryAlpha50.val : undefined,
      })}>
      <View flex={1}>
        <Text
          fontWeight="500"
          color="$color">
          {project.title}
        </Text>
        {project.description == null || project.description === '' ? null : (
          <Text
            fontSize={14}
            color="$mutedForeground"
            numberOfLines={1}>
            {project.description}
          </Text>
        )}
      </View>
      {isMoving ? (
        <ActivityIndicator size="small" />
      ) : (
        <Image
          source="sf:chevron.right"
          style={{ width: 16, height: 16 }}
          tintColor="gray"
        />
      )}
    </Pressable>
  );
};

interface MoveTaskBodyProps {
  projects: Project[];
  isLoading: boolean;
  mutation: MoveTaskMutation;
  onMove: (projectId: string) => void;
}

const MoveTaskBody = ({ projects, isLoading, mutation, onMove }: MoveTaskBodyProps) => {
  const { t } = useTranslation();
  if (isLoading) {
    return (
      <MessageState
        isLoading
        message={translateOr(t, 'common.loading', 'Loading...')}
      />
    );
  }
  if (projects.length === 0) {
    return <MessageState message={translateOr(t, 'kanban.task.noProjectsAvailable', 'No other projects available')} />;
  }
  return (
    <ScrollView style={{ maxHeight: 300 }}>
      {projects.map((project) => (
        <ProjectOption
          key={project._id}
          project={project}
          isMoving={mutation.isPending && mutation.variables?.projectId === project._id}
          disabled={mutation.isPending}
          onPress={() => {
            onMove(project._id);
          }}
        />
      ))}
    </ScrollView>
  );
};

const ModalMoveTaskSheet = ({ visible, ...props }: MoveTaskSheetProps) => {
  const { t } = useTranslation();
  const theme = useTheme();
  const { onClose } = props;
  const { availableProjects, isLoading, moveTaskMutation, handleMove } = useMoveTargets(props);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      presentationStyle="overFullScreen"
      onRequestClose={onClose}>
      <Pressable
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}
        onPress={onClose}>
        <Pressable
          style={{
            maxHeight: '50%',
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            backgroundColor: theme.background.val,
          }}
          onPress={(e) => {
            e.stopPropagation();
          }}>
          <View
            flexDirection="row"
            alignItems="center"
            justifyContent="space-between"
            borderBottomWidth={1}
            borderColor="$borderColor"
            padding={16}>
            <Text
              fontSize={18}
              fontWeight="600"
              color="$color">
              {translateOr(t, 'kanban.task.moveToTitle', 'Move to Project')}
            </Text>
            <Pressable onPress={onClose}>
              <Image
                source="sf:xmark"
                style={{ width: 20, height: 20 }}
                tintColor="gray"
              />
            </Pressable>
          </View>

          <MoveTaskBody
            projects={availableProjects}
            isLoading={isLoading}
            mutation={moveTaskMutation}
            onMove={handleMove}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const MoveTaskSheetForPlatform = Platform.OS === 'ios' ? IosMoveTaskSheet : ModalMoveTaskSheet;

export const MoveTaskSheet = (props: MoveTaskSheetProps) => <MoveTaskSheetForPlatform {...props} />;
