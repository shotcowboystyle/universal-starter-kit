import type { Announcements } from '@dnd-kit/core';
import { useRef } from 'react';

import { draggedPair, hasDraggableData } from '@/lib/kanban-dnd';
import type { Project, Task } from '@/types/db-interface';

const getDraggingTaskData = (
  { _id: taskId, project: projectId }: Pick<Task, '_id' | 'project'>,
  projects: Project[],
) => {
  const project = projects.find((candidate: Project) => candidate._id === projectId);
  if (!project) {
    return {
      tasksInProject: [],
      taskPosition: -1,
      project: null,
    };
  }
  const tasksInProject = project.tasks.filter((task: Task) => task.project === projectId);
  const taskPosition = tasksInProject.findIndex((task: { _id: string }) => task._id === taskId);
  return {
    tasksInProject,
    taskPosition,
    project,
  };
};

export const useDndAnnouncements = (projects: Project[], projectsId: string[]): Announcements => {
  const pickedUpTaskProject = useRef<string | null>(null);

  const getOverTaskSlot = (task: Pick<Task, '_id' | 'project'>) => {
    const { tasksInProject, taskPosition, project } = getDraggingTaskData(task, projects);
    return {
      position: taskPosition + 1,
      count: tasksInProject.length,
      projectTitle: project?.title,
      inPickedUpProject: task.project === pickedUpTaskProject.current,
    };
  };

  return {
    onDragStart({ active }) {
      let message: string | undefined;
      if (!hasDraggableData(active)) {
        return message;
      }
      if (active.data.current?.type === 'Project') {
        const startProjectIdx = projectsId.indexOf(String(active.id));
        const startProject = projects[startProjectIdx];
        message = `Picked up Project ${startProject?.title} at position: ${startProjectIdx + 1} of ${projectsId.length}`;
      } else if (active.data.current?.type === 'Task') {
        pickedUpTaskProject.current = active.data.current.task.project;
        const { tasksInProject, taskPosition, project } = getDraggingTaskData(active.data.current.task, projects);
        message = `Picked up Task ${active.data.current.task.title} at position: ${taskPosition + 1} of ${
          tasksInProject.length
        } in project ${project?.title}`;
      }
      return message;
    },
    onDragOver({ active, over }) {
      const pair = draggedPair(active, over);
      if (pair === null) {
        return undefined;
      }
      if (pair.type === 'Project') {
        const overProjectIdx = projectsId.indexOf(String(pair.overId));
        return `Project ${pair.active.title} was moved over ${pair.over.title} at position ${overProjectIdx + 1} of ${projectsId.length}`;
      }
      const slot = getOverTaskSlot(pair.over);
      return slot.inPickedUpProject
        ? `Task was moved over position ${slot.position} of ${slot.count} in project ${slot.projectTitle}`
        : `Task ${pair.active.title} was moved over project ${slot.projectTitle} in position ${slot.position} of ${slot.count}`;
    },
    onDragEnd({ active, over }) {
      const pair = draggedPair(active, over);
      if (pair === null) {
        pickedUpTaskProject.current = null;
        return undefined;
      }
      if (pair.type === 'Project') {
        const overProjectPosition = projectsId.indexOf(String(pair.overId));
        return `Project ${pair.active.title} was dropped into position ${overProjectPosition + 1} of ${projectsId.length}`;
      }
      const slot = getOverTaskSlot(pair.over);
      return slot.inPickedUpProject
        ? `Task was dropped into position ${slot.position} of ${slot.count} in project ${slot.projectTitle}`
        : `Task was dropped into project ${slot.projectTitle} in position ${slot.position} of ${slot.count}`;
    },
    onDragCancel({ active }) {
      return hasDraggableData(active) ? `Dragging ${active.data.current?.type} cancelled.` : undefined;
    },
  };
};
