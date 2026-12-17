import { TaskStatus } from '@repo/store';
import type { Board, Project } from '@repo/store';
import { Text, View, useTheme } from '@tamagui/core';
import { Image } from 'expo-image';
import { Link, useLocalSearchParams, Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshControl, ScrollView, Pressable, ActivityIndicator } from 'react-native';

import { BoardActions } from '@/components/board-actions';
import { ProjectColumn } from '@/components/project-column';
import { useBoard } from '@/hooks/use-boards';
import { useProjects } from '@/hooks/use-projects';
import { boardHeaderTitle, combineQueryFlags, sortProjectsByOrder } from '@/lib/board-detail';

const STATUS_FILTERS: (TaskStatus | null)[] = [null, TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.DONE];

const NEW_PROJECT_BORDER_COLOR = 'rgba(255, 255, 255, 0.15)';

const getNewProjectButtonStyle = (backgroundColor: string) =>
  ({
    flexShrink: 0,
    height: 34,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 17,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: NEW_PROJECT_BORDER_COLOR,
    backgroundColor,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  }) as const;

const renderBackButton = (router: ReturnType<typeof useRouter>) => (
  <Pressable
    onPress={() => {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
    }}
    style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 16, paddingLeft: 8 }}
    hitSlop={8}>
    <Image
      source="sf:chevron.left"
      style={{ width: 18, height: 22 }}
      tintColor="hsl(180, 20%, 100%)"
    />
  </Pressable>
);

const renderBoardActions = (board: Board | undefined) =>
  board === undefined ? null : (
    <BoardActions
      boardId={board._id}
      boardTitle={board.title}
    />
  );

interface StatusFilterPillProps {
  label: string;
  isActive: boolean;
  primaryColor: string;
  cardColor: string;
  onPress: () => void;
}

const StatusFilterPill = ({ label, isActive, primaryColor, cardColor, onPress }: StatusFilterPillProps) => (
  <Pressable
    onPress={onPress}
    style={{
      flexShrink: 0,
      height: 34,
      justifyContent: 'center',
      paddingHorizontal: 14,
      borderRadius: 17,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: isActive ? primaryColor : 'rgba(255, 255, 255, 0.15)',
      backgroundColor: isActive ? primaryColor : cardColor,
    }}>
    <Text
      style={{
        fontSize: 13,
        fontWeight: '600',
        color: isActive ? 'hsl(180, 10%, 98%)' : 'hsl(180, 25%, 85%)',
      }}>
      {label}
    </Text>
  </Pressable>
);

interface StatusFilterBarProps {
  boardId: string;
  statusFilter: TaskStatus | null;
  onSelect: (status: TaskStatus | null) => void;
}

const StatusFilterBar = ({ boardId, statusFilter, onSelect }: StatusFilterBarProps) => {
  const { t } = useTranslation();
  const theme = useTheme();
  const statusLabels: Record<TaskStatus | 'ALL', string> = {
    ALL: t('kanban.task.total'),
    TODO: t('kanban.task.statusTodo'),
    IN_PROGRESS: t('kanban.task.statusInProgress'),
    DONE: t('kanban.task.statusDone'),
  };
  const primaryColor = theme.primary.val;
  const cardColor = theme.card.val;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{
        paddingHorizontal: 12,
        paddingVertical: 8,
        alignItems: 'center',
        gap: 8,
      }}>
      {STATUS_FILTERS.map((status) => (
        <StatusFilterPill
          key={status ?? 'ALL'}
          label={statusLabels[status ?? 'ALL']}
          isActive={statusFilter === status}
          primaryColor={primaryColor}
          cardColor={cardColor}
          onPress={() => {
            onSelect(status);
          }}
        />
      ))}

      {/* New Project Button */}
      <Link
        href={`/projects/new?boardId=${boardId}`}
        asChild>
        <Pressable style={getNewProjectButtonStyle(cardColor)}>
          <Image
            source="sf:plus"
            style={{ width: 12, height: 12 }}
            tintColor="hsl(180, 25%, 85%)"
          />
          <Text style={{ fontSize: 13, fontWeight: '600', color: 'hsl(180, 25%, 85%)' }}>
            {t('kanban.project.addProject')}
          </Text>
        </Pressable>
      </Link>
    </ScrollView>
  );
};

interface ProjectListProps {
  projects: Project[];
  boardId: string;
  statusFilter: TaskStatus | null;
  isRefetching: boolean;
  onRefresh: () => void;
}

/** Projects Vertical List — matches web mobile view layout */
const ProjectList = ({ projects, boardId, statusFilter, isRefetching, onRefresh }: ProjectListProps) => {
  const { t } = useTranslation();
  return projects.length === 0 ? (
    <View
      flex={1}
      alignItems="center"
      justifyContent="center"
      padding={20}>
      <Text
        color="$mutedForeground"
        style={{ fontSize: 16, textAlign: 'center' }}>
        {t('kanban.noBoardsFound')}
      </Text>
    </View>
  ) : (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24, gap: 16 }}
      refreshControl=<RefreshControl
        refreshing={isRefetching}
        onRefresh={onRefresh}
      />>
      {projects.map((project) => (
        <ProjectColumn
          key={project._id}
          project={project}
          boardId={boardId}
          statusFilter={statusFilter}
        />
      ))}
    </ScrollView>
  );
};

const BoardDetailScreen = () => {
  const { boardId } = useLocalSearchParams<{ boardId: string }>();
  const router = useRouter();
  const boardQuery = useBoard(boardId);
  const projectsQuery = useProjects(boardId);
  const { t } = useTranslation();
  const [statusFilter, setStatusFilter] = useState<TaskStatus | null>(null);

  const { isLoading, isRefetching } = combineQueryFlags(boardQuery, projectsQuery);
  const { data: board } = boardQuery;
  const { data: projects = [] } = projectsQuery;

  const handleRefresh = () => {
    void boardQuery.refetch();
    void projectsQuery.refetch();
  };

  return (
    <View
      flex={1}
      backgroundColor="$background">
      <Stack.Screen
        options={{
          title: boardHeaderTitle(board, t('kanban.title')),
          headerLeft: () => renderBackButton(router),
          headerRight: () => renderBoardActions(board),
        }}
      />

      {isLoading && !isRefetching ? (
        <View
          flex={1}
          alignItems="center"
          justifyContent="center">
          <ActivityIndicator size="large" />
        </View>
      ) : (
        <View flex={1}>
          <StatusFilterBar
            boardId={boardId}
            statusFilter={statusFilter}
            onSelect={setStatusFilter}
          />
          <ProjectList
            projects={sortProjectsByOrder(projects)}
            boardId={boardId}
            statusFilter={statusFilter}
            isRefetching={isRefetching}
            onRefresh={handleRefresh}
          />
        </View>
      )}
    </View>
  );
};

export default BoardDetailScreen;
