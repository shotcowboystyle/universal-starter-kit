'use client';

import { SortableContext, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Button, Card, CardHeader, Chip, H3, ScrollView, XStack, YStack, useMedia } from '@repo/ui';
import { PointerIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { memo } from 'react';

import { useHydrated } from '@/hooks/use-hydrated';
import type { Project, Task } from '@/types/db-interface';

import NewTaskDialog from '../task/NewTaskDialog';
import { TaskCard } from '../task/TaskCard';

import { ProjectActions as ProjectActionsComponent } from './ProjectAction';
import { areProjectPropsEqual, canDragTask, getUserDisplayName, projectMembersLabel } from './project-view';
import { useProjectTasks } from './use-project-tasks';

export interface ProjectDragData {
  type: 'Project';
  project: Project;
}

interface BoardProjectProps {
  project: Project;
  tasks: Task[];
  isOverlay?: boolean;
  isBoardOwner: boolean;
  isBoardMember: boolean;
  currentUserId: string;
}

const BoardProjectComponent = ({
  project,
  tasks: initialTasks,
  isOverlay = false,
  isBoardOwner,
  isBoardMember,
  currentUserId,
}: BoardProjectProps) => {
  const t = useTranslations('kanban.project');
  const { filteredTasks, tasksIds, handleTaskUpdate } = useProjectTasks(project._id, initialTasks);

  // Setup drag & drop functionality
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: project._id,
    data: {
      type: 'Project',
      project,
    } satisfies ProjectDragData,
    // Disable drag if not board member
    disabled: !isBoardMember,
    attributes: {
      roleDescription: `Project: ${project.title}`,
    },
  });

  // Button already renders role="button"; dnd-kit's string role clashes with Tamagui's Role type.
  const dragAttributes: Omit<typeof attributes, 'role'> = attributes;

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- owner is populated by the API as either an id string or a user document
  const ownerId = typeof project.owner === 'string' ? project.owner : project.owner._id;
  const description =
    project.description == null || project.description === '' ? t('noDescription') : project.description;
  const members = projectMembersLabel(project.members);

  // dnd-kit needs a real DOM node + inline transform, so the sortable ref and
  // style live on a plain div wrapper around the Tamagui card.
  return (
    <div
      ref={setNodeRef}
      style={{ transition, transform: CSS.Translate.toString(transform), flexShrink: 0 }}
      data-testid="project-container"
      data-board-owner={isBoardOwner}
      data-project-id={project._id}
      data-draggable={isBoardOwner ? 'true' : 'false'}>
      <Card
        height="75vh"
        maxHeight="75vh"
        width="100%"
        $md={{ width: 380 }}
        overflow="hidden"
        padding={0}
        gap={0}
        borderWidth={2}
        borderColor={isOverlay || isDragging ? '$color8' : 'transparent'}
        opacity={isDragging && !isOverlay ? 0.3 : 1}>
        <CardHeader
          flexDirection="row"
          alignItems="center"
          justifyContent="space-between"
          padding="$3"
          borderBottomWidth={2}
          borderColor="$borderColor">
          <XStack
            alignItems="center"
            gap="$2"
            flex={1}
            minWidth={0}>
            <Button
              chromeless
              size="$3"
              icon={PointerIcon}
              cursor="grab"
              aria-label={`drag project: ${project.title}`}
              testID="project-drag-handle"
              {...dragAttributes}
              {...listeners}
            />
            <H3
              size="$6"
              numberOfLines={1}>
              {project.title}
            </H3>
          </XStack>
          <ProjectActionsComponent
            id={project._id}
            title={project.title}
            description={project.description ?? undefined}
            ownerId={ownerId}
          />
        </CardHeader>

        <ScrollView flex={1}>
          <YStack
            gap="$2"
            padding="$2">
            <YStack
              gap="$1"
              alignItems="flex-start">
              <Chip
                variant="outline"
                size="$2"
                maxWidth="100%">
                {`${t('description')}: ${description}`}
              </Chip>
              <Chip
                variant="outline"
                size="$2"
                maxWidth="100%">
                {`${t('owner')}: ${getUserDisplayName(project.owner)}`}
              </Chip>
              {members ? (
                <Chip
                  variant="outline"
                  size="$2"
                  maxWidth="100%">
                  {`${t('members')}: ${members}`}
                </Chip>
              ) : null}
            </YStack>
            <NewTaskDialog projectId={project._id} />
            <SortableContext items={tasksIds}>
              <YStack
                gap="$2"
                paddingBottom="$2">
                {filteredTasks
                  // Ensure we don't render deleted tasks
                  .filter((task) => !task._deleted)
                  .map((task) => (
                    <TaskCard
                      key={task._id}
                      task={task}
                      onUpdate={() => {
                        void handleTaskUpdate();
                      }}
                      isDragEnabled={canDragTask(task, isBoardOwner, currentUserId)}
                    />
                  ))}
              </YStack>
            </SortableContext>
          </YStack>
        </ScrollView>
      </Card>
    </div>
  );
};

// Memoize the component to prevent unnecessary re-renders
export const BoardProject = memo(BoardProjectComponent, areProjectPropsEqual);

// Set display name for better dev tools
BoardProject.displayName = 'BoardProject';

export const BoardContainer = ({ children }: { children: React.ReactNode }) => {
  const media = useMedia();
  // `horizontal` is a render-time prop, so follow the media query only after
  // hydration; the server always renders the narrow (vertical) layout.
  const hydrated = useHydrated();
  return (
    <ScrollView
      horizontal={hydrated && media.md}
      width="100%"
      testID="board-container">
      <YStack
        gap="$4"
        $md={{ flexDirection: 'row' }}
        paddingBottom="$2">
        {children}
      </YStack>
    </ScrollView>
  );
};
