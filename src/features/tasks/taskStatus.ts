// Task status rules shared by the timer, the task detail and the board: a pending task
// goes to "En curso" when its timer starts, and what may be moved where on the board.
import type { Project, Task } from '../../domain/models';
import { msg } from '../../i18n/tx.ts';
import { isArchivedTask } from './taskQueue.ts';

export type TaskStatus = Task['estado'];

/** Board columns, in order. */
export const BOARD_COLUMNS: readonly TaskStatus[] = ['pendiente', 'en_curso', 'completada'];

/**
 * The edit that moves a task to "En curso" when its timer starts, or null when it is
 * already there (or completed: starting a completed task never reopens it silently).
 */
export function promoteOnStart(
  task: Pick<Task, 'id' | 'version' | 'estado'> | undefined,
): { id: string; version: number; estado: 'en_curso' } | null {
  if (!task || task.estado !== 'pendiente') return null;
  return { id: task.id, version: task.version, estado: 'en_curso' };
}

/**
 * Why a task cannot be moved to `to` on the board, or null when it can. `running` is
 * the task with the timer; `locked` the reason the extension holds it (sending to Odoo).
 */
export function moveProblem(
  task: Task,
  to: TaskStatus,
  {
    projects,
    runningTaskId,
    locked,
  }: { projects: readonly Project[]; runningTaskId: string | null; locked: string | null },
): string | null {
  if (task.estado === to) return null;
  if (locked) return locked;
  if (isArchivedTask(task, projects)) return msg('Las tareas archivadas no cambian de estado.');
  if (to === 'completada' && task.id === runningTaskId)
    return msg('Detén el cronómetro antes de completar la tarea.');
  return null;
}

/** Board cards per column: the task's estado, with moves still being saved applied. */
export function boardColumns(
  tasks: readonly Task[],
  overrides: ReadonlyMap<string, TaskStatus>,
): Record<TaskStatus, Task[]> {
  const columns: Record<TaskStatus, Task[]> = { pendiente: [], en_curso: [], completada: [] };
  for (const task of tasks) columns[overrides.get(task.id) ?? task.estado].push(task);
  return columns;
}
