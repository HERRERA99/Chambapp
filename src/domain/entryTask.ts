// Entries without task («partes sin tarea»): hours registered before the Odoo task
// exists, with a description, assigned to a task later. They belong to no project, are
// never logged in Odoo and live in the store (cloud or browser) where they were created.
import type { DataOrigin, Project, Task, TimeEntry } from './models.ts';

type WithTaskId = { tarea_id: string | null };

/** An entry (or row) that has its task. */
export type WithTask<T extends WithTaskId> = T & { tarea_id: string };

export const hasTask = <T extends WithTaskId>(entry: T): entry is WithTask<T> =>
  entry.tarea_id !== null;

/** Filter for the entries of some tasks (entries without task never match). */
export const inTasks =
  (taskIds: ReadonlySet<string>) =>
  <T extends WithTaskId>(entry: T): entry is WithTask<T> =>
    entry.tarea_id !== null && taskIds.has(entry.tarea_id);

/** Live entries without task, most recent first. */
export function entriesWithoutTask<T extends TimeEntry>(entries: readonly T[]): T[] {
  return entries
    .filter((entry) => !entry.eliminado_en && entry.tarea_id === null)
    .sort((a, b) => b.inicio_en.localeCompare(a.inicio_en) || a.id.localeCompare(b.id));
}

const originOf = (row: { origen?: DataOrigin }): DataOrigin => row.origen ?? 'nube';

/**
 * Tasks an entry can be assigned to: active (not archived, nor their project) and kept
 * in the same store as the entry, because an entry does not move between stores.
 */
export function assignableTasks(
  data: { projects: readonly Project[]; tasks: readonly Task[] },
  entries: readonly Pick<TimeEntry, 'origen'>[],
): Task[] {
  const origins = new Set(entries.map(originOf));
  const projects = new Map(data.projects.map((project) => [project.id, project]));
  return data.tasks.filter((task) => {
    const project = projects.get(task.proyecto_id);
    return (
      !task.eliminado_en &&
      !task.archivado_en &&
      !!project &&
      !project.eliminado_en &&
      !project.archivado_en &&
      (origins.size === 0 || (origins.size === 1 && origins.has(originOf(task))))
    );
  });
}

/** One `editar_parte` per entry that still has no task; the rest are left alone. */
export function assignTaskPayloads(
  entries: readonly Pick<TimeEntry, 'id' | 'version' | 'tarea_id' | 'eliminado_en'>[],
  taskId: string,
) {
  return entries
    .filter((entry) => entry.tarea_id === null && !entry.eliminado_en)
    .map((entry) => ({ id: entry.id, version: entry.version, tarea_id: taskId }));
}

/** Whether some entries live in more than one store (they are assigned separately). */
export const mixedStores = (entries: readonly Pick<TimeEntry, 'origen'>[]) =>
  new Set(entries.map(originOf)).size > 1;
