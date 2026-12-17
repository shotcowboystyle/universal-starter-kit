import type { Active, Over } from '@dnd-kit/core';
import { describe, expect, it } from 'vitest';

import { draggedPair, hasDraggableData, moveTaskAcrossProjects, wasDroppedInPlace } from '@/lib/kanban-dnd';
import type { Project, Task } from '@/types/db-interface';
import type DraggableData from '@/types/drag-and-drop';

const task = (id: string, project: string): Task =>
  // SAFETY: only the fields the dnd helpers read are populated.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  ({ _id: id, title: `Task ${id}`, project }) as Task;

const project = (id: string, tasks: Task[]): Project =>
  // SAFETY: only the fields the dnd helpers read are populated.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  ({ _id: id, title: `Project ${id}`, tasks }) as Project;

const entry = (id: string, data: DraggableData | undefined): Active & Over =>
  // SAFETY: only `id` and `data.current` are read by the helpers.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial fixture
  ({ id, data: { current: data } }) as unknown as Active & Over;

const taskEntry = (t: Task) => entry(t._id, { type: 'Task', task: t });
const projectEntry = (p: Project) => entry(p._id, { type: 'Project', project: p });

describe(hasDraggableData, () => {
  it('accepts project and task payloads only', () => {
    expect(hasDraggableData(projectEntry(project('p', [])))).toBe(true);
    expect(hasDraggableData(taskEntry(task('t', 'p')))).toBe(true);
    expect(hasDraggableData(entry('x', undefined))).toBe(false);
    expect(hasDraggableData(null)).toBe(false);
    expect(hasDraggableData(undefined)).toBe(false);
  });
});

describe(draggedPair, () => {
  const p1 = project('p1', []);
  const p2 = project('p2', []);
  const t1 = task('t1', 'p1');
  const t2 = task('t2', 'p2');

  it('pairs two projects, keeping the id of the one hovered', () => {
    expect(draggedPair(projectEntry(p1), projectEntry(p2))).toStrictEqual({
      type: 'Project',
      active: p1,
      over: p2,
      overId: 'p2',
    });
  });

  it('pairs two tasks', () => {
    expect(draggedPair(taskEntry(t1), taskEntry(t2))).toStrictEqual({ type: 'Task', active: t1, over: t2 });
  });

  it('is null for mixed kinds or entries without data', () => {
    expect(draggedPair(taskEntry(t1), projectEntry(p1))).toBeNull();
    expect(draggedPair(projectEntry(p1), taskEntry(t1))).toBeNull();
    expect(draggedPair(taskEntry(t1), null)).toBeNull();
    expect(draggedPair(entry('x', undefined), taskEntry(t1))).toBeNull();
  });
});

describe(moveTaskAcrossProjects, () => {
  const build = () => [project('p1', [task('a', 'p1'), task('b', 'p1')]), project('p2', [task('c', 'p2')])];
  const ids = (projects: Project[]) => projects.map((p) => p.tasks.map((t) => t._id));

  it('inserts before the hovered task of another project and retargets the task', () => {
    const projects = build();
    const dragged = projects[0].tasks[0];

    const result = moveTaskAcrossProjects(projects, dragged, { type: 'Task', task: projects[1].tasks[0] });

    expect(result).not.toBeNull();
    expect(ids(result ?? [])).toStrictEqual([['b'], ['a', 'c']]);
    expect(result?.[1].tasks[0].project).toBe('p2');
    expect(ids(projects)).toStrictEqual([['a', 'b'], ['c']]);
  });

  it('appends when hovering the project itself', () => {
    const projects = build();

    const result = moveTaskAcrossProjects(projects, projects[0].tasks[1], { type: 'Project', project: projects[1] });

    expect(ids(result ?? [])).toStrictEqual([['a'], ['c', 'b']]);
  });

  it('appends when the hovered task is not in the target project', () => {
    const projects = build();
    const stray: DraggableData = { type: 'Task', task: task('zzz', 'p2') };

    const result = moveTaskAcrossProjects(projects, projects[0].tasks[0], stray);

    expect(ids(result ?? [])).toStrictEqual([['b'], ['c', 'a']]);
  });

  it('is null when the task is already in the hovered project', () => {
    const projects = build();

    expect(moveTaskAcrossProjects(projects, projects[0].tasks[0], { type: 'Task', task: projects[0].tasks[1] })).toBeNull();
  });

  it('is null when the task or the hovered project is unknown', () => {
    const projects = build();

    expect(moveTaskAcrossProjects(projects, task('ghost', 'p1'), { type: 'Project', project: projects[1] })).toBeNull();
    expect(moveTaskAcrossProjects(projects, projects[0].tasks[0], { type: 'Task', task: task('q', 'nowhere') })).toBeNull();
  });
});

describe(wasDroppedInPlace, () => {
  const original = [project('p1', [task('a', 'p1'), task('b', 'p1')]), project('p2', [task('c', 'p2')])];

  it('is true only at the original project and index', () => {
    expect(wasDroppedInPlace(original, 'b', 'p1', 1)).toBe(true);
    expect(wasDroppedInPlace(original, 'b', 'p1', 0)).toBe(false);
    expect(wasDroppedInPlace(original, 'b', 'p2', 1)).toBe(false);
  });

  it('is false without a snapshot or for an unknown task', () => {
    expect(wasDroppedInPlace(null, 'a', 'p1', 0)).toBe(false);
    expect(wasDroppedInPlace(original, 'nope', 'p1', 0)).toBe(false);
  });
});
