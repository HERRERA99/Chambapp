import type { WorkspaceData } from '../../domain/models';
import type { PlannedEntry } from '../../domain/overlap';
import { formatTaskName } from '../../domain/taskAlias.ts';
import { tx } from '../../i18n/tx.ts';

/** Live entries of the workspace as the overlap planner sees them. */
export function plannedEntries(
  data: WorkspaceData,
  lockReason?: (entryId: string) => string | null,
): PlannedEntry[] {
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const projects = new Map(data.projects.map((project) => [project.id, project]));
  const archived = (taskId: string | null) => {
    // An entry without task has nothing that can be archived.
    if (taskId === null) return false;
    const task = tasks.get(taskId);
    return !task || !!task.archivado_en || !!projects.get(task.proyecto_id)?.archivado_en;
  };
  return data.entries
    .filter((entry) => !entry.eliminado_en)
    .map((entry) => ({
      id: entry.id,
      version: entry.version,
      tarea_id: entry.tarea_id,
      origen: entry.origen ?? 'nube',
      inicio_en: entry.inicio_en,
      fin_en: entry.fin_en,
      descripcion: entry.descripcion,
      imputado_en_odoo: entry.imputado_en_odoo,
      label:
        entry.tarea_id === null
          ? tx('Sin tarea')
          : formatTaskName(tasks.get(entry.tarea_id), tx('Parte')),
      locked: lockReason?.(entry.id) ?? null,
      archived: archived(entry.tarea_id),
    }));
}
