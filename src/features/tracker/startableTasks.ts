import type { WorkspaceData } from '../../domain/models';

/** Tasks the timer can start on: alive, open, not archived and in a live project. */
export function startableTasks(data: WorkspaceData) {
  return data.tasks.filter(
    (task) =>
      !task.eliminado_en &&
      !task.archivado_en &&
      task.estado !== 'completada' &&
      data.projects.some(
        (project) =>
          project.id === task.proyecto_id && !project.archivado_en && !project.eliminado_en,
      ),
  );
}
