import type { Project, Task, UserInfo } from '@/types/db-interface';

export const getUserDisplayName = (user?: string | UserInfo | null): string => {
  if (user == null || user === '') {
    return 'Unassigned';
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- owner/members are populated by the API as either an id string or a user document
  if (typeof user === 'string') {
    return user;
  }
  return user.name || user.email || 'Unknown User';
};

/** Comma-separated member names; empty when the project has no members. */
export const projectMembersLabel = (members: Project['members']): string =>
  Array.isArray(members) && members.length > 0
    ? members
        .flatMap((member) => {
          const name = getUserDisplayName(member);
          return name ? [name] : [];
        })
        .join(', ')
    : '';

/** Owners and a task's creator or assignee may drag it. */
export const canDragTask = (task: Task, isBoardOwner: boolean, currentUserId: string): boolean =>
  isBoardOwner || task.creator?._id === currentUserId || task.assignee?._id === currentUserId;

interface ComparableProjectProps {
  project: Project;
  tasks: Task[];
  isOverlay?: boolean;
}

/** memo comparator: re-render only when the project's identity/title/description, its task ids or the overlay flag change. */
export const areProjectPropsEqual = (prevProps: ComparableProjectProps, nextProps: ComparableProjectProps): boolean => {
  // Efficient comparison: check task IDs array instead of JSON.stringify
  const tasksMatch =
    prevProps.tasks.length === nextProps.tasks.length &&
    prevProps.tasks.every((task, i) => task._id === nextProps.tasks[i]._id);

  const sameProject =
    prevProps.project._id === nextProps.project._id &&
    prevProps.project.title === nextProps.project.title &&
    prevProps.project.description === nextProps.project.description;

  return sameProject && tasksMatch && prevProps.isOverlay === nextProps.isOverlay;
};
