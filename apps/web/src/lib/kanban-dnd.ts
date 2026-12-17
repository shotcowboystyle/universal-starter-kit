import type { Active, Over, UniqueIdentifier } from '@dnd-kit/core';

import type { Project, Task } from '@/types/db-interface';
import type DraggableData from '@/types/drag-and-drop';

/** Narrows a dnd-kit active/over entry to one carrying a Project or Task payload. */
export const hasDraggableData = <T extends Active | Over>(
  entry: T | null | undefined,
): entry is T & { data: { current: DraggableData } } => {
  const type = entry?.data.current?.type;
  return type === 'Project' || type === 'Task';
};

export type DragPair =
  | { type: 'Project'; active: Project; over: Project; overId: UniqueIdentifier }
  | { type: 'Task'; active: Task; over: Task };

/** The dragged item and what it is over, when both carry data of the same kind (project/project or task/task). */
export const draggedPair = (active: Active | null | undefined, over: Over | null | undefined): DragPair | null => {
  if (!hasDraggableData(active) || !hasDraggableData(over)) {
    return null;
  }
  const activeData = active.data.current;
  const overData = over.data.current;
  if (activeData.type === 'Project' && overData.type === 'Project') {
    return { type: 'Project', active: activeData.project, over: overData.project, overId: over.id };
  }
  if (activeData.type === 'Task' && overData.type === 'Task') {
    return { type: 'Task', active: activeData.task, over: overData.task };
  }
  return null;
};

/**
 * Moves `draggedTask` into the project under the pointer (before the hovered
 * task, or at the end when hovering the project itself). Returns the new
 * project list, or null when the task is already in that project or either
 * side cannot be found.
 */
export const moveTaskAcrossProjects = (
  projects: Project[],
  draggedTask: Task,
  overData: DraggableData,
): Project[] | null => {
  const overProjectId = overData.type === 'Project' ? overData.project._id : overData.task.project;
  const updated = projects.map((project) => ({ ...project, tasks: [...project.tasks] }));
  const source = updated.find((project) => project.tasks.some((task) => task._id === draggedTask._id));
  const target = updated.find((project) => project._id === overProjectId);
  if (source === undefined || target === undefined || source === target) {
    return null;
  }

  const [movedTask] = source.tasks.splice(
    source.tasks.findIndex((task) => task._id === draggedTask._id),
    1,
  );
  movedTask.project = target._id;

  const overIdx = overData.type === 'Task' ? target.tasks.findIndex((task) => task._id === overData.task._id) : -1;
  target.tasks.splice(overIdx === -1 ? target.tasks.length : overIdx, 0, movedTask);
  return updated;
};

/** True when the task sits at the same project and index it had when the drag started. */
export const wasDroppedInPlace = (
  originalProjects: Project[] | null,
  taskId: string,
  projectId: string,
  index: number,
): boolean => {
  const originalProject = originalProjects?.find((project) => project.tasks.some((task) => task._id === taskId));
  return (
    originalProject?._id === projectId && originalProject.tasks.findIndex((task) => task._id === taskId) === index
  );
};
